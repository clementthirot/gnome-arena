// Moteur de combat : boucle à pas fixe, sans aucune dépendance au rendu.
// Même données + même seed = même combat, tick pour tick.
//
// La classe Battle ne garde que l'état du combat et l'ordre des phases d'un tick ; les règles vivent
// dans des modules de fonctions qui reçoivent le combat en premier argument :
//   spawn.ts (mise en place, renforts) · gear.ts (ce qu'apportent les équipements) · ai.ts (décisions, ciblage)
//   movement.ts (déplacement, vol, atterrissage) · combat.ts (attaques, dégâts, morts, gags de coup)
//   projectiles.ts · abilities.ts (capacités spéciales) · status.ts (étourdi, transformé)
//   effects/ (une brique d'effet par fichier, registre dans effects/index.ts) · arena.ts (incidents, finale, fin)
// L'ordre des tirages aléatoires fait partie du contrat : un même appel, au même moment, dans le même ordre.
import type { ArenaEventDef, BattleConfig, BiomeDef, FinaleId, GameData, HeroDef, TeamId, Tuning } from '../data/schema';
import { countAttackers, think } from './ai';
import { checkEnd, noteHighlights, sampleStrength, updateFinale, updateIncidents, updateZone } from './arena';
import { updateFury } from './combat';
import { nthRoot } from './detmath';
import { hypnoSlowdown, updateHypnosis } from './effects/hypnosis';
import { updateRoll } from './effects/roll';
import { spit } from './effects/swallow';
import { SpatialGrid } from './grid';
import { clampToField, move } from './movement';
import { updateProjectiles } from './projectiles';
import { Rng, hashSeed } from './rng';
import { spawnArmies } from './spawn';
import type { BattleEvent, BattleResult, FieldRect, Obstacle, Projectile, Roller, TwistRecord, Unit } from './types';
import { updateRollers } from './effects/roller';
import { updateObstacles } from './effects/obstacle';
import { planTwists, updateTwists, type PlannedTwist } from './twists';

export const TEAMS: readonly TeamId[] = ['gnomes', 'goblins'];

export interface BattleSetup {
  seed: string | number;
  /** Héros engagés ; par défaut, tous les héros actifs des données. */
  heroes?: readonly HeroDef[];
  /** Biome de l'arène (par défaut celui de battle.json). */
  biome?: string;
  /** Upgrades gagnées en cours d'arc, par identifiant de héros (s'ajoutent à heroes[].upgrades). */
  upgrades?: Readonly<Record<string, readonly string[]>>;
  /**
   * Talents cachés débloqués, par identifiant de héros (ids d'équipements marqués talent, src/data/talents.json).
   * Résolus par l'arc (talentsAt) ; absents = aucun talent.
   */
  talents?: Readonly<Record<string, readonly string[]>>;
  /** Force l'événement final (essais, ?finale=) ; par défaut tiré au sort depuis la seed. */
  finale?: FinaleId;
  /** Pouvoir du jour : ce héros déclenche ce talent dès le début du combat (tuning.powerAt), avant tous les autres talents. */
  power?: { hero: string; talent: string };
}

/** @internal Incident annoncé qui n'a pas encore frappé. */
export interface PendingIncident {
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

/** Présente sur le terrain (ni morte, ni avalée) : seule une telle unité est rangée dans la grille. */
export const onField = (u: Unit): boolean => u.state !== 'dead' && !u.swallowed;

export class Battle {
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
  /** Réglages fins (rules.tuning). */
  readonly tuning: Tuning;
  readonly biome: BiomeDef;
  /** Bonus de dégâts du camp mené, recalculé à chaque tick (voir rules.underdog). */
  readonly fury: Record<TeamId, number> = { gnomes: 0, goblins: 0 };
  /** Plus grand rayon d'unité : borne les recherches dans la grille. */
  maxRadius = 0;
  /** Événement final de ce combat, connu dès le départ (tirage à part : il ne décale pas le reste de la seed). */
  readonly finale: BattleConfig['ending']['finales'][number];

