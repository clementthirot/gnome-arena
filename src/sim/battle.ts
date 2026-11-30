// Moteur de combat : boucle à pas fixe, sans aucune dépendance au rendu.
// Même données + même seed = même combat, tick pour tick.
import type { ArenaEventDef, AttackDef, BiomeDef, EffectDef, EquipmentDef, FinaleId, GameData, HeroDef, TeamId, Tuning, UnitDef } from '../data/schema';
import type { EffectContext as Ctx } from './effects';
import { canCast, runEffects, type EffectContext, type EffectHost } from './effects';
import { cos, hypot, nthRoot, sin } from './detmath';
import { SpatialGrid } from './grid';
import { Rng, hashSeed } from './rng';
import type { BattleConfig } from '../data/schema';
import type { BattleEvent, BattleResult, FieldRect, Projectile, Unit } from './types';
import type { SpecialDef } from '../data/schema';

export const TEAMS: readonly TeamId[] = ['gnomes', 'goblins'];

export interface BattleSetup {
  seed: string | number;
  /** Héros engagés ; par défaut, tous les héros actifs des données. */
  heroes?: readonly HeroDef[];
  /** Biome de l'arène (par défaut celui de battle.json). */
  biome?: string;
  /** Upgrades gagnées en cours d'arc, par identifiant de héros (s'ajoutent à heroes[].upgrades). */
  upgrades?: Readonly<Record<string, readonly string[]>>;
  /** Force l'événement final (essais, ?finale=) ; par défaut tiré au sort depuis la seed. */
  finale?: FinaleId;
}

interface PendingIncident {
  def: ArenaEventDef;
  x: number;
  y: number;
  /** Point de départ des projectiles (dans les gradins). */
  fromX: number;
  fromY: number;
  at: number;
}

export interface StrengthSample {
  t: number;
  gnomes: number;
  goblins: number;
}

const other = (team: TeamId): TeamId => (team === 'gnomes' ? 'goblins' : 'gnomes');

export class Battle implements EffectHost {
  readonly dt: number;
  readonly seed: number;
  readonly units: Unit[] = [];
  readonly projectiles: Projectile[] = [];
  /** Événements du dernier tick uniquement. */
  events: BattleEvent[] = [];
  /** Force restante de chaque camp (PV restants / PV initiaux), échantillonnée chaque seconde. */
  readonly history: StrengthSample[] = [];
  readonly field: FieldRect;
  zone: FieldRect;
  zoneScale = 1;
  time = 0;
  tick = 0;
  result: BattleResult | null = null;

  private readonly rng: Rng;
  private readonly decayPerTick: number;
  private readonly airDecayPerTick: number;
  /** Vrai pendant les dégâts d'atterrissage : un K.O. à l'atterrissage ne relance pas l'unité en l'air. */
  private landing = false;
  /** Actions différées (rayons en charge), exécutées dans l'ordre. */
  private readonly deferred: { at: number; run: () => void }[] = [];
  /** Réglages fins (rules.tuning). */
  readonly tuning: Tuning;
  readonly biome: BiomeDef;
  private readonly grid = new SpatialGrid<Unit>(16);
  private readonly attackers: number[] = [];
  private readonly wanderAngle: number[] = [];
  private readonly initialHp: Record<TeamId, number> = { gnomes: 0, goblins: 0 };
  /** Bonus de dégâts du camp mené, recalculé à chaque tick (voir rules.underdog). */
  readonly fury: Record<TeamId, number> = { gnomes: 0, goblins: 0 };
  private nextProjectileId = 0;
  /** Plus grand rayon d'unité : borne les recherches dans la grille. */
  maxRadius = 0;
  private nextIncidentAt = -1;
  /** Aucune signature de héros avant cet instant : une seule à la fois, toutes les 6 à 8 s (tuning.signatureGap). */
  private nextSignatureAt = 0;
  /** Camp de la dernière signature : l'autre camp a la main pendant tuning.signatureTurn s quand le créneau s'ouvre. */
  private lastSignatureTeam: TeamId | null = null;
  /** Gags déjà joués dans ce combat, pour respecter les plafonds. */
  private readonly gagCount = { headClash: 0, victoryDance: 0, lostWeapon: 0 };
  private readonly pendingIncidents: PendingIncident[] = [];
  private readonly extraUpgrades: Readonly<Record<string, readonly string[]>>;
  private zoneAnnounced = false;
  /** Événement final de ce combat, connu dès le départ (tirage à part : il ne décale pas le reste de la seed). */
  readonly finale: BattleConfig['ending']['finales'][number];
  private nextFinaleDropAt = -1;
  private finaleDrops = 0;
  private rangedHit = false;
  /** Bagarre générale en cours ce tick (invasion, ou derniers combattants d'une pluie de cadeaux). */
  private brawling = false;

  constructor(
    readonly data: GameData,
    setup: BattleSetup,
  ) {
    this.dt = 1 / data.battle.tickRate;
    this.seed = hashSeed(setup.seed);
    this.rng = new Rng(this.seed);
    this.tuning = data.battle.rules.tuning;
    this.biome = data.biomes.find((b) => b.id === (setup.biome ?? data.battle.biome)) ?? data.biomes[0];
    // knockbackDecay est par seconde ; on en déduit la part conservée à chaque tick.
    this.decayPerTick = nthRoot(this.biome.physics.knockbackDecay ?? data.battle.rules.knockbackDecay, data.battle.tickRate);
    this.airDecayPerTick = nthRoot(this.tuning.airborne.airDecay, data.battle.tickRate);
    this.field = { ...data.battle.arena.field };
    this.zone = { ...this.field };
    this.extraUpgrades = setup.upgrades ?? {};
    const finales = data.battle.ending.finales;
    const forced = setup.finale ? finales.find((f) => f.id === setup.finale) : undefined;
    this.finale = forced ?? this.pickFinale(setup.seed);
    this.spawnArmies(setup.heroes ?? data.heroes.filter((h) => h.active));
    this.sampleStrength();
  }

  /** Fin du combat sans forçage : à tour de rôle selon la seed (seeds numériques), ou tirée au sort. */
  private pickFinale(seed: string | number): BattleConfig['ending']['finales'][number] {
    const { finales, finalePick } = this.data.battle.ending;
    if (finalePick === 'rotate') {
      const n = typeof seed === 'number' || /^\d+$/.test(seed) ? Math.trunc(Number(seed)) - 1 : this.seed;
      return finales[((n % finales.length) + finales.length) % finales.length];
    }
    const pick = new Rng((this.seed ^ 0x6a09e667) >>> 0).weighted(Object.fromEntries(finales.map((f) => [f.id, f.weight])));
    return finales.find((f) => f.id === pick)!;
  }

  // ---------------------------------------------------------------- mise en place

  private spawnArmies(heroes: readonly HeroDef[]): void {
    for (const team of TEAMS) {
      const roster: { def: UnitDef; hero?: HeroDef }[] = [];
      for (const [unitId, count] of Object.entries(this.data.battle.armies[team] ?? {})) {
        const def = this.unitDef(unitId);
        for (let i = 0; i < count; i++) roster.push({ def });
      }
      for (const hero of heroes) {
        const def = this.unitDef(hero.base);
        if (def.team === team) roster.push({ def, hero });
      }
      this.placeArmy(team, roster);
    }
  }

