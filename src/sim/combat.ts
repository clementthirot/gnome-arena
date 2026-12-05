// Combat : attaques de base (mêlée armée, tirs), charges, chaîne des dégâts (finale, armure, vol de vie, épines),
// morts, et les gags déclenchés par les coups (arme perdue, danse de victoire, K.O. aérien).
import type { AttackDef } from '../data/schema';
import { releaseTarget } from './ai';
import { TEAMS, type Battle } from './battle';
import { cos, hypot, sin } from './detmath';
import { runEffects } from './effects';
import { buffOf } from './effects/buff';
import { launchUnit } from './movement';
import { stunUnit } from './status';
import type { Unit } from './types';

export function tryAttack(b: Battle, u: Unit, target: Unit, gap: number, nx: number, ny: number, dist: number): void {
  const attackIndex = u.attacks.findIndex((a) => gap >= a.minRange && gap <= a.maxRange);
  u.state = attackIndex >= 0 ? 'attack' : 'approach';
  if (attackIndex < 0 || u.attackCooldowns[attackIndex] > 0) return;
  const attack = u.attacks[attackIndex];
  u.attackCooldowns[attackIndex] = (attack.cooldown * b.rng.range(...b.tuning.cooldownJitter)) / buffOf(b, u, 'rate');
  performAttack(b, u, target, attack, nx, ny, dist);
}

/** Coup de poing (ou parfois coup de pied) : il part maintenant et touche après son temps d'armé. */
export function meleeStrike(b: Battle, u: Unit, target: Unit, attack: AttackDef, nx: number, ny: number): void {
  const m = b.tuning.melee;
  const kick = b.rng.next() < m.kick.chance;
  const windup = kick ? m.kick.windup : m.windup;
  const damage = rollDamage(b, u, u.damage * attack.damage * (kick ? m.kick.damage : 1));
  const knockback = attack.knockback * (kick ? m.kick.knockback : 1);
  b.events.push({ type: 'attack', unit: u.index, target: target.index, kind: 'melee', move: kick ? 'kick' : 'punch', windup });
  if (windup <= 0) {
    strikeLands(b, u, target, damage, nx, ny, knockback);
    return;
  }
  b.defer(windup, () => {
    // Interrompu (mort, projeté, sonné) ou cible partie entre-temps : le coup tombe dans le vide.
    if (u.state === 'dead' || u.z > 0 || u.stunTimer > 0 || u.transformUntil > b.time || target.state === 'dead' || target.z > 0 || target.swallowed) return;
    const dx = target.x - u.x;
    const dy = target.y - u.y;
    const d = hypot(dx, dy) || 1;
    if (d - u.radius - target.radius > attack.maxRange + m.reach) return;
    strikeLands(b, u, target, damage, dx / d, dy / d, knockback);
  });
}

/** Le coup touche : coup simple, ou coup en cône si le bonus en cours en donne un (géant de Chad). */
function strikeLands(b: Battle, u: Unit, target: Unit, damage: number, dirX: number, dirY: number, knockback: number): void {
  const cleave = u.buff && u.buff.until > b.time ? u.buff.cleave : undefined;
  if (!cleave) {
    basicHit(b, u, target, damage, dirX, dirY, knockback, true);
    return;
  }
  // Cône devant lui, dans l'axe de la cible : tous les ennemis au sol dedans sont frappés et projetés au loin,
  // chacun dans sa direction depuis le géant (ils s'éparpillent en éventail vers le fond de l'arène).
  const reach = u.radius + cleave.range;
  const cosHalf = cos(((cleave.angle / 2) * Math.PI) / 180);
  const victims: Unit[] = [];
  b.grid.query(u.x, u.y, reach + b.maxRadius, (e) => {
    if (e.team === u.team || e.state === 'dead' || e.swallowed || e.z > 0) return;
    const ex = e.x - u.x;
    const ey = e.y - u.y;
    const d = hypot(ex, ey);
    if (d - e.radius > reach) return;
    if (e !== target && d > 0.01 && (ex * dirX + ey * dirY) / d < cosHalf) return;
    victims.push(e);
  });
  if (!victims.includes(target) && target.state !== 'dead') victims.push(target);
  b.events.push({ type: 'cleave', unit: u.index, x: u.x, y: u.y, dirX, dirY, range: reach, angle: cleave.angle, hits: victims.length });
  for (const v of victims) {
    const ex = v.x - u.x;
    const ey = v.y - u.y;
    const d = hypot(ex, ey) || 1;
    const px = d > 0.01 ? ex / d : dirX;
    const py = d > 0.01 ? ey / d : dirY;
    if (v === target) basicHit(b, u, v, damage * cleave.power, px, py, knockback, true);
    else applyDamage(b, v, damage * cleave.power, u, px, py, knockback);
    if (v.hero && !cleave.heroes) continue;
    v.kx += (px * cleave.force) / v.mass;
    v.ky += (py * cleave.force) / v.mass;
    launchUnit(b, v, cleave.lift / Math.sqrt(v.mass));
  }
}