  // État interne, partagé par les modules de règles (ne pas lire depuis le rendu).
  /** @internal Seule source d'aléa du combat. */
  readonly rng: Rng;
  /** @internal Part du recul conservée à chaque tick, au sol et en l'air. */
  readonly decayPerTick: number;
  /** @internal */
  readonly airDecayPerTick: number;
  /** @internal Vrai pendant les dégâts d'atterrissage : un K.O. à l'atterrissage ne relance pas l'unité en l'air. */
  landing = false;
  /** @internal Actions différées (coups armés, rayons en charge, renforts), exécutées dans l'ordre des demandes. */
  readonly deferred: { at: number; run: () => void }[] = [];
  /** @internal */
  readonly grid = new SpatialGrid<Unit>(16);
  /** @internal Assaillants au corps à corps de chaque unité (par index). */
  readonly attackers: number[] = [];
  /** @internal Direction d'errance de chaque unité (par index). */
  readonly wanderAngle: number[] = [];
  /** @internal */
  readonly initialHp: Record<TeamId, number> = { gnomes: 0, goblins: 0 };
  /** @internal */
  nextProjectileId = 0;
  /** @internal */
  nextIncidentAt = -1;
  /** Dernier temps fort (signature, talent, incident, retournement de jauge), en s : rythme des incidents. */
  lastHighlightAt = 0;
  /** @internal Dernière signature de héros (s) : les créneaux d'incident l'évitent (events.signatureGuard). */
  lastSignatureAt = -99;
  /** Décors qui occupent le terrain (sapins) : les unités au sol les contournent. */
  obstacles: Obstacle[] = [];
  /** @internal */
  nextObstacleId = 0;
  /** Objets qui roulent à travers le terrain (bûches). */
  rollers: Roller[] = [];
  /** @internal */
  nextRollerId = 0;
  /** @internal Prochain créneau du planning des incidents (indice dans events.schedule). */
  nextSlot = 0;
  /** @internal Aucune signature de héros avant cet instant : une seule à la fois, toutes les 6 à 8 s (tuning.signatureGap). */
  nextSignatureAt = 0;
  /** @internal Camp de la dernière signature : l'autre camp a la main pendant tuning.signatureTurn s quand le créneau s'ouvre. */
  lastSignatureTeam: TeamId | null = null;
  /** @internal Gags déjà joués dans ce combat, pour respecter les plafonds. */
  readonly gagCount = { headClash: 0, victoryDance: 0, lostWeapon: 0 };
  /** @internal */
  readonly pendingIncidents: PendingIncident[] = [];
  /** @internal */
  readonly extraUpgrades: Readonly<Record<string, readonly string[]>>;
  /** @internal */
  readonly talents: Readonly<Record<string, readonly string[]>>;
  /** Pouvoir du jour : unité et rang de la capacité, déclenchée par tryPower (abilities.ts) ; null sans pouvoir. */
  readonly power: { unit: number; ability: number } | null;
  /** @internal */
  zoneAnnounced = false;
  /** @internal */
  nextFinaleDropAt = -1;
  /** @internal */
  finaleDrops = 0;
  /** @internal Vrai pendant l'impact d'un tir : multiplicateur de finale des coups à distance. */
  rangedHit = false;
  /** @internal Bagarre générale en cours ce tick (invasion, ou derniers combattants d'une pluie de cadeaux). */
  brawling = false;
  /** @internal Plan des retournements de situation (src/sim/twists.ts), tiré au départ. */
  twistPlan: PlannedTwist[] = [];
  /** Retournements joués jusqu'ici (heure, levier, camp mené). */
  readonly twists: TwistRecord[] = [];
  /** Rage d'un retournement en cours : le camp mené frappe plus fort jusqu'à `until` (halo rouge au rendu). */
  rage: { team: TeamId; until: number; bonus: number } | null = null;
  /**
   * Hypnose en cours (pouvoir de Triple T, effects/hypnosis.ts) : tout le monde sauf `casters` vit `slowdown` fois plus
   * lentement jusqu'à `until`. decay / airDecay : amortissement du recul par tick pour une unité ralentie.
   */
  hypno: { team: TeamId; source: number; until: number; slowdown: number; casters: number[]; decay: number; airDecay: number } | null = null;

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
    this.talents = setup.talents ?? {};
    const finales = data.battle.ending.finales;
    const forced = setup.finale ? finales.find((f) => f.id === setup.finale) : undefined;
    this.finale = forced ?? this.pickFinale(setup.seed);
    spawnArmies(this, setup.heroes ?? data.heroes.filter((h) => h.active));
    this.power = setupPower(this, setup.power);
    this.twistPlan = planTwists(this, setup.seed);
    sampleStrength(this);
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

  // ---------------------------------------------------------------- boucle

