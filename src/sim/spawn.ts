// Mise en place des armées, création d'une unité (stats, équipements, personnalité), renforts en cours de combat.
import type { EffectDef, EquipmentDef, HeroDef, TeamId, UnitDef } from '../data/schema';
import { TEAMS, opposingTeam as other, type Battle } from './battle';
import { cos, sin } from './detmath';
import type { EffectContext as Ctx } from './effects';
import { clampToField, launchUnit } from './movement';
import { gearAttacks, gearBonuses, gearStat, type GearStat } from './gear';
import type { Ability, Unit } from './types';

export function spawnArmies(b: Battle, heroes: readonly HeroDef[]): void {
  for (const team of TEAMS) {
    const roster: { def: UnitDef; hero?: HeroDef }[] = [];
    for (const [unitId, count] of Object.entries(b.data.battle.armies[team] ?? {})) {
      const def = unitDef(b, unitId);
      for (let i = 0; i < count; i++) roster.push({ def });
    }
    for (const hero of heroes) {
      const def = unitDef(b, hero.base);
      if (def.team === team) roster.push({ def, hero });
    }
    placeArmy(b, team, roster);
  }
}

/** Gnomes en bas, gobelins en haut ; mêlée devant, tireurs derrière, en rangs lâches. */
export function placeArmy(b: Battle, team: TeamId, roster: { def: UnitDef; hero?: HeroDef }[]): void {
  const f = b.field;
  const depthOf = (def: UnitDef) => {
    const role = roleDef(b, def.role);
    if (role.keepDistance > 0) return 2;
    return role.charge ? 1 : 0;
  };
  const rows: { def: UnitDef; hero?: HeroDef }[][] = [[], [], []];
  for (const entry of roster) rows[depthOf(entry.def)].push(entry);

  const front = team === 'gnomes' ? f.y + f.height * 0.64 : f.y + f.height * 0.36;
  const back = team === 'gnomes' ? 1 : -1;
  // Un rang ne dépasse pas la largeur du terrain : au-delà, on ouvre un rang de plus derrière.
  // Réserve : une part des troupes entre plus tard par l'arrière.
  const dep = b.data.battle.deployment;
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
        b.defer(dep.reserveAt, () => enterFromBack(b, team, entry.def));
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
      const j = b.rng.int(0, i);
      [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
    }
    for (let start = 0; start < ordered.length; start += perLine) {
      const line = ordered.slice(start, start + perLine);
      line.forEach((entry, i) => {
        const x = f.x + ((i + 0.5) / line.length) * f.width + b.rng.range(-4, 4);
        const y = front + back * (offset + (i % 2) * 5) + b.rng.range(-3, 3);
        createUnit(b, team, entry.def, x, y, entry.hero);
        // Contournement : quelques fantassins du premier rang passent par un flanc.
        if (dep.flankShare > 0 && offset === 0 && !entry.hero && b.rng.chance(dep.flankShare)) {
          const u = b.units[b.units.length - 1];
          u.waypoint = { x: x < f.x + f.width / 2 ? f.x + 14 : f.x + f.width - 14, y: f.y + f.height / 2 };
        }
      });
      offset += 13;
    }
    offset += 8;
  });
}

export function createUnit(b: Battle, team: TeamId, def: UnitDef, x: number, y: number, hero?: HeroDef): void {
  const s = hero?.stats;
  const equipment: EquipmentDef[] = hero
    ? [...hero.upgrades, ...(b.extraUpgrades[hero.id] ?? []), ...(b.talents[hero.id] ?? [])].map((id) => b.data.equipment.find((e) => e.id === id)!).filter(Boolean)
    : [];
  const gear = (key: GearStat) => gearStat(equipment, key);
  const bonuses = gearBonuses(equipment);
  const personalityId = hero ? hero.personality : b.rng.weighted(def.personalities);
  const personality = b.data.personalities.find((p) => p.id === personalityId)!;
  const role = roleDef(b, def.role);
  const attacks = [...gearAttacks(equipment), ...role.attacks];
  // Un héros peut remplacer le sort de son rôle par ses propres capacités.
  const spell = hero && !hero.roleSpell ? undefined : role.spell;
  const maxHp = def.hp * (s?.hp ?? 1) * gear('hp');
  // Les upgrades d'abord, puis le sort éventuel du rôle.
  const abilities: Ability[] = [
    ...equipment.map((e) => ({ id: e.id, short: e.short, special: e.special, signature: e.innate, talent: e.talent })),
    ...(spell ? [{ id: `${role.id}_sort`, short: spell.label, special: spell }] : []),
  ];
  const unit: Unit = {
    index: b.units.length,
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
    speed: def.speed * (s?.speed ?? 1) * personality.speedFactor * gear('speed') * b.biome.physics.speedFactor,
    equipment,
    abilities,
    attacks,
    ...bonuses,
    passiveTimers: bonuses.passives.map((p) => p.every),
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
    retargetIn: b.rng.range(...b.data.battle.rules.retargetInterval),
    attackCooldowns: attacks.map(() => b.rng.range(0, 1)),
    stateTimer: 0,
    charging: false,
    chargeCooldown: b.rng.range(0, 3),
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
    specialCooldowns: abilities.map(() => b.rng.range(...b.tuning.specialStartCooldown)),
    transformUntil: 0,
    transformSkin: '',
    disableAnim: '',
    slowUntil: 0,
    slowFactor: 1,
    specialUses: abilities.map(() => 0),
    castUntil: 0,
    roll: null,
    swallowed: null,
    buff: null,
    kills: 0,
    damageDealt: 0,
    deathTime: -1,
  };
  b.units.push(unit);
  b.maxRadius = Math.max(b.maxRadius, unit.radius);
  b.attackers.push(0);
  b.wanderAngle.push(b.rng.range(0, Math.PI * 2));
  b.initialHp[team] += maxHp;
}