  /** Gnomes en bas, gobelins en haut ; mêlée devant, tireurs derrière, en rangs lâches. */
  private placeArmy(team: TeamId, roster: { def: UnitDef; hero?: HeroDef }[]): void {
    const f = this.field;
    const depthOf = (def: UnitDef) => {
      const role = this.role(def.role);
      if (role.keepDistance > 0) return 2;
      return role.charge ? 1 : 0;
    };
    const rows: { def: UnitDef; hero?: HeroDef }[][] = [[], [], []];
    for (const entry of roster) rows[depthOf(entry.def)].push(entry);

    const front = team === 'gnomes' ? f.y + f.height * 0.64 : f.y + f.height * 0.36;
    const back = team === 'gnomes' ? 1 : -1;
    // Un rang ne dépasse pas la largeur du terrain : au-delà, on ouvre un rang de plus derrière.
    // Réserve : une part des troupes entre plus tard par l'arrière.
    const dep = this.data.battle.deployment;
    if (dep.reserveShare > 0) {
      const troops = rows.map((r) => r.filter((e) => !e.hero));
      const total = troops.reduce((n, r) => n + r.length, 0);
      let reserve = Math.round(total * dep.reserveShare);
      for (let d = rows.length - 1; d >= 0 && reserve > 0; d--) {
        while (reserve > 0) {
          const idx = rows[d].findIndex((e) => !e.hero);
          if (idx < 0) break;
          const [entry] = rows[d].splice(idx, 1);
          reserve--;
          this.defer(dep.reserveAt, () => this.enterFromBack(team, entry.def));
        }
      }
    }
    const perLine = Math.max(4, Math.floor(f.width / 14));
    let offset = 0;
    rows.forEach((row) => {
      if (row.length === 0) return;
      // Les héros sont répartis dans le rang plutôt qu'empilés au bout.
      const ordered = [...row];
      for (let i = ordered.length - 1; i > 0; i--) {
        const j = this.rng.int(0, i);
        [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
      }
      for (let start = 0; start < ordered.length; start += perLine) {
        const line = ordered.slice(start, start + perLine);
        line.forEach((entry, i) => {
          const x = f.x + ((i + 0.5) / line.length) * f.width + this.rng.range(-4, 4);
          const y = front + back * (offset + (i % 2) * 5) + this.rng.range(-3, 3);
          this.createUnit(team, entry.def, x, y, entry.hero);
          // Contournement : quelques fantassins du premier rang passent par un flanc.
          if (dep.flankShare > 0 && offset === 0 && !entry.hero && this.rng.chance(dep.flankShare)) {
            const u = this.units[this.units.length - 1];
            u.waypoint = { x: x < f.x + f.width / 2 ? f.x + 14 : f.x + f.width - 14, y: f.y + f.height / 2 };
          }
        });
        offset += 13;
      }
      offset += 8;
    });
  }

  private createUnit(team: TeamId, def: UnitDef, x: number, y: number, hero?: HeroDef): void {
    const s = hero?.stats;
    const equipment: EquipmentDef[] = hero
      ? [...hero.upgrades, ...(this.extraUpgrades[hero.id] ?? [])].map((id) => this.data.equipment.find((e) => e.id === id)!).filter(Boolean)
      : [];
    const gear = (key: 'hp' | 'damage' | 'speed' | 'mass' | 'size') => equipment.reduce((m, e) => m * e.stats[key], 1);
    const personalityId = hero ? hero.personality : this.rng.weighted(def.personalities);
    const personality = this.data.personalities.find((p) => p.id === personalityId)!;
    const role = this.role(def.role);
    const attacks = [...equipment.flatMap((e) => (e.attack ? [e.attack] : [])), ...role.attacks];
    const passives = equipment.flatMap((e) => (e.passive ? [e.passive] : []));
    // Un héros peut remplacer le sort de son rôle par ses propres capacités.
    const spell = hero && !hero.roleSpell ? undefined : role.spell;
    const maxHp = def.hp * (s?.hp ?? 1) * gear('hp');
    const unit: Unit = {
      index: this.units.length,
      team,
      defId: def.id,
      visual: hero?.visual ?? def.visual,
      role,
      personality,
      hero: hero && { id: hero.id, name: hero.name, label: hero.label },
      radius: def.radius * (s?.size ?? 1) * gear('size'),
      mass: def.mass * (s?.mass ?? 1) * gear('mass'),
      maxHp,
      damage: def.damage * (s?.damage ?? 1) * gear('damage'),
      speed: def.speed * (s?.speed ?? 1) * personality.speedFactor * gear('speed') * this.biome.physics.speedFactor,
      equipment,
      // Les upgrades d'abord (même ordre qu'avant), puis le sort éventuel du rôle.
      abilities: [
        ...equipment.map((e) => ({ id: e.id, short: e.short, special: e.special, signature: e.innate })),
        ...(spell ? [{ id: `${role.id}_sort`, short: spell.label, special: spell }] : []),
      ],
      attacks,
      onHit: equipment.flatMap((e) => (e.onHit ? [e.onHit] : [])),
      lifesteal: equipment.reduce((m, e) => m + e.lifesteal, 0),
      thorns: equipment.reduce((m, e) => m + e.thorns, 0),
      passives,
      passiveTimers: passives.map((p) => p.every),
      x,
      y,
      vx: 0,
      vy: 0,
      kx: 0,
      ky: 0,
      facing: team === 'gnomes' ? 1 : -1,
      hp: maxHp,
      morale: 1,
      state: 'choose',
      target: -1,
      retargetIn: this.rng.range(...this.data.battle.rules.retargetInterval),
      attackCooldowns: attacks.map(() => this.rng.range(0, 1)),
      stateTimer: 0,
      charging: false,
      chargeCooldown: this.rng.range(0, 3),
      chargeDir: { x: 0, y: 0 },
      rushTimer: 0,
      z: 0,
      vz: 0,
      stunTimer: 0,
      gag: 'none',
      waypoint: null,
      gagTimer: 0,
      gagX: 0,
      gagY: 0,
      blockedTime: 0,
      lastGap: Infinity,
      specialCooldowns: [...equipment, ...(spell ? [spell] : [])].map(() => this.rng.range(...this.tuning.specialStartCooldown)),
      transformUntil: 0,
      transformSkin: '',
      slowUntil: 0,
      slowFactor: 1,
      specialUses: [...equipment, ...(spell ? [spell] : [])].map(() => 0),
      castUntil: 0,
      roll: null,
      swallowed: null,
      buff: null,
      kills: 0,
      damageDealt: 0,
      deathTime: -1,
    };
    this.units.push(unit);
    this.maxRadius = Math.max(this.maxRadius, unit.radius);
    this.attackers.push(0);
    this.wanderAngle.push(this.rng.range(0, Math.PI * 2));
    this.initialHp[team] += maxHp;
  }

  private unitDef(id: string): UnitDef {
    return this.data.units.find((u) => u.id === id)!;
  }

  private role(id: string) {
    return this.data.roles.find((r) => r.id === id)!;
  }

  // ---------------------------------------------------------------- boucle

  /** Avance la simulation d'un tick. Sans effet une fois le combat terminé. */
  step(): void {
    if (this.result) return;
    this.events = [];
    this.time += this.dt;
    this.tick++;

    this.updateZone();
    this.grid.rebuild(this.units, (u) => u.state !== 'dead' && !u.swallowed);
    this.countAttackers();
    this.updateFury();
    if (this.finaleActive) {
      const f = this.finale;
      this.brawling = f.brawl || (f.brawlBelow > 0 && this.alive().length <= f.brawlBelow);
    }
    for (const u of this.units) {
      if (u.swallowed) {
        // Avalée : elle suit son mangeur, jusqu'à être recrachée (ou libérée s'il tombe).
        const by = this.units[u.swallowed.by];
        if (this.time >= u.swallowed.until || by.state === 'dead') this.spit(u, true);
        else {
          u.x = by.x;
          u.y = by.y;
          continue;
        }
      }
      if (u.state === 'dead' || u.z > 0) continue; // en l'air : on ne décide rien
      if (u.roll) {
        this.updateRoll(u);
        continue;
      }
      if (u.stunTimer > 0) {
        u.stunTimer -= this.dt;
        u.vx = u.vy = 0;
        continue;
      }
      if (u.transformUntil > this.time) {
        // Transformé : immobile et inoffensif, mais toujours vulnérable.
        u.vx = u.vy = 0;
        u.state = 'choose';
        continue;
      }
      if (u.castUntil > this.time) continue; // arme son coup (anticipation) : immobile, ou prend son élan
      this.think(u);
    }
    for (const u of this.units) this.move(u);
    this.updateProjectiles();
    this.updateIncidents();
    this.updateFinale();
    this.runDeferred();
    if (this.tick % this.data.battle.tickRate === 0) this.sampleStrength();
    this.checkEnd();
  }

  /**
   * Après la fin : l'arène continue de vivre le temps de l'annonce (les corps retombent, les
   * vainqueurs reprennent leur souffle). Ne décide plus rien et ne change pas le résultat.
   */
  epilogue(): void {
    if (!this.result) return;
    this.events = [];
    this.time += this.dt;
    this.tick++;
    this.grid.rebuild(this.units, (u) => u.state !== 'dead' && !u.swallowed);
    for (const u of this.units) {
      if (u.swallowed) this.spit(u, false);
      if (u.state !== 'dead' && u.z <= 0) {
        // Combat fini : les survivants s'arrêtent net là où ils sont (plus d'errance ni de bousculade),
        // seul le recul du dernier coup finit de s'amortir. Le rendu les fait fêter sur place.
        u.vx = u.vy = 0;
        u.x += u.kx * this.dt;
        u.y += u.ky * this.dt;
        u.kx *= this.decayPerTick;
        u.ky *= this.decayPerTick;
        this.clampToField(u);
        continue;
      }
      this.move(u);
    }
    // Les projectiles encore en vol finissent leur course, sans effet.
    for (const p of this.projectiles) {
      p.age += this.dt;
      const k = Math.min(1, p.age / p.flightTime);
      p.x = p.fromX + (p.toX - p.fromX) * k;
      p.y = p.fromY + (p.toY - p.fromY) * k;
      if (k >= 1) p.done = true;
    }
    for (let i = this.projectiles.length - 1; i >= 0; i--) if (this.projectiles[i].done) this.projectiles.splice(i, 1);
  }

  /** Simule jusqu'à la fin (mode accéléré). */
  runToEnd(): BattleResult {
    while (!this.result) this.step();
    return this.result;
  }

  alive(team?: TeamId): Unit[] {
    return this.units.filter((u) => u.state !== 'dead' && (!team || u.team === team));
  }

  strength(team: TeamId): number {
    let hp = 0;
    for (const u of this.units) if (u.team === team && u.state !== 'dead') hp += u.hp;
    return hp / this.initialHp[team];
  }

  // ---------------------------------------------------------------- décisions

  /** Un tick de décision : moral, cible, déplacement, attaque. */
  private think(u: Unit): void {
    this.tickTimers(u);
    this.tryTriggered(u);
    if (this.updateGag(u)) return;
    if (this.followWaypoint(u)) return;
    if (this.updateMorale(u)) return;
    const target = this.pickTarget(u);
    if (!target) {
      u.state = 'choose';
      u.vx = u.vy = 0;
      return;
    }

    const dx = target.x - u.x;
    const dy = target.y - u.y;
    const dist = hypot(dx, dy) || 0.001;
    const nx = dx / dist;
    const ny = dy / dist;
    const gap = dist - u.radius - target.radius;
    if (Math.abs(dx) > 1) u.facing = dx > 0 ? 1 : -1;

    if (this.isBlocked(u, gap) && this.chooseTarget(u, target.index)) return;
    if (this.tryCharge(u, gap, nx, ny)) return;
    this.steer(u, gap, nx, ny);
    if (this.trySpecial(u, target, gap)) return;
    this.tryAttack(u, target, gap, nx, ny, dist);
  }

  /** Danse ou course après son arme : l'unité ne combat pas pendant le gag. Renvoie vrai si un gag est en cours. */
  private updateGag(u: Unit): boolean {
    if (u.gag === 'none') return false;
    u.gagTimer -= this.dt;
    if (u.gag === 'dance') {
      u.vx = u.vy = 0;
      if (u.gagTimer <= 0) u.gag = 'none';
      return u.gag !== 'none';
    }
    const dx = u.gagX - u.x;
    const dy = u.gagY - u.y;
    const d = hypot(dx, dy);
    if (d < u.radius || u.gagTimer <= 0) {
      u.gag = 'none';
      u.vx = u.vy = 0;
      this.events.push({ type: 'gag', unit: u.index, kind: 'weaponFound', x: u.gagX, y: u.gagY });
      return false;
    }
    u.vx = (dx / d) * u.speed * 1.2;
    u.vy = (dy / d) * u.speed * 1.2;
    if (Math.abs(dx) > 1) u.facing = dx > 0 ? 1 : -1;
    return true;
  }

  /** Contournement par un flanc : on rejoint le point de passage avant de chercher une cible. */
  private followWaypoint(u: Unit): boolean {
    const w = u.waypoint;
    if (!w) return false;
    const dx = w.x - u.x;
    const dy = w.y - u.y;
    const d = hypot(dx, dy);
    if (d < 10 || this.time > 15) {
      u.waypoint = null;
      return false;
    }
    u.vx = (dx / d) * u.speed;
    u.vy = (dy / d) * u.speed;
    u.state = 'approach';
    if (Math.abs(dx) > 1) u.facing = dx > 0 ? 1 : -1;
    return true;
  }

  /** @internal EffectHost */
  stunUnit(u: Unit, duration: number): void {
    // Une roulade lancée ne s'arrête pas : on ne sonne pas une boule de neige.
    if (u.state === 'dead' || u.roll) return;
    u.stunTimer = Math.max(u.stunTimer, duration);
    u.charging = false;
    u.castUntil = 0;
    this.events.push({ type: 'stun', unit: u.index, duration });
  }

  /** @internal EffectHost */
  transformUnit(u: Unit, duration: number, skin: string): void {
    if (u.state === 'dead') return;
    u.transformUntil = Math.max(u.transformUntil, this.time + duration);
    u.transformSkin = skin;
    u.charging = false;
    u.castUntil = 0;
    this.events.push({ type: 'transform', unit: u.index, skin, duration });
  }

  private tickTimers(u: Unit): void {
    const dt = this.dt;
    for (let i = 0; i < u.attackCooldowns.length; i++) u.attackCooldowns[i] -= dt;
    for (let i = 0; i < u.specialCooldowns.length; i++) u.specialCooldowns[i] -= dt;
    for (let i = 0; i < u.passives.length; i++) {
      u.passiveTimers[i] -= dt;
      if (u.passiveTimers[i] > 0) continue;
      u.passiveTimers[i] += u.passives[i].every;
      runEffects(this, u.passives[i].effects, { source: u, team: u.team, x: u.x, y: u.y, fromX: u.x, fromY: u.y });
    }
    u.chargeCooldown -= dt;
    u.retargetIn -= dt;
    u.rushTimer -= dt;
    u.morale = Math.min(1, u.morale + this.data.battle.rules.moraleRegen * dt);
  }

  /** Panique, fuite et ruées téméraires. Renvoie vrai si l'unité fuit ce tick. */
  private updateMorale(u: Unit): boolean {
    const dt = this.dt;
    const rules = this.data.battle.rules;
    const p = u.personality;
    // Bagarre générale (invasion du public) : plus personne ne fuit ni ne tire de loin, tout le monde fonce.
    if (this.brawling) {
      if (u.state === 'flee') u.state = 'choose';
      u.rushTimer = Math.max(u.rushTimer, 0.5);
      return false;
    }
    // Fuite : on court loin de l'ennemi le plus proche jusqu'à reprendre ses esprits.
    if (u.state === 'flee') {
      u.stateTimer -= dt;
      if (u.stateTimer > 0) {
        this.steerFlee(u);
        return true;
      }
      u.state = 'choose';
      u.morale = Math.max(u.morale, p.panicThreshold + this.tuning.panicRecovery);
    }
    if (u.morale < p.panicThreshold && this.rng.chance(p.panicChance * dt)) {
      u.state = 'flee';
      u.charging = false;
      u.stateTimer = this.rng.range(...rules.panicDuration);
      this.releaseTarget(u);
      this.events.push({ type: 'panic', unit: u.index });
      this.steerFlee(u);
      return true;
    }
    // Tendance, pas règle : même un peureux peut se jeter dans la mêlée.
    if (u.rushTimer <= 0 && this.rng.chance(p.recklessChance * dt)) {
      u.rushTimer = this.rng.range(...this.tuning.rushDuration);
      if (u.role.keepDistance > 0 || p.distanceFactor > 1) this.events.push({ type: 'rush', unit: u.index });
    }
    return false;
  }

  /** Garde la cible, ou en change : morte, surchargée, ou simple caprice selon la personnalité. */
  private pickTarget(u: Unit): Unit | undefined {
    const rules = this.data.battle.rules;
    const target = u.target >= 0 ? this.units[u.target] : undefined;
    if (!target || target.state === 'dead' || target.swallowed) return this.chooseTarget(u);
    const crowded = this.occupiesSlot(u) && this.attackers[target.index] > rules.maxAttackersPerTarget;
    if (crowded && !u.charging && this.rng.chance(this.tuning.crowdedRetargetChance * this.dt)) {
      // Cible surchargée : on va chercher quelqu'un d'autre plutôt que de faire la queue.
      return this.chooseTarget(u);
    }
    if (u.retargetIn <= 0) {
      u.retargetIn = this.rng.range(...rules.retargetInterval);
      if (!u.charging && this.rng.chance(u.personality.fickleness)) return this.chooseTarget(u);
    }
    return target;
  }

  /** Bloqué derrière la foule sans progresser depuis un moment ? */
  private isBlocked(u: Unit, gap: number): boolean {
    if (u.state === 'approach' && !u.charging && gap >= u.lastGap - 0.02) u.blockedTime += this.dt;
    else u.blockedTime = 0;
    u.lastGap = gap;
    if (u.blockedTime <= this.tuning.blockedRetargetAfter) return false;
    u.blockedTime = 0;
    u.lastGap = Infinity;
    return true;
  }

  /** Charge en cours ou nouvelle charge. Renvoie vrai si l'unité charge ce tick. */
  private tryCharge(u: Unit, gap: number, nx: number, ny: number): boolean {
    if (u.charging) {
      this.updateCharge(u);
      return true;
    }
    const charge = u.role.charge;
    if (!charge || u.chargeCooldown > 0 || gap < charge.minDistance || gap > charge.maxDistance) return false;
    if (!this.rng.chance(this.tuning.charge.chancePerSecond * this.dt)) return false;
    u.charging = true;
    u.stateTimer = charge.duration;
    u.chargeDir = { x: nx, y: ny };
    u.state = 'approach';
    this.events.push({ type: 'charge', unit: u.index });
    this.updateCharge(u);
    return true;
  }

  /** Déplacement voulu : garder ses distances (tireurs), sinon aller au contact. */
  private steer(u: Unit, gap: number, nx: number, ny: number): void {
    const t = this.tuning.ranged;
    const keep = u.rushTimer > 0 ? 0 : u.role.keepDistance * u.personality.distanceFactor;
    const ranged = u.role.attacks.find((a) => a.kind === 'ranged');
    const melee = u.role.attacks.find((a) => a.kind === 'melee');
    let speed = 0;
    let dirX = nx;
    let dirY = ny;
    if (keep > 0 && gap < keep * t.retreatBelow) {
      // Recul, en glissant vers le centre quand un mur barre la route.
      const f = this.field;
      const cx = f.x + f.width / 2 - u.x;
      const cy = f.y + f.height / 2 - u.y;
      const cl = hypot(cx, cy) || 1;
      const wall = Math.max(0, 1 - Math.min(u.x - f.x, f.x + f.width - u.x, u.y - f.y, f.y + f.height - u.y) / t.wallDistance);
      const rx = -nx + (cx / cl) * wall * 2;
      const ry = -ny + (cy / cl) * wall * 2;
      const rl = hypot(rx, ry) || 1;
      dirX = rx / rl;
      dirY = ry / rl;
      speed = u.speed * t.retreatSpeed;
      // Acculé : il se retourne et se bat.
      if (wall > t.corneredAt) u.rushTimer = Math.max(u.rushTimer, t.corneredRush);
    } else if (keep > 0) {
      const holdMax = Math.max(keep + t.holdMargin, (ranged?.maxRange ?? keep) * t.holdRangeShare);
      if (gap > holdMax) speed = u.speed;
      else {
        // Tient sa position en se décalant latéralement.
        speed = u.speed * t.holdSpeed;
        dirX = -ny * u.facing;
        dirY = nx * u.facing;
      }
    } else if (gap > (melee?.maxRange ?? 2) * this.tuning.meleeApproach) {
      speed = u.speed;
    }
    u.vx = dirX * speed;
    u.vy = dirY * speed;
  }

  private tryAttack(u: Unit, target: Unit, gap: number, nx: number, ny: number, dist: number): void {
    const attackIndex = u.attacks.findIndex((a) => gap >= a.minRange && gap <= a.maxRange);
    u.state = attackIndex >= 0 ? 'attack' : 'approach';
    if (attackIndex < 0 || u.attackCooldowns[attackIndex] > 0) return;
    const attack = u.attacks[attackIndex];
    u.attackCooldowns[attackIndex] = (attack.cooldown * this.rng.range(...this.tuning.cooldownJitter)) / this.buffOf(u, 'rate');
    this.performAttack(u, target, attack, nx, ny, dist);
  }

  /** Coup de poing (ou parfois coup de pied) : il part maintenant et touche après son temps d'armé. */
  private meleeStrike(u: Unit, target: Unit, attack: AttackDef, nx: number, ny: number): void {
    const m = this.tuning.melee;
    const kick = this.rng.next() < m.kick.chance;
    const windup = kick ? m.kick.windup : m.windup;
    const damage = this.rollDamage(u, u.damage * attack.damage * (kick ? m.kick.damage : 1));
    const knockback = attack.knockback * (kick ? m.kick.knockback : 1);
    this.events.push({ type: 'attack', unit: u.index, target: target.index, kind: 'melee', move: kick ? 'kick' : 'punch', windup });
    if (windup <= 0) {
      this.basicHit(u, target, damage, nx, ny, knockback, true);
      return;
    }
    this.defer(windup, () => {
      // Interrompu (mort, projeté, sonné) ou cible partie entre-temps : le coup tombe dans le vide.
      if (u.state === 'dead' || u.z > 0 || u.stunTimer > 0 || u.transformUntil > this.time || target.state === 'dead' || target.z > 0 || target.swallowed) return;
      const dx = target.x - u.x;
      const dy = target.y - u.y;
      const d = hypot(dx, dy) || 1;
      if (d - u.radius - target.radius > attack.maxRange + m.reach) return;
      this.basicHit(u, target, damage, dx / d, dy / d, knockback, true);
    });
  }

  private chooseTarget(u: Unit, avoid = -1): Unit | undefined {
    const rules = this.data.battle.rules;
    this.releaseTarget(u);
    let best: Unit | undefined;
    let bestScore = Infinity;
    for (const e of this.units) {
      if (e.team === u.team || e.state === 'dead' || e.swallowed) continue;
      let score = hypot(e.x - u.x, e.y - u.y) * (1 + this.rng.next() * rules.targetRandomness);
      const t = this.tuning.targeting;
      if (this.attackers[e.index] >= rules.maxAttackersPerTarget && this.occupiesSlot(u)) score *= t.saturatedPenalty;
      if (e.state === 'flee') score *= t.fleeingFactor; // les fuyards attirent les poursuivants
      if (e.index === avoid) score *= t.avoidPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    u.retargetIn = this.rng.range(...rules.retargetInterval);
    if (best) {
      u.target = best.index;
      this.attackers[best.index]++;
      u.state = 'approach';
    }
    return best;
  }

  private releaseTarget(u: Unit): void {
    if (u.target >= 0) this.attackers[u.target] = Math.max(0, this.attackers[u.target] - 1);
    u.target = -1;
  }

  /** Seuls les assaillants au corps à corps occupent une place autour de la cible ; les tireurs à distance non. */
  private occupiesSlot(u: Unit): boolean {
    return u.state !== 'dead' && u.state !== 'flee' && u.target >= 0 && (u.role.keepDistance === 0 || u.rushTimer > 0);
  }

  private countAttackers(): void {
    this.attackers.fill(0);
    for (const u of this.units) {
      if (this.occupiesSlot(u)) this.attackers[u.target]++;
    }
  }

  private steerFlee(u: Unit): void {
    let fx = 0;
    let fy = 0;
    this.grid.query(u.x, u.y, this.tuning.fleeRadius, (e) => {
      if (e.team === u.team) return;
      const dx = u.x - e.x;
      const dy = u.y - e.y;
      const d2 = dx * dx + dy * dy + 1;
      fx += dx / d2;
      fy += dy / d2;
    });
    const len = hypot(fx, fy);
    if (len < 1e-6) {
      // Personne autour : on court vers son côté du terrain.
      const homeY = u.team === 'gnomes' ? this.zone.y + this.zone.height : this.zone.y;
      fx = 0;
      fy = Math.sign(homeY - u.y) || 1;
    } else {
      fx /= len;
      fy /= len;
    }
    u.vx = fx * u.speed * this.tuning.fleeSpeed;
    u.vy = fy * u.speed * this.tuning.fleeSpeed;
    if (Math.abs(u.vx) > 1) u.facing = u.vx > 0 ? 1 : -1;
  }

  // ---------------------------------------------------------------- attaques

  private updateCharge(u: Unit): void {
    const charge = u.role.charge!;
    const tc = this.tuning.charge;
    u.stateTimer -= this.dt;
    u.vx = u.chargeDir.x * u.speed * charge.speedMultiplier;
    u.vy = u.chargeDir.y * u.speed * charge.speedMultiplier;
    let hit: Unit | undefined;
    this.grid.query(u.x, u.y, u.radius + 14, (e) => {
      if (hit || e.team === u.team || e.state === 'dead') return;
      if (hypot(e.x - u.x, e.y - u.y) <= u.radius + e.radius + 1.5) hit = e;
    });
    const clash = this.data.battle.gags.headClash;
    if (hit && hit.charging && this.gagCount.headClash < clash.cap && this.rng.chance(clash.chance)) {
      // Choc de têtes : les deux chargeurs rebondissent l'un sur l'autre et restent assommés.
      this.gagCount.headClash++;
      const other = hit;
      for (const [a, b] of [[u, other], [other, u]] as const) {
        const ax = a.x - b.x;
        const ay = a.y - b.y;
        const al = hypot(ax, ay) || 1;
        a.kx += (ax / al) * 120;
        a.ky += (ay / al) * 120;
        a.charging = false;
        a.chargeCooldown = a.role.charge ? a.role.charge.cooldown : 3;
        this.stunUnit(a, clash.stun);
      }
      this.events.push({ type: 'gag', unit: u.index, kind: 'headClash', x: (u.x + other.x) / 2, y: (u.y + other.y) / 2 });
      return;
    }
    if (hit) {
      const ix = (u.x + hit.x) / 2;
      const iy = (u.y + hit.y) / 2;
      this.events.push({ type: 'impact', unit: u.index, x: ix, y: iy });
      const victims: Unit[] = [];
      this.grid.query(ix, iy, charge.splashRadius + this.maxRadius, (e) => {
        if (e.team !== u.team && e.state !== 'dead' && hypot(e.x - ix, e.y - iy) <= charge.splashRadius + e.radius) victims.push(e);
      });
      for (const v of victims) {
        const main = v === hit;
        const ax = v.x - u.x;
        const ay = v.y - u.y;
        const al = hypot(ax, ay) || 1;
        // Mélange direction de charge et éloignement : la cible est projetée, les voisins écartés.
        const kx = u.chargeDir.x * tc.pushAlong + (ax / al) * (1 - tc.pushAlong);
        const ky = u.chargeDir.y * tc.pushAlong + (ay / al) * (1 - tc.pushAlong);
        const dmg = this.rollDamage(u, u.damage * charge.damage) * (main ? 1 : tc.splashDamage);
        this.applyDamage(v, dmg, u, kx, ky, charge.knockback * (main ? 1 : tc.splashKnockback));
        if (main && charge.lift > 0) this.launchUnit(v, charge.lift / Math.sqrt(v.mass));
      }
      u.kx -= u.chargeDir.x * tc.recoil;
      u.ky -= u.chargeDir.y * tc.recoil;
      u.charging = false;
      u.chargeCooldown = charge.cooldown * this.rng.range(...tc.cooldownJitter);
      u.attackCooldowns = u.attackCooldowns.map((c) => Math.max(c, tc.attackLock));
    } else if (u.stateTimer <= 0) {
      u.charging = false;
      u.chargeCooldown = charge.cooldown * tc.missCooldown;
    }
  }

  /** Coup de base qui touche : dégâts, puis effets des upgrades (onHit) et épines de la cible (mêlée). */
  private basicHit(u: Unit, target: Unit, damage: number, dirX: number, dirY: number, knockback: number, melee: boolean): void {
    this.applyDamage(target, damage, u, dirX, dirY, knockback);
    for (const h of u.onHit) {
      if (target.state === 'dead' && h.effects.every((e) => !('at' in e) || e.at !== 'self')) continue;
      if (h.chance < 1 && !this.rng.chance(h.chance)) continue;
      runEffects(this, h.effects, { source: u, team: u.team, x: target.x, y: target.y, target, fromX: u.x, fromY: u.y });
    }
    if (melee && target.thorns > 0 && u.state !== 'dead') this.applyDamage(u, damage * target.thorns, target, -dirX, -dirY, 0, true);
  }

  private performAttack(u: Unit, target: Unit, attack: AttackDef, nx: number, ny: number, dist: number): void {
    if (attack.kind === 'melee') {
      this.meleeStrike(u, target, attack, nx, ny);
      return;
    }
    this.events.push({ type: 'attack', unit: u.index, target: target.index, kind: attack.kind });
    const damage = this.rollDamage(u, u.damage * attack.damage);
    // Tir : on vise la position actuelle, avec dispersion. La cible peut avoir bougé entre-temps.
    const speed = attack.projectileSpeed ?? 150;
    const angle = this.rng.range(0, Math.PI * 2);
    const offset = this.rng.next() * attack.spread;
    const toX = target.x + cos(angle) * offset;
    const toY = target.y + sin(angle) * offset;
    this.projectiles.push({
      id: this.nextProjectileId++,
      team: u.team,
      owner: u.index,
      attack,
      damage,
      visual: attack.visual ?? 'arrow',
      arc: Math.min(14, dist * 0.15),
      fromX: u.x,
      fromY: u.y,
      toX,
      toY,
      flightTime: Math.max(0.1, dist / speed),
      age: 0,
      x: u.x,
      y: u.y,
      done: false,
    });
  }

  /** @internal EffectHost */
  rollDamage(u: Unit, base: number): number {
    const fury = 1 + this.fury[u.team] * (u.hero ? this.data.battle.rules.underdog.heroFactor : 1);
    return base * fury * this.buffOf(u, 'damage') * this.data.battle.rules.damageScale * this.rng.range(...this.tuning.damageSpread);
  }

  /** Rage du camp mené : plus l'écart de force est grand, plus il frappe fort. Empêche l'effet boule de neige. */
  private updateFury(): void {
    const { threshold, maxBonus, fullAt } = this.data.battle.rules.underdog;
    const sg = this.strength('gnomes');
    const sb = this.strength('goblins');
    for (const team of TEAMS) {
      const deficit = team === 'gnomes' ? sb - sg : sg - sb;
      this.fury[team] = maxBonus * Math.min(1, Math.max(0, (deficit - threshold) / (fullAt - threshold)));
    }
  }

  /** silent : dégâts continus (zone) sans événement 'hit', pour ne pas noyer le rendu sous les flashs. */
  private applyDamage(t: Unit, damage: number, source: Unit | null, dirX: number, dirY: number, knockback: number, silent = false): void {
    if (t.state === 'dead') return;
    const rules = this.data.battle.rules;
    // Événement final : les coups des combattants sont décuplés pour trancher vite (pas les dégâts du décor).
    if (source && !silent) damage *= this.finaleDamageMult(this.rangedHit);
    damage *= this.buffOf(t, 'armor');
    t.hp -= damage;
    t.kx += (dirX * knockback) / t.mass;
    t.ky += (dirY * knockback) / t.mass;
    t.morale -= (rules.moraleLossOnHit * damage) / t.maxHp;
    // Les tirs alliés et sur soi ne comptent pas comme des exploits.
    if (source && source.team !== t.team) {
      source.damageDealt += damage;
      if (source.lifesteal > 0 && source.state !== 'dead') source.hp = Math.min(source.maxHp, source.hp + damage * source.lifesteal);
    }
    if (!silent) this.events.push({ type: 'hit', unit: t.index, source: source?.index ?? -1, damage, knockback });
    if (t.hp <= 0) {
      this.kill(t, source);
      return;
    }
    if (t.gag === 'dance' && !silent) {
      t.gag = 'none';
      this.events.push({ type: 'gag', unit: t.index, kind: 'danceInterrupted', x: t.x, y: t.y });
    }
    this.maybeLoseWeapon(t, dirX, dirY, knockback);
    // Gros recul : l'unité décolle et rebondira en retombant.
    const bounce = this.tuning.bounce;
    const push = knockback / t.mass;
    if (push > bounce.threshold) this.launchUnit(t, (push - bounce.threshold) * bounce.lift);
  }

  /** Arme perdue : sur un gros coup, rarement, l'arme s'envole et l'unité court la ramasser. */
  private maybeLoseWeapon(t: Unit, dirX: number, dirY: number, knockback: number): void {
    const lw = this.data.battle.gags.lostWeapon;
    if (t.hero || t.gag !== 'none' || knockback / t.mass < this.tuning.bounce.threshold * 0.6) return;
    if (this.gagCount.lostWeapon >= lw.cap || !this.rng.chance(lw.chance)) return;
    this.gagCount.lostWeapon++;
    const f = this.field;
    t.gag = 'fetch';
    t.gagTimer = lw.timeout;
    t.gagX = Math.min(f.x + f.width - 4, Math.max(f.x + 4, t.x + dirX * lw.distance + this.rng.range(-4, 4)));
    t.gagY = Math.min(f.y + f.height - 4, Math.max(f.y + 4, t.y + dirY * lw.distance + this.rng.range(-4, 4)));
    this.events.push({ type: 'gag', unit: t.index, kind: 'weaponLost', x: t.gagX, y: t.gagY });
  }

  /** Danse de victoire prématurée : rare, et seulement à l'écart de la mêlée. */
  private maybeDance(killer: Unit): void {
    const vd = this.data.battle.gags.victoryDance;
    if (killer.state === 'dead' || killer.gag !== 'none' || killer.z > 0 || this.gagCount.victoryDance >= vd.cap) return;
    let alone = true;
    this.grid.query(killer.x, killer.y, vd.isolation, (o) => {
      if (o.team !== killer.team && o.state !== 'dead' && hypot(o.x - killer.x, o.y - killer.y) <= vd.isolation) alone = false;
    });
    if (!alone || !this.rng.chance(vd.chance)) return;
    this.gagCount.victoryDance++;
    killer.gag = 'dance';
    killer.gagTimer = vd.duration;
    this.events.push({ type: 'gag', unit: killer.index, kind: 'dance', x: killer.x, y: killer.y });
  }

  /** K.O. aérien : de temps en temps (toujours pour un héros), le vaincu s'envole avant de retomber. */
  private maybeKoLaunch(t: Unit): void {
    if (this.landing || t.z > 0) return;
    const ko = this.tuning.koLaunch;
    const push = hypot(t.kx, t.ky);
    const chance = t.hero ? ko.heroChance : Math.min(ko.maxChance, ko.chance + (ko.perKnockback * push) / 100);
    if (!this.rng.chance(chance)) return;
    t.kx *= ko.push;
    t.ky *= ko.push;
    this.launchUnit(t, this.rng.range(...ko.lift));
  }

  /** @internal EffectHost — projette une unité en l'air (vitesse verticale minimale). */
  launchUnit(u: Unit, lift: number): void {
    if (lift <= 0) return;
    u.vz = Math.max(u.vz, lift);
    u.charging = false;
    u.castUntil = 0;
    if (u.roll) this.endRoll(u, false);
    if (u.z <= 0) {
      u.z = 0.001;
      this.events.push({ type: 'launch', unit: u.index });
    }
  }

  /** Vol balistique : peu de frottement, gravité, atterrissage avec étourdissement. */
  private moveAirborne(u: Unit): void {
    const dt = this.dt;
    const air = this.tuning.airborne;
    u.x += u.kx * dt;
    u.y += u.ky * dt;
    u.kx *= this.airDecayPerTick;
    u.ky *= this.airDecayPerTick;
    u.vz -= air.gravity * dt;
    u.z += u.vz * dt;
    this.clampToField(u);
    if (u.z > 0) return;
    const impact = -u.vz;
    u.z = 0;
    u.vz = 0;
    u.vx = u.vy = 0;
    if (u.state !== 'dead') {
      this.landing = true;
      this.applyDamage(u, (air.landingDamage * u.maxHp * impact) / 100, null, 0, 0, 0, true);
      this.landing = false;
    }
    this.bowl(u, impact);
    const bounce = this.tuning.bounce;
    if (impact > bounce.minImpact) {
      // Rebond : on repart vers le haut, un peu moins vite à chaque fois.
      u.vz = impact * bounce.restitution;
      u.z = 0.001;
      this.events.push({ type: 'bounce', unit: u.index, x: u.x, y: u.y, impact });
      return;
    }
    if (u.state !== 'dead') u.stunTimer = air.stun;
    this.events.push({ type: 'land', unit: u.index, x: u.x, y: u.y, impact, dead: u.state === 'dead' });
  }

  /** Effet bowling : en retombant, l'unité (vivante ou non) repousse et étourdit ceux sur qui elle tombe, sans dégâts. */
  private bowl(u: Unit, impact: number): void {
    const b = this.data.battle.gags.bowling;
    if (impact < b.minImpact) return;
    this.grid.query(u.x, u.y, u.radius + this.maxRadius + b.reach, (o) => {
      if (o === u || o.state === 'dead' || o.z > 0) return;
      const d = hypot(o.x - u.x, o.y - u.y);
      if (d > u.radius + o.radius + b.reach) return;
      const nx = d > 0.01 ? (o.x - u.x) / d : 1;
      const ny = d > 0.01 ? (o.y - u.y) / d : 0;
      o.kx += (nx * b.push) / o.mass;
      o.ky += (ny * b.push) / o.mass;
      if (b.stun > 0) this.stunUnit(o, b.stun);
      this.events.push({ type: 'gag', unit: o.index, kind: 'bowled', x: o.x, y: o.y });
    });
  }

  private kill(t: Unit, killer: Unit | null): void {
    const rules = this.data.battle.rules;
    t.hp = 0;
    t.state = 'dead';
    t.charging = false;
    t.deathTime = this.time;
    this.releaseTarget(t);
    if (killer && killer.team !== t.team) killer.kills++;
    this.events.push({ type: 'death', unit: t.index, killer: killer?.index ?? -1 });
    this.maybeKoLaunch(t);
    if (killer && killer.team !== t.team) this.maybeDance(killer);
    this.grid.query(t.x, t.y, rules.allyDeathRadius, (o) => {
      if (o.state === 'dead' || hypot(o.x - t.x, o.y - t.y) > rules.allyDeathRadius) return;
      // La mort d'un héros pèse plus lourd sur le moral.
      const weight = t.hero ? this.tuning.heroDeathWeight : 1;
      if (o.team === t.team) o.morale -= rules.moraleLossOnAllyDeath * weight;
      else o.morale = Math.min(1, o.morale + this.tuning.moraleGainOnEnemyDeath * weight);
    });
  }

  private updateProjectiles(): void {
    for (const p of this.projectiles) {
      if (p.done) continue;
      p.age += this.dt;
      const k = Math.min(1, p.age / p.flightTime);
      p.x = p.fromX + (p.toX - p.fromX) * k;
      p.y = p.fromY + (p.toY - p.fromY) * k;
      if (k < 1) continue;
      p.done = true;
      if (p.effects) {
        this.landEffectProjectile(p);
        continue;
      }
      let hit: Unit | undefined;
      let best = Infinity;
      this.grid.query(p.x, p.y, this.maxRadius + this.tuning.hitTolerance, (e) => {
        if (e.team === p.team || e.state === 'dead') return;
        const d = hypot(e.x - p.x, e.y - p.y);
        if (d <= e.radius + this.tuning.hitTolerance && d < best) {
          best = d;
          hit = e;
        }
      });
      if (hit) {
        const dx = p.toX - p.fromX;
        const dy = p.toY - p.fromY;
        const l = hypot(dx, dy) || 1;
        const owner = this.units[p.owner];
        // Flèches et cailloux : décuplés moins fort que les coups au contact pendant l'événement final.
        this.rangedHit = true;
        if (owner && p.attack) this.basicHit(owner, hit, p.damage, dx / l, dy / l, p.attack.knockback, false);
        else this.applyDamage(hit, p.damage, owner, dx / l, dy / l, p.attack?.knockback ?? 0);
        this.rangedHit = false;
      } else {
        this.events.push({ type: 'miss', x: p.x, y: p.y, source: p.owner });
      }
    }
    // Purge en place pour garder un tableau court.
    let w = 0;
    for (const p of this.projectiles) if (!p.done) this.projectiles[w++] = p;
    this.projectiles.length = w;
  }

  // ---------------------------------------------------------------- mouvement

  private move(u: Unit): void {
    if (u.swallowed) return;
    const dt = this.dt;
    const rules = this.data.battle.rules;
    const decay = this.decayPerTick;
    if (u.z > 0) {
      this.moveAirborne(u);
      return;
    }
    if (u.state === 'dead') {
      // Les corps glissent encore un peu sous l'effet du dernier coup.
      u.x += u.kx * dt;
      u.y += u.ky * dt;
      u.kx *= decay;
      u.ky *= decay;
      this.clampToField(u);
      return;
    }

    let sx = 0;
    let sy = 0;
    this.grid.query(u.x, u.y, u.radius * 2 + 12, (o) => {
      if (o === u || o.state === 'dead' || o.z > 0) return;
      const dx = u.x - o.x;
      const dy = u.y - o.y;
      const d = hypot(dx, dy) || 0.01;
      const sep = this.tuning.separation;
      const ally = o.team === u.team;
      const minD = u.radius + o.radius + (ally ? sep.allyGap : sep.enemyGap);
      if (d < minD + sep.reach) {
        const push = ((minD + sep.reach - d) / (minD + sep.reach)) * rules.separationStrength * (ally ? 1 : sep.enemyFactor);
        sx += (dx / d) * push;
        sy += (dy / d) * push;
      }
      // Recouvrement franc : on sépare les corps, le plus lourd bouge moins.
      const overlap = u.radius + o.radius - d;
      if (overlap > 0) {
        const share = o.mass / (u.mass + o.mass);
        u.x += (dx / d) * overlap * share * 0.5;
        u.y += (dy / d) * overlap * share * 0.5;
      }
    });

    this.wanderAngle[u.index] += this.rng.range(-1, 1) * this.tuning.wanderTurn * dt;
    const wa = this.wanderAngle[u.index];
    const slow = (u.slowUntil > this.time ? u.slowFactor : 1) * (u.roll ? 1 : this.buffOf(u, 'speed'));
    if (u.slowUntil <= this.time) u.slowFactor = 1;
    let vx = u.vx * slow + sx + cos(wa) * rules.wander;
    let vy = u.vy * slow + sy + sin(wa) * rules.wander;

    // Les murs repoussent doucement : personne ne reste coincé dans un coin.
    const f = this.field;
    const margin = this.tuning.walls.margin;
    const wallPush = u.speed * this.tuning.walls.push;
    const near = (d: number) => Math.max(0, (margin - d) / margin) * wallPush;
    vx += near(u.x - f.x) - near(f.x + f.width - u.x);
    vy += near(u.y - f.y) - near(f.y + f.height - u.y);

    // Hors de la zone : on revient vers le centre.
    const z = this.zone;
    if (u.x < z.x || u.x > z.x + z.width || u.y < z.y || u.y > z.y + z.height) {
      const cx = z.x + z.width / 2 - u.x;
      const cy = z.y + z.height / 2 - u.y;
      const cl = hypot(cx, cy) || 1;
      vx += (cx / cl) * u.speed * this.tuning.zonePull;
      vy += (cy / cl) * u.speed * this.tuning.zonePull;
      const zoneDamage = (this.finale.zoneDamage ?? this.data.battle.ending.zoneDamage) * u.maxHp * dt;
      if (zoneDamage > 0) this.applyDamage(u, zoneDamage, null, 0, 0, 0, true);
      if (u.hp <= 0) return;
    }

    u.x += (vx + u.kx) * dt;
    u.y += (vy + u.ky) * dt;
    u.kx *= decay;
    u.ky *= decay;
    this.clampToField(u);
  }

  private clampToField(u: Unit): void {
    const f = this.field;
    u.x = Math.min(f.x + f.width - u.radius, Math.max(f.x + u.radius, u.x));
    u.y = Math.min(f.y + f.height - u.radius, Math.max(f.y + u.radius, u.y));
  }

  // ---------------------------------------------------------------- équipements et effets

  /** Attaque spéciale d'une upgrade ou sort du rôle, avec son éventuel raté. Renvoie vrai si elle a été utilisée. */
  private trySpecial(u: Unit, target: Unit, gap: number): boolean {
    for (let i = 0; i < u.abilities.length; i++) {
      const ability = u.abilities[i];
      const sp = ability.special;
      if (!sp || sp.trigger || u.specialCooldowns[i] > 0 || gap < sp.minRange || gap > sp.maxRange) continue;
      if (sp.maxUses !== undefined && u.specialUses[i] >= sp.maxUses) continue;
      if (ability.signature && this.time < this.nextSignatureAt + (u.team === this.lastSignatureTeam ? this.tuning.signatureTurn : 0)) continue;
      const ctx: EffectContext = { source: u, team: u.team, x: target.x, y: target.y, target, fromX: u.x, fromY: u.y };
      // Rien à transformer ou à avaler : on garde la capacité pour plus tard (sans tirage aléatoire).
      if (!canCast(this, sp.effects, ctx)) continue;
      u.specialCooldowns[i] = sp.cooldown * this.rng.range(...this.tuning.cooldownJitter);
      let misfire = false;
      if (sp.misfire && this.rng.chance(sp.misfire.chance)) {
        misfire = true;
        // Le tir part de travers et n'épargne plus personne.
        ctx.team = null;
        if (sp.misfire.mode === 'self') {
          Object.assign(ctx, { x: u.x, y: u.y, target: u });
        } else if (sp.misfire.mode === 'ally') {
          const ally = this.nearest(u, (o) => o.team === u.team && o !== u);
          if (ally) Object.assign(ctx, { x: ally.x, y: ally.y, target: ally });
        } else {
          const a = this.rng.range(0, Math.PI * 2);
          const d = hypot(target.x - u.x, target.y - u.y);
          Object.assign(ctx, { x: u.x + cos(a) * d, y: u.y + sin(a) * d, target: undefined });
        }
      }
      this.useAbility(u, i, sp, ctx, misfire);
      return true;
    }
    return false;
  }

  /** Capacités à déclenchement automatique (seuil de PV) : mode Giga. */
  private tryTriggered(u: Unit): void {
    for (let i = 0; i < u.abilities.length; i++) {
      const sp = u.abilities[i].special;
      if (!sp?.trigger || u.specialCooldowns[i] > 0 || u.hp > u.maxHp * sp.trigger.hpBelow) continue;
      if (sp.maxUses !== undefined && u.specialUses[i] >= sp.maxUses) continue;
      u.specialCooldowns[i] = sp.cooldown;
      this.useAbility(u, i, sp, { source: u, team: u.team, x: u.x, y: u.y, target: u, fromX: u.x, fromY: u.y }, false);
    }
  }

  /** Lance une capacité : tout de suite, ou après son anticipation (windup) si rien ne l'interrompt. */
  private useAbility(u: Unit, i: number, sp: SpecialDef, ctx: EffectContext, misfire: boolean): void {
    const ability = u.abilities[i];
    u.specialUses[i]++;
    // Une signature (même déclenchée, comme le mode Giga) repousse la suivante : les grands moments restent rares.
    if (ability.signature) {
      this.nextSignatureAt = this.time + this.rng.range(...this.tuning.signatureGap);
      this.lastSignatureTeam = u.team;
    }
    if (sp.windup <= 0) {
      this.events.push({ type: 'special', unit: u.index, ability: ability.id, misfire });
      runEffects(this, sp.effects, ctx);
      return;
    }
    const until = this.time + sp.windup;
    u.castUntil = until;
    u.charging = false;
    // Prise d'élan : il recule face à sa cible avant de s'élancer.
    const [bx, by] = [ctx.x - u.x, ctx.y - u.y];
    const bl = hypot(bx, by) || 1;
    u.vx = (-bx / bl) * u.speed * sp.windupBack;
    u.vy = (-by / bl) * u.speed * sp.windupBack;
    if (Math.abs(bx) > 1) u.facing = bx > 0 ? 1 : -1;
    this.events.push({ type: 'special', unit: u.index, ability: ability.id, misfire, windup: sp.windup });
    this.defer(sp.windup, () => {
      // Interrompu (sonné, projeté, transformé, avalé, K.O.) : le coup ne part pas et l'utilisation est rendue.
      if (u.castUntil !== until || u.state === 'dead' || u.z > 0 || u.swallowed || u.transformUntil > this.time) {
        if (u.castUntil === until) u.castUntil = 0;
        u.specialUses[i]--;
        return;
      }
      u.castUntil = 0;
      u.vx = u.vy = 0;
      const t = ctx.target;
      // La cible a bougé pendant l'anticipation : on vise là où elle est maintenant.
      if (t && t !== u && t.state !== 'dead' && !t.swallowed) Object.assign(ctx, { x: t.x, y: t.y });
      Object.assign(ctx, { fromX: u.x, fromY: u.y });
      this.events.push({ type: 'cast', unit: u.index, ability: ability.id });
      runEffects(this, sp.effects, ctx);
    });
  }

  /** Multiplicateur du bonus en cours (1 sans bonus). */
  private buffOf(u: Unit, key: 'damage' | 'rate' | 'speed' | 'armor'): number {
    return u.buff && u.buff.until > this.time ? u.buff[key] : 1;
  }

  /** @internal EffectHost */
  buffUnit(u: Unit, effect: Extract<EffectDef, { type: 'buff' }>): void {
    if (u.state === 'dead') return;
    u.buff = { until: this.time + effect.duration, damage: effect.damage, rate: effect.rate, speed: effect.speed, armor: effect.armor };
    if (effect.heal > 0) u.hp = Math.min(u.maxHp, u.hp + effect.heal * u.maxHp);
    // Le comeback : il se relève d'un coup, sans peur.
    u.morale = 1;
    u.stunTimer = 0;
    if (u.state === 'flee') u.state = 'choose';
    this.events.push({ type: 'buff', unit: u.index, duration: effect.duration });
  }

  /** @internal EffectHost — l'unité se met en boule et part dans une direction. */
  startRoll(u: Unit, effect: Extract<EffectDef, { type: 'roll' }>, dirX: number, dirY: number): void {
    if (u.state === 'dead' || u.z > 0) return;
    u.roll = { until: this.time + effect.duration, dx: dirX, dy: dirY, effect, hit: [] };
    u.charging = false;
    u.stunTimer = 0;
    this.events.push({ type: 'roll', unit: u.index, phase: 'start', hits: 0 });
    this.updateRoll(u);
  }

  /** Roulade : trajectoire de boule de billard, renverse chaque ennemi touché une fois. */
  private updateRoll(u: Unit): void {
    const r = u.roll!;
    if (this.time >= r.until) {
      this.endRoll(u, true);
      return;
    }
    const f = this.field;
    const e = r.effect;
    // Rebond sur les murs du terrain : la composante vers le mur s'inverse.
    let bounced = false;
    if ((u.x <= f.x + u.radius + 1 && r.dx < 0) || (u.x >= f.x + f.width - u.radius - 1 && r.dx > 0)) {
      r.dx = -r.dx;
      bounced = true;
    }
    if ((u.y <= f.y + u.radius + 1 && r.dy < 0) || (u.y >= f.y + f.height - u.radius - 1 && r.dy > 0)) {
      r.dy = -r.dy;
      bounced = true;
    }
    if (bounced) this.events.push({ type: 'roll', unit: u.index, phase: 'bounce', hits: r.hit.length });
    u.vx = r.dx * e.speed;
    u.vy = r.dy * e.speed;
    u.kx = u.ky = 0;
    if (Math.abs(r.dx) > 0.05) u.facing = r.dx > 0 ? 1 : -1;
    const victims: Unit[] = [];
    this.grid.query(u.x, u.y, u.radius + this.maxRadius + e.reach, (o) => {
      if (o.team === u.team || o.state === 'dead' || o.z > 0 || r.hit.includes(o.index)) return;
      if (hypot(o.x - u.x, o.y - u.y) <= u.radius + o.radius + e.reach) victims.push(o);
    });
    victims.sort((a, b) => a.index - b.index);
    for (const o of victims) {
      r.hit.push(o.index);
      // Projetée sur le côté de la trajectoire, un peu vers l'avant.
      const ax = o.x - u.x;
      const ay = o.y - u.y;
      const side = ax * -r.dy + ay * r.dx >= 0 ? 1 : -1;
      const px = r.dx * 0.5 + -r.dy * side;
      const py = r.dy * 0.5 + r.dx * side;
      const pl = hypot(px, py) || 1;
      const dmg = (e.power > 0 ? this.rollDamage(u, u.damage * e.power) : 0) + e.amount;
      this.applyDamage(o, dmg, u, px / pl, py / pl, e.knockback);
      if (o.state !== 'dead' && e.lift > 0 && (e.heroes || !o.hero)) this.launchUnit(o, e.lift / Math.sqrt(o.mass));
    }
  }

  /** Fin de roulade : étourdi (si elle est allée au bout), puis petite danse s'il a renversé assez de monde. */
  private endRoll(u: Unit, finished: boolean): void {
    const r = u.roll!;
    u.roll = null;
    u.vx = u.vy = 0;
    this.events.push({ type: 'roll', unit: u.index, phase: 'end', hits: r.hit.length });
    if (!finished || u.state === 'dead') return;
    if (r.effect.stun > 0) this.stunUnit(u, r.effect.stun);
    if (r.effect.dance > 0 && r.hit.length >= r.effect.dance) {
      this.defer(r.effect.stun + 0.05, () => {
        if (u.state === 'dead' || u.z > 0 || u.gag !== 'none' || u.stunTimer > 0 || u.roll || u.swallowed) return;
        u.gag = 'dance';
        u.gagTimer = r.effect.danceTime;
        this.events.push({ type: 'gag', unit: u.index, kind: 'dance', x: u.x, y: u.y });
      });
    }
  }

  /** @internal EffectHost — la victime disparaît dans la bouche du lanceur. */
  swallowUnit(victim: Unit, by: Unit, effect: Extract<EffectDef, { type: 'swallow' }>): void {
    if (victim.state === 'dead' || victim.swallowed) return;
    victim.swallowed = { by: by.index, until: this.time + effect.duration, effect };
    victim.vx = victim.vy = victim.kx = victim.ky = 0;
    victim.charging = false;
    victim.castUntil = 0;
    victim.stunTimer = 0;
    victim.gag = 'none';
    victim.x = by.x;
    victim.y = by.y;
    this.releaseTarget(victim);
    // Ceux qui la visaient la perdent de vue (ils choisiront une autre cible à leur prochaine décision).
    for (const o of this.units) if (o.target === victim.index) this.releaseTarget(o);
    this.events.push({ type: 'swallow', unit: victim.index, by: by.index, duration: effect.duration });
  }

  /** Recrachée devant son mangeur, en vrille (envol) ; hurt : dégâts de sortie (pas après la fin du combat). */
  private spit(u: Unit, hurt: boolean): void {
    const { by: byIndex, effect } = u.swallowed!;
    u.swallowed = null;
    const by = this.units[byIndex];
    const t = by.target >= 0 ? this.units[by.target] : undefined;
    let dx = t && t.state !== 'dead' && t !== u ? t.x - by.x : by.facing;
    let dy = t && t.state !== 'dead' && t !== u ? t.y - by.y : 0;
    const l = hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    u.x = by.x + dx * (by.radius + u.radius + 2);
    u.y = by.y + dy * (by.radius + u.radius + 2);
    this.clampToField(u);
    this.events.push({ type: 'spit', unit: u.index, by: byIndex });
    if (!hurt) return;
    u.kx = (dx * effect.force) / u.mass;
    u.ky = (dy * effect.force) / u.mass;
    this.launchUnit(u, effect.lift / Math.sqrt(u.mass));
    const source = by.state === 'dead' ? null : by;
    const dmg = (source && effect.power > 0 ? this.rollDamage(source, source.damage * effect.power) : 0) + effect.amount;
    if (dmg > 0) this.applyDamage(u, dmg, source, dx, dy, 0);
  }

  private nearest(u: Unit, accept: (o: Unit) => boolean): Unit | undefined {
    let best: Unit | undefined;
    let bestD = Infinity;
    for (const o of this.units) {
      if (o.state === 'dead' || o.swallowed || !accept(o)) continue;
      const d = hypot(o.x - u.x, o.y - u.y);
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  /** @internal EffectHost */
  defer(delay: number, run: () => void): void {
    this.deferred.push({ at: this.time + delay, run });
  }

  private runDeferred(): void {
    if (this.deferred.length === 0) return;
    const due = this.deferred.filter((d) => d.at <= this.time);
    if (due.length === 0) return;
    const keep = this.deferred.filter((d) => d.at > this.time);
    this.deferred.length = 0;
    this.deferred.push(...keep);
    for (const d of due) d.run();
  }

  /** Seconde vague : une troupe de réserve entre par son côté du terrain. */
  private enterFromBack(team: TeamId, def: UnitDef): void {
    if (this.result) return;
    const f = this.field;
    const fromBottom = team === 'gnomes';
    const x = f.x + 10 + this.rng.next() * (f.width - 20);
    const y = fromBottom ? f.y + f.height - def.radius - 1 : f.y + def.radius + 1;
    this.createUnit(team, def, x, y);
    const u = this.units[this.units.length - 1];
    this.events.push({ type: 'spawn', unit: u.index });
  }

  /** @internal EffectHost — des supporters sautent le muret et rejoignent leur camp. */
  spawnReinforcements(effect: Extract<EffectDef, { type: 'spawn' }>, ctx: Ctx): void {
    let teams: TeamId[];
    if (effect.team === 'both') teams = [...TEAMS];
    else if (effect.team === 'losing') {
      const sg = this.strength('gnomes');
      const sb = this.strength('goblins');
      if (sg === sb) return;
      teams = [sg < sb ? 'gnomes' : 'goblins'];
    } else if (effect.team === 'self') {
      // Sifflet à supporters : les fans du lanceur sautent des gradins, à sa hauteur.
      // Raté (le tir n'épargne plus personne) : ce sont les supporters d'en face qui répondent.
      if (!ctx.source) return;
      teams = [ctx.team === null ? other(ctx.source.team) : ctx.source.team];
      if (effect.visual) this.events.push({ type: 'effect', visual: effect.visual, x: ctx.source.x, y: ctx.source.y, radius: 0, source: ctx.source.index });
    } else teams = [effect.team];
    const centerX = effect.team === 'self' && ctx.source ? ctx.source.x : ctx.x;
    const f = this.field;
    if (effect.from === 'source' && ctx.source) {
      // Invocation : les unités surgissent autour du lanceur avec un petit saut.
      const src = ctx.source;
      for (const team of teams) {
        const def = this.unitDef(effect.units[team]!);
        for (let i = 0; i < effect.count; i++) {
          const a = this.rng.range(0, Math.PI * 2);
          const r = src.radius + def.radius + this.rng.range(1, 4);
          this.createUnit(team, def, src.x + cos(a) * r, src.y + sin(a) * r);
          const u = this.units[this.units.length - 1];
          this.clampToField(u);
          u.kx = cos(a) * 30;
          u.ky = sin(a) * 30;
          this.events.push({ type: 'spawn', unit: u.index });
          this.launchUnit(u, effect.jump * this.rng.range(0.8, 1.2));
        }
      }
      return;
    }
    for (const team of teams) {
      const def = this.unitDef(effect.units[team]!);
      // Les gnomes descendent des gradins du bas, les gobelins de ceux du haut.
      const fromBottom = team === 'gnomes';
      for (let i = 0; i < effect.count; i++) {
        const x = Math.min(f.x + f.width - 8, Math.max(f.x + 8, centerX + this.rng.range(-30, 30)));
        const y = fromBottom ? f.y + f.height - def.radius - 1 : f.y + def.radius + 1;
        this.createUnit(team, def, x, y);
        const u = this.units[this.units.length - 1];
        u.ky = (fromBottom ? -1 : 1) * this.rng.range(40, 80);
        // L'apparition est annoncée avant l'envol : le rendu doit connaître l'unité.
        this.events.push({ type: 'spawn', unit: u.index });
        this.launchUnit(u, effect.jump * this.rng.range(0.8, 1.2));
      }
    }
  }

  /** @internal EffectHost */
  random(): number {
    return this.rng.next();
  }

  /** @internal EffectHost */
  queryUnits(x: number, y: number, radius: number, visit: (u: Unit) => void): void {
    this.grid.query(x, y, radius, (u) => {
      if (u.state !== 'dead') visit(u);
    });
  }

  /** @internal EffectHost */
  damage(target: Unit, amount: number, source: Unit | null, dirX: number, dirY: number, knockback: number): void {
    this.applyDamage(target, amount, source, dirX, dirY, knockback);
  }

  /** @internal EffectHost */
  emit(event: BattleEvent): void {
    this.events.push(event);
  }

  /** @internal EffectHost */
  spawnEffectProjectile(effect: Extract<EffectDef, { type: 'projectile' }>, ctx: EffectContext): void {
    const angle = this.rng.range(0, Math.PI * 2);
    const offset = this.rng.next() * effect.spread;
    const toX = ctx.x + cos(angle) * offset;
    const toY = ctx.y + sin(angle) * offset;
    // Tombé du ciel : part d'un peu à côté du point visé, la cloche fait le reste (chute en diagonale).
    const fromX = effect.fromSky ? toX + (this.rng.chance(0.5) ? -1 : 1) * 50 : ctx.fromX;
    const fromY = effect.fromSky ? toY : ctx.fromY;
    const dist = hypot(toX - fromX, toY - fromY);
    this.projectiles.push({
      id: this.nextProjectileId++,
      team: ctx.team,
      owner: ctx.source?.index ?? -1,
      damage: 0,
      effects: effect.effects,
      visual: effect.visual,
      arc: effect.arc,
      fall: effect.fromSky,
      fromX,
      fromY,
      toX,
      toY,
      flightTime: effect.duration ?? Math.max(0.1, dist / effect.speed),
      age: 0,
      x: fromX,
      y: fromY,
      done: false,
    });
  }

  private landEffectProjectile(p: Projectile): void {
    const source = p.owner >= 0 ? this.units[p.owner] : null;
    let target: Unit | undefined;
    let best = Infinity;
    this.grid.query(p.x, p.y, this.maxRadius + this.tuning.hitTolerance, (e) => {
      if (e.state === 'dead' || (p.team !== null && e.team === p.team)) return;
      const d = hypot(e.x - p.x, e.y - p.y);
      if (d <= e.radius + this.tuning.hitTolerance && d < best) {
        best = d;
        target = e;
      }
    });
    runEffects(this, p.effects!, { source, team: p.team, x: p.x, y: p.y, target, fromX: p.fromX, fromY: p.fromY });
  }

  // ---------------------------------------------------------------- incidents d'arène

  private updateIncidents(): void {
    const cfg = this.data.battle.events;
    if (cfg.perMinute <= 0 || this.data.events.length === 0) return;
    const interval = 60 / cfg.perMinute;
    if (this.nextIncidentAt < 0) this.nextIncidentAt = cfg.firstAt + this.rng.range(0, interval);

    if (this.time >= this.nextIncidentAt) {
      const eligible = this.data.events.filter((e) => e.enabled && e.from <= this.time && (e.until === undefined || this.time < e.until));
      if (eligible.length > 0) {
        const boost = this.biome.physics.eventWeights;
        const weights = Object.fromEntries(eligible.map((e) => [e.id, e.weight * (boost[e.id] ?? 1)]).filter(([, w]) => (w as number) > 0));
        const picked = this.rng.weighted(weights);
        const def = eligible.find((e) => e.id === picked)!;
        const target = this.incidentPoint(def);
        if (target) {
          const [x, y] = target;
          // Les projectiles d'incident tombent des gradins, du côté le plus proche.
          const f = this.field;
          const fromX = x + this.rng.range(-cfg.launchSpread, cfg.launchSpread);
          const fromY = y < f.y + f.height / 2 ? f.y - cfg.launchDepth : f.y + f.height + cfg.launchDepth;
          // L'ombre reste jusqu'à l'impact, vol du projectile compris.
          const projectile = def.effects.find((e) => e.type === 'projectile');
          const flight = projectile ? Math.max(0.1, hypot(x - fromX, y - fromY) / projectile.speed) : 0;
          this.pendingIncidents.push({ def, x, y, fromX, fromY, at: this.time + def.telegraph });
          this.events.push({ type: 'incident', event: def.id, label: def.label, visual: def.visual, x, y });
          if (def.telegraph + flight > 0) {
            this.events.push({ type: 'telegraph', event: def.id, visual: def.visual, x, y, radius: def.telegraphRadius, duration: def.telegraph + flight });
          }
        }
      }
      // Les catastrophes s'intensifient à mesure que l'arène se resserre.
      const { minScale } = this.data.battle.ending;
      const ramp = minScale < 1 ? 1 + ((cfg.endRamp - 1) * (1 - this.zoneScale)) / (1 - minScale) : 1;
      this.nextIncidentAt = this.time + (interval / ramp) * this.rng.range(...cfg.intervalJitter);
    }

    for (let i = this.pendingIncidents.length - 1; i >= 0; i--) {
      const inc = this.pendingIncidents[i];
      if (this.time < inc.at) continue;
      this.pendingIncidents.splice(i, 1);
      runEffects(this, inc.def.effects, { source: null, team: null, x: inc.x, y: inc.y, fromX: inc.fromX, fromY: inc.fromY });
    }
  }

  private incidentPoint(def: ArenaEventDef): [number, number] | undefined {
    const alive = this.alive();
    if (alive.length === 0) return undefined;
    const z = this.zone;
    const pick = () => alive[this.rng.int(0, alive.length - 1)];
    switch (def.target) {
      case 'random_unit': {
        const u = pick();
        return [u.x, u.y];
      }
      case 'leading': {
        // Cadeaux du public : visent plutôt le camp qui mène (2 fois sur 3), pour que la pluie ne fige pas le score.
        const sg = this.strength('gnomes');
        const sb = this.strength('goblins');
        const lead = alive.filter((u) => u.team === (sg >= sb ? 'gnomes' : 'goblins'));
        const u = lead.length && this.rng.chance(0.67) ? lead[this.rng.int(0, lead.length - 1)] : pick();
        return [u.x, u.y];
      }
      case 'straggler': {
        // Pluie de cadeaux : de préférence sur ceux qui traînent hors de la zone, sinon n'importe qui.
        const out = alive.filter((u) => u.x < z.x || u.x > z.x + z.width || u.y < z.y || u.y > z.y + z.height);
        const u = out.length && this.rng.chance(0.7) ? out[this.rng.int(0, out.length - 1)] : pick();
        return [u.x, u.y];
      }
      case 'hero': {
        const heroes = alive.filter((u) => u.hero);
        const u = heroes.length ? heroes[this.rng.int(0, heroes.length - 1)] : pick();
        return [u.x, u.y];
      }
      case 'densest': {
        // Quelques candidats tirés au sort, on garde celui qui a le plus de voisins.
        let best = pick();
        let bestCount = -1;
        const { densestCandidates, densestRadius } = this.data.battle.events;
        for (let i = 0; i < densestCandidates; i++) {
          const c = pick();
          let count = 0;
          this.grid.query(c.x, c.y, densestRadius, (o) => {
            if (o.state !== 'dead' && hypot(o.x - c.x, o.y - c.y) <= densestRadius) count++;
          });
          if (count > bestCount) {
            bestCount = count;
            best = c;
          }
        }
        return [best.x, best.y];
      }
      default: {
        const m = this.data.battle.events.pointMargin;
        return [z.x + this.rng.range(m, 1 - m) * z.width, z.y + this.rng.range(m, 1 - m) * z.height];
      }
    }
  }

  // ---------------------------------------------------------------- fin de combat

  /** L'événement final a-t-il commencé ? */
  get finaleActive(): boolean {
    return this.time >= this.data.battle.ending.shrinkStart;
  }

  /** Multiplicateur des coups : 1 avant l'événement final, puis monte jusqu'à damageMult en damageRamp s. */
  finaleDamageMult(ranged = false): number {
    const { shrinkStart, damageRamp } = this.data.battle.ending;
    const damageMult = ranged ? this.data.battle.ending.rangedMult : this.data.battle.ending.damageMult;
    if (this.time < shrinkStart || damageMult <= 1) return 1;
    const k = damageRamp > 0 ? Math.min(1, (this.time - shrinkStart) / damageRamp) : 1;
    return 1 + (damageMult - 1) * k;
  }

  /** Pluie de cadeaux, public qui descend des gradins : un incident de l'événement final à intervalle régulier. */
  private updateFinale(): void {
    const f = this.finale;
    if (!this.finaleActive || f.events.length === 0) return;
    if (this.nextFinaleDropAt < 0) this.nextFinaleDropAt = this.data.battle.ending.shrinkStart;
    while (this.time >= this.nextFinaleDropAt && (f.drops === 0 || this.finaleDrops < f.drops)) {
      this.finaleDrops++;
      // Cadence qui s'accélère : l'intervalle est divisé par (1 + accel × secondes écoulées depuis le début).
      const elapsed = this.time - this.data.battle.ending.shrinkStart;
      this.nextFinaleDropAt += (f.interval / (1 + f.accel * elapsed)) * this.rng.range(0.7, 1.3);
      const id = f.events[this.rng.int(0, f.events.length - 1)];
      const def = this.data.events.find((e) => e.id === id)!;
      const target = this.incidentPoint(def);
      if (!target) return;
      const [x, y] = target;
      this.pendingIncidents.push({ def, x, y, fromX: x, fromY: y, at: this.time + def.telegraph });
      // L'ombre reste jusqu'à l'explosion : vol depuis le ciel, puis mèche au sol.
      const projectile = def.effects.find((e) => e.type === 'projectile');
      const fuse = projectile?.effects.find((e) => e.type === 'fuse');
      const flight = (projectile ? (projectile.duration ?? 0) : 0) + (fuse ? fuse.delay : 0);
      if (def.telegraph + flight > 0) {
        this.events.push({ type: 'telegraph', event: def.id, visual: def.visual, x, y, radius: def.telegraphRadius, duration: def.telegraph + flight });
      }
    }
  }

  private updateZone(): void {
    const { shrinkStart, shrinkEnd, minScale } = this.data.battle.ending;
    const k = Math.min(1, Math.max(0, (this.time - shrinkStart) / (shrinkEnd - shrinkStart)));
    this.zoneScale = this.finale.shrink ? 1 - (1 - minScale) * k : 1;
    const f = this.field;
    const w = f.width * this.zoneScale;
    const h = f.height * this.zoneScale;
    this.zone = { x: f.x + (f.width - w) / 2, y: f.y + (f.height - h) / 2, width: w, height: h };
    if (k > 0 && !this.zoneAnnounced) {
      this.zoneAnnounced = true;
      this.events.push({ type: 'finale', finale: this.finale.id });
      if (this.finale.shrink) this.events.push({ type: 'zone', scale: this.zoneScale });
    }
  }

  private sampleStrength(): void {
    this.history.push({ t: this.time, gnomes: this.strength('gnomes'), goblins: this.strength('goblins') });
  }

  private checkEnd(): void {
    const gnomes = this.alive('gnomes').length;
    const goblins = this.alive('goblins').length;
    let winner: TeamId | 'draw' | null = null;
    let reason: BattleResult['reason'] = 'elimination';
    if (gnomes === 0 || goblins === 0) {
      winner = gnomes > 0 ? 'gnomes' : goblins > 0 ? 'goblins' : 'draw';
    } else if (this.time >= this.data.battle.ending.hardCap) {
      reason = 'timeout';
      const sg = this.strength('gnomes');
      const sb = this.strength('goblins');
      winner = sg === sb ? 'draw' : sg > sb ? 'gnomes' : 'goblins';
    }
    if (!winner) return;
    this.sampleStrength();
    this.result = { winner, reason, duration: this.time, survivors: { gnomes, goblins } };
    this.events.push({ type: 'end', winner, reason });
  }
}

export { other as opposingTeam };