  /** Avance la simulation d'un tick. Sans effet une fois le combat terminé. */
  step(): void {
    if (this.result) return;
    this.events = [];
    this.time += this.dt;
    this.tick++;

    updateHypnosis(this);
    updateZone(this);
    this.grid.rebuild(this.units, onField);
    countAttackers(this);
    updateFury(this);
    if (this.finaleActive) {
      const f = this.finale;
      this.brawling = f.brawl || (f.brawlBelow > 0 && this.aliveCount() <= f.brawlBelow);
    }
    for (const u of this.units) {
      if (u.swallowed) {
        // Avalée : elle suit son mangeur, jusqu'à être recrachée (ou libérée s'il tombe).
        const by = this.units[u.swallowed.by];
        if (this.time >= u.swallowed.until || by.state === 'dead') spit(this, u, true);
        else {
          u.x = by.x;
          u.y = by.y;
          continue;
        }
      }
      if (u.state === 'dead' || u.z > 0) continue; // en l'air : on ne décide rien
      // Hypnose : une unité ralentie ne vit qu'un tick sur `slowdown` (décisions, recharges, étourdissement).
      const slow = hypnoSlowdown(this, u);
      if (slow > 1 && this.tick % slow !== 0) continue;
      if (u.roll) {
        updateRoll(this, u);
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
      think(this, u);
    }
    for (const u of this.units) move(this, u);
    updateProjectiles(this);
    noteHighlights(this);
    updateIncidents(this);
    updateTwists(this);
    updateFinale(this);
    updateObstacles(this);
    updateRollers(this);
    this.runDeferred();
    if (this.tick % this.data.battle.tickRate === 0) sampleStrength(this);
    checkEnd(this);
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
    this.grid.rebuild(this.units, onField);
    for (const u of this.units) {
      if (u.swallowed) spit(this, u, false);
      if (u.state !== 'dead' && u.z <= 0) {
        // Combat fini : les survivants s'arrêtent net là où ils sont (plus d'errance ni de bousculade),
        // seul le recul du dernier coup finit de s'amortir. Le rendu les fait fêter sur place.
        u.vx = u.vy = 0;
        u.x += u.kx * this.dt;
        u.y += u.ky * this.dt;
        u.kx *= this.decayPerTick;
        u.ky *= this.decayPerTick;
        clampToField(this, u);
        continue;
      }
      move(this, u);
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

  /** Nombre d'unités en vie (sans allouer de tableau, pour la boucle). */
  aliveCount(team?: TeamId): number {
    let n = 0;
    for (const u of this.units) if (u.state !== 'dead' && (!team || u.team === team)) n++;
    return n;
  }

  strength(team: TeamId): number {
    let hp = 0;
    for (const u of this.units) if (u.team === team && u.state !== 'dead') hp += u.hp;
    return hp / this.initialHp[team];
  }

  // ---------------------------------------------------------------- services des règles

  /** Exécute une action plus tard (en secondes de combat), dans l'ordre des demandes. */
  defer(delay: number, run: () => void): void {
    this.deferred.push({ at: this.time + delay, run });
  }

  private runDeferred(): void {
    const list = this.deferred;
    let due = 0;
    for (const d of list) if (d.at <= this.time) due++;
    if (due === 0) return;
    // On retire d'abord les actions échues (elles peuvent en programmer d'autres), puis on les joue dans l'ordre.
    const ready: (() => void)[] = [];
    let w = 0;
    for (const d of list) {
      if (d.at <= this.time) ready.push(d.run);
      else list[w++] = d;
    }
    list.length = w;
    for (const run of ready) run();
  }

  /** Visite les unités vivantes dont la cellule recoupe le disque (filtrage fin à la charge de l'appelant). */
  queryUnits(x: number, y: number, radius: number, visit: (u: Unit) => void): void {
    this.grid.query(x, y, radius, (u) => {
      if (u.state !== 'dead') visit(u);
    });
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
}

export { other as opposingTeam };

/**
 * Pouvoir du jour : la capacité du héros attend tuning.powerAt (tryPower la déclenche alors, même loin de sa cible) et
 * les autres talents attendent tuning.otherTalentsFrom. Sans pouvoir (ou héros absent, talent pas porté) : rien ne change.
 */
function setupPower(b: Battle, power: BattleSetup['power']): Battle['power'] {
  if (!power) return null;
  const u = b.units.find((x) => x.hero?.id === power.hero);
  const ability = u ? u.abilities.findIndex((a) => a.id === power.talent && a.talent && a.special) : -1;
  if (!u || ability < 0) return null;
  for (const o of b.units)
    o.abilities.forEach((a, i) => {
      if (a.talent && !(o === u && i === ability)) o.specialCooldowns[i] = Math.max(o.specialCooldowns[i], b.tuning.otherTalentsFrom);
    });
  // La voie normale (cible à portée) ne le lance pas avant l'heure : c'est tryPower qui s'en charge.
  u.specialCooldowns[ability] = Number.POSITIVE_INFINITY;
  return { unit: u.index, ability };
}