export function unitDef(b: Battle, id: string): UnitDef {
  return b.data.units.find((u) => u.id === id)!;
}

export function roleDef(b: Battle, id: string) {
  return b.data.roles.find((r) => r.id === id)!;
}

/** Seconde vague : une troupe de réserve entre par son côté du terrain. */
export function enterFromBack(b: Battle, team: TeamId, def: UnitDef): void {
  if (b.result) return;
  const f = b.field;
  const fromBottom = team === 'gnomes';
  const x = f.x + 10 + b.rng.next() * (f.width - 20);
  const y = fromBottom ? f.y + f.height - def.radius - 1 : f.y + def.radius + 1;
  createUnit(b, team, def, x, y);
  const u = b.units[b.units.length - 1];
  b.events.push({ type: 'spawn', unit: u.index });
}

/** des supporters sautent le muret et rejoignent leur camp. */
export function spawnReinforcements(b: Battle, effect: Extract<EffectDef, { type: 'spawn' }>, ctx: Ctx): void {
  let teams: TeamId[];
  if (effect.team === 'both') teams = [...TEAMS];
  else if (effect.team === 'losing') {
    const sg = b.strength('gnomes');
    const sb = b.strength('goblins');
    if (sg === sb) return;
    teams = [sg < sb ? 'gnomes' : 'goblins'];
  } else if (effect.team === 'self') {
    // Sifflet à supporters : les fans du lanceur sautent des gradins, à sa hauteur.
    // Raté (le tir n'épargne plus personne) : ce sont les supporters d'en face qui répondent.
    if (!ctx.source) return;
    teams = [ctx.team === null ? other(ctx.source.team) : ctx.source.team];
    if (effect.visual) b.events.push({ type: 'effect', visual: effect.visual, x: ctx.source.x, y: ctx.source.y, radius: 0, source: ctx.source.index });
  } else teams = [effect.team];
  const centerX = effect.team === 'self' && ctx.source ? ctx.source.x : ctx.x;
  const f = b.field;
  if (effect.from === 'sky') {
    // Pluie d'invocations (talent de la Patate Raclette) : les unités tombent du ciel une à une, éparpillées autour
    // du point visé, rebondissent en bousculant ceux sur qui elles tombent, puis se battent comme les autres.
    for (const team of teams) {
      const unitId = effect.units[team];
      if (!unitId) continue;
      const def = unitDef(b, unitId);
      // Autour du lanceur (le plan reste sur lui pendant la pluie), sinon du point visé.
      const cx = ctx.source?.x ?? ctx.x;
      const cy = ctx.source?.y ?? ctx.y;
      for (let i = 0; i < effect.count; i++) {
        // Partout sur le terrain (marge d'un corps), ou autour du lanceur.
        const field = effect.area === 'field';
        const px = field ? f.x + 10 + b.rng.next() * (f.width - 20) : cx + b.rng.range(-effect.spread, effect.spread);
        const py = field ? f.y + 10 + b.rng.next() * (f.height - 20) : cy + b.rng.range(-effect.spread * 0.6, effect.spread * 0.6);
        const drop = () => {
          if (b.result) return;
          createUnit(b, team, def, px, py);
          const u = b.units[b.units.length - 1];
          clampToField(b, u);
          u.z = effect.height;
          u.vz = -30;
          b.events.push({ type: 'spawn', unit: u.index });
          b.events.push({ type: 'launch', unit: u.index });
        };
        if (i === 0 || effect.stagger <= 0) drop();
        else b.defer(i * effect.stagger, drop);
      }
    }
    return;
  }
  if (effect.from === 'source' && ctx.source) {
    // Invocation : les unités surgissent autour du lanceur avec un petit saut.
    const src = ctx.source;
    for (const team of teams) {
      if (!effect.units[team]) continue;
      const def = unitDef(b, effect.units[team]!);
      for (let i = 0; i < effect.count; i++) {
        const a = b.rng.range(0, Math.PI * 2);
        const r = src.radius + def.radius + b.rng.range(1, 4);
        createUnit(b, team, def, src.x + cos(a) * r, src.y + sin(a) * r);
        const u = b.units[b.units.length - 1];
        clampToField(b, u);
        u.kx = cos(a) * 30;
        u.ky = sin(a) * 30;
        b.events.push({ type: 'spawn', unit: u.index });
        launchUnit(b, u, effect.jump * b.rng.range(0.8, 1.2));
      }
    }
    return;
  }
  for (const team of teams) {
    if (!effect.units[team]) continue;
    const def = unitDef(b, effect.units[team]!);
    // Les gnomes descendent des gradins du bas, les gobelins de ceux du haut.
    const fromBottom = team === 'gnomes';
    for (let i = 0; i < effect.count; i++) {
      const x = Math.min(f.x + f.width - 8, Math.max(f.x + 8, centerX + b.rng.range(-30, 30)));
      const y = fromBottom ? f.y + f.height - def.radius - 1 : f.y + def.radius + 1;
      createUnit(b, team, def, x, y);
      const u = b.units[b.units.length - 1];
      u.ky = (fromBottom ? -1 : 1) * b.rng.range(40, 80);
      // L'apparition est annoncée avant l'envol : le rendu doit connaître l'unité.
      b.events.push({ type: 'spawn', unit: u.index });
      launchUnit(b, u, effect.jump * b.rng.range(0.8, 1.2));
    }
  }
}