export function performAttack(b: Battle, u: Unit, target: Unit, attack: AttackDef, nx: number, ny: number, dist: number): void {
  if (attack.kind === 'melee') {
    meleeStrike(b, u, target, attack, nx, ny);
    return;
  }
  b.events.push({ type: 'attack', unit: u.index, target: target.index, kind: attack.kind });
  const damage = rollDamage(b, u, u.damage * attack.damage);
  // Tir : on vise la position actuelle, avec dispersion. La cible peut avoir bougé entre-temps.
  const speed = attack.projectileSpeed ?? 150;
  const angle = b.rng.range(0, Math.PI * 2);
  const offset = b.rng.next() * attack.spread;
  const toX = target.x + cos(angle) * offset;
  const toY = target.y + sin(angle) * offset;
  b.projectiles.push({
    id: b.nextProjectileId++,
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

export function updateCharge(b: Battle, u: Unit): void {
  const charge = u.role.charge!;
  const tc = b.tuning.charge;
  u.stateTimer -= b.dt;
  u.vx = u.chargeDir.x * u.speed * charge.speedMultiplier;
  u.vy = u.chargeDir.y * u.speed * charge.speedMultiplier;
  let hit: Unit | undefined;
  b.grid.query(u.x, u.y, u.radius + 14, (e) => {
    if (hit || e.team === u.team || e.state === 'dead') return;
    if (hypot(e.x - u.x, e.y - u.y) <= u.radius + e.radius + 1.5) hit = e;
  });
  const clash = b.data.battle.gags.headClash;
  if (hit && hit.charging && b.gagCount.headClash < clash.cap && b.rng.chance(clash.chance)) {
    // Choc de têtes : les deux chargeurs rebondissent l'un sur l'autre et restent assommés.
    b.gagCount.headClash++;
    const other = hit;
    for (const [a, o] of [[u, other], [other, u]] as const) {
      const ax = a.x - o.x;
      const ay = a.y - o.y;
      const al = hypot(ax, ay) || 1;
      a.kx += (ax / al) * 120;
      a.ky += (ay / al) * 120;
      a.charging = false;
      a.chargeCooldown = a.role.charge ? a.role.charge.cooldown : 3;
      stunUnit(b, a, clash.stun);
    }
    b.events.push({ type: 'gag', unit: u.index, kind: 'headClash', x: (u.x + other.x) / 2, y: (u.y + other.y) / 2 });
    return;
  }
  if (hit) {
    const ix = (u.x + hit.x) / 2;
    const iy = (u.y + hit.y) / 2;
    b.events.push({ type: 'impact', unit: u.index, x: ix, y: iy });
    const victims: Unit[] = [];
    b.grid.query(ix, iy, charge.splashRadius + b.maxRadius, (e) => {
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
      const dmg = rollDamage(b, u, u.damage * charge.damage) * (main ? 1 : tc.splashDamage);
      applyDamage(b, v, dmg, u, kx, ky, charge.knockback * (main ? 1 : tc.splashKnockback));
      if (main && charge.lift > 0) launchUnit(b, v, charge.lift / Math.sqrt(v.mass));
    }
    u.kx -= u.chargeDir.x * tc.recoil;
    u.ky -= u.chargeDir.y * tc.recoil;
    u.charging = false;
    u.chargeCooldown = charge.cooldown * b.rng.range(...tc.cooldownJitter);
    u.attackCooldowns = u.attackCooldowns.map((c) => Math.max(c, tc.attackLock));
  } else if (u.stateTimer <= 0) {
    u.charging = false;
    u.chargeCooldown = charge.cooldown * tc.missCooldown;
  }
}

/** Coup de base qui touche : dégâts, puis effets des upgrades (onHit) et épines de la cible (mêlée). */
export function basicHit(b: Battle, u: Unit, target: Unit, damage: number, dirX: number, dirY: number, knockback: number, melee: boolean): void {
  applyDamage(b, target, damage, u, dirX, dirY, knockback);
  for (const h of u.onHit) {
    if (target.state === 'dead' && h.effects.every((e) => !('at' in e) || e.at !== 'self')) continue;
    if (h.chance < 1 && !b.rng.chance(h.chance)) continue;
    runEffects(b, h.effects, { source: u, team: u.team, x: target.x, y: target.y, target, fromX: u.x, fromY: u.y });
  }
  if (melee && target.thorns > 0 && u.state !== 'dead') applyDamage(b, u, damage * target.thorns, target, -dirX, -dirY, 0, true);
}

export function rollDamage(b: Battle, u: Unit, base: number): number {
  const fury = 1 + b.fury[u.team] * (u.hero ? b.data.battle.rules.underdog.heroFactor : 1);
  return base * fury * buffOf(b, u, 'damage') * b.data.battle.rules.damageScale * b.rng.range(...b.tuning.damageSpread);
}

/** Rage du camp mené : plus l'écart de force est grand, plus il frappe fort. Empêche l'effet boule de neige. */
export function updateFury(b: Battle): void {
  const { threshold, maxBonus, fullAt } = b.data.battle.rules.underdog;
  const sg = b.strength('gnomes');
  const sb = b.strength('goblins');
  for (const team of TEAMS) {
    const deficit = team === 'gnomes' ? sb - sg : sg - sb;
    b.fury[team] = maxBonus * Math.min(1, Math.max(0, (deficit - threshold) / (fullAt - threshold)));
  }
  // Retournement « rage » : le camp mené frappe plus fort quelques secondes, au moins de ce bonus.
  if (b.rage && b.time < b.rage.until) b.fury[b.rage.team] = Math.max(b.fury[b.rage.team], b.rage.bonus);
  else if (b.rage) b.rage = null;
}

/** silent : dégâts continus (zone) sans événement 'hit', pour ne pas noyer le rendu sous les flashs. */
export function applyDamage(b: Battle, t: Unit, damage: number, source: Unit | null, dirX: number, dirY: number, knockback: number, silent = false): void {
  if (t.state === 'dead') return;
  const rules = b.data.battle.rules;
  // Événement final : les coups des combattants sont décuplés pour trancher vite (pas les dégâts du décor).
  if (source && !silent) damage *= b.finaleDamageMult(b.rangedHit);
  damage *= buffOf(b, t, 'armor');
  t.hp -= damage;
  t.kx += (dirX * knockback) / t.mass;
  t.ky += (dirY * knockback) / t.mass;
  t.morale -= (rules.moraleLossOnHit * damage) / t.maxHp;
  // Les tirs alliés et sur soi ne comptent pas comme des exploits.
  if (source && source.team !== t.team) {
    source.damageDealt += damage;
    if (source.lifesteal > 0 && source.state !== 'dead') source.hp = Math.min(source.maxHp, source.hp + damage * source.lifesteal);
  }
  if (!silent) b.events.push({ type: 'hit', unit: t.index, source: source?.index ?? -1, damage, knockback });
  if (t.hp <= 0) {
    kill(b, t, source);
    return;
  }
  if (t.gag === 'dance' && !silent) {
    t.gag = 'none';
    b.events.push({ type: 'gag', unit: t.index, kind: 'danceInterrupted', x: t.x, y: t.y });
  }
  maybeLoseWeapon(b, t, dirX, dirY, knockback);
  // Gros recul : l'unité décolle et rebondira en retombant.
  const bounce = b.tuning.bounce;
  const push = knockback / t.mass;
  if (push > bounce.threshold) launchUnit(b, t, (push - bounce.threshold) * bounce.lift);
}

/** Arme perdue : sur un gros coup, rarement, l'arme s'envole et l'unité court la ramasser. */
export function maybeLoseWeapon(b: Battle, t: Unit, dirX: number, dirY: number, knockback: number): void {
  const lw = b.data.battle.gags.lostWeapon;
  if (t.hero || t.gag !== 'none' || knockback / t.mass < b.tuning.bounce.threshold * 0.6) return;
  if (b.gagCount.lostWeapon >= lw.cap || !b.rng.chance(lw.chance)) return;
  b.gagCount.lostWeapon++;
  const f = b.field;
  t.gag = 'fetch';
  t.gagTimer = lw.timeout;
  t.gagX = Math.min(f.x + f.width - 4, Math.max(f.x + 4, t.x + dirX * lw.distance + b.rng.range(-4, 4)));
  t.gagY = Math.min(f.y + f.height - 4, Math.max(f.y + 4, t.y + dirY * lw.distance + b.rng.range(-4, 4)));
  b.events.push({ type: 'gag', unit: t.index, kind: 'weaponLost', x: t.gagX, y: t.gagY });
}

/** Danse de victoire prématurée : rare, et seulement à l'écart de la mêlée. */
export function maybeDance(b: Battle, killer: Unit): void {
  const vd = b.data.battle.gags.victoryDance;
  if (killer.state === 'dead' || killer.gag !== 'none' || killer.z > 0 || b.gagCount.victoryDance >= vd.cap) return;
  let alone = true;
  b.grid.query(killer.x, killer.y, vd.isolation, (o) => {
    if (o.team !== killer.team && o.state !== 'dead' && hypot(o.x - killer.x, o.y - killer.y) <= vd.isolation) alone = false;
  });
  if (!alone || !b.rng.chance(vd.chance)) return;
  b.gagCount.victoryDance++;
  killer.gag = 'dance';
  killer.gagTimer = vd.duration;
  b.events.push({ type: 'gag', unit: killer.index, kind: 'dance', x: killer.x, y: killer.y });
}

/** K.O. aérien : de temps en temps (toujours pour un héros), le vaincu s'envole avant de retomber. */
export function maybeKoLaunch(b: Battle, t: Unit): void {
  if (b.landing || t.z > 0) return;
  const ko = b.tuning.koLaunch;
  const push = hypot(t.kx, t.ky);
  const chance = t.hero ? ko.heroChance : Math.min(ko.maxChance, ko.chance + (ko.perKnockback * push) / 100);
  if (!b.rng.chance(chance)) return;
  t.kx *= ko.push;
  t.ky *= ko.push;
  launchUnit(b, t, b.rng.range(...ko.lift));
}

export function kill(b: Battle, t: Unit, killer: Unit | null): void {
  const rules = b.data.battle.rules;
  t.hp = 0;
  t.state = 'dead';
  t.charging = false;
  t.deathTime = b.time;
  releaseTarget(b, t);
  if (killer && killer.team !== t.team) killer.kills++;
  b.events.push({ type: 'death', unit: t.index, killer: killer?.index ?? -1 });
  maybeKoLaunch(b, t);
  if (killer && killer.team !== t.team) maybeDance(b, killer);
  b.grid.query(t.x, t.y, rules.allyDeathRadius, (o) => {
    if (o.state === 'dead' || hypot(o.x - t.x, o.y - t.y) > rules.allyDeathRadius) return;
    // La mort d'un héros pèse plus lourd sur le moral.
    const weight = t.hero ? b.tuning.heroDeathWeight : 1;
    if (o.team === t.team) o.morale -= rules.moraleLossOnAllyDeath * weight;
    else o.morale = Math.min(1, o.morale + b.tuning.moraleGainOnEnemyDeath * weight);
  });
}
