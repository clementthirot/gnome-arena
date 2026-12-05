// Décisions d'une unité à chaque tick : gags, contournement, moral et fuite, choix de cible, charge, placement.
import { tryPower, tryTriggered, trySpecial } from './abilities';
import type { Battle } from './battle';
import { tryAttack, updateCharge } from './combat';
import { hypot } from './detmath';
import { runEffects } from './effects';
import type { Unit } from './types';

/** Un tick de décision : moral, cible, déplacement, attaque. */
export function think(b: Battle, u: Unit): void {
  tickTimers(b, u);
  tryTriggered(b, u);
  tryPower(b, u);
  if (updateGag(b, u)) return;
  if (followWaypoint(b, u)) return;
  if (updateMorale(b, u)) return;
  const target = pickTarget(b, u);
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

  if (isBlocked(b, u, gap) && chooseTarget(b, u, target.index)) return;
  if (tryCharge(b, u, gap, nx, ny)) return;
  steer(b, u, gap, nx, ny);
  if (trySpecial(b, u, target, gap)) return;
  tryAttack(b, u, target, gap, nx, ny, dist);
}

/** Danse ou course après son arme : l'unité ne combat pas pendant le gag. Renvoie vrai si un gag est en cours. */
export function updateGag(b: Battle, u: Unit): boolean {
  if (u.gag === 'none') return false;
  u.gagTimer -= b.dt;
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
    b.events.push({ type: 'gag', unit: u.index, kind: 'weaponFound', x: u.gagX, y: u.gagY });
    return false;
  }
  u.vx = (dx / d) * u.speed * 1.2;
  u.vy = (dy / d) * u.speed * 1.2;
  if (Math.abs(dx) > 1) u.facing = dx > 0 ? 1 : -1;
  return true;
}

/** Contournement par un flanc : on rejoint le point de passage avant de chercher une cible. */
export function followWaypoint(b: Battle, u: Unit): boolean {
  const w = u.waypoint;
  if (!w) return false;
  const dx = w.x - u.x;
  const dy = w.y - u.y;
  const d = hypot(dx, dy);
  if (d < 10 || b.time > 15) {
    u.waypoint = null;
    return false;
  }
  u.vx = (dx / d) * u.speed;
  u.vy = (dy / d) * u.speed;
  u.state = 'approach';
  if (Math.abs(dx) > 1) u.facing = dx > 0 ? 1 : -1;
  return true;
}

export function tickTimers(b: Battle, u: Unit): void {
  const dt = b.dt;
  for (let i = 0; i < u.attackCooldowns.length; i++) u.attackCooldowns[i] -= dt;
  for (let i = 0; i < u.specialCooldowns.length; i++) u.specialCooldowns[i] -= dt;
  for (let i = 0; i < u.passives.length; i++) {
    u.passiveTimers[i] -= dt;
    if (u.passiveTimers[i] > 0) continue;
    u.passiveTimers[i] += u.passives[i].every;
    runEffects(b, u.passives[i].effects, { source: u, team: u.team, x: u.x, y: u.y, fromX: u.x, fromY: u.y });
  }
  u.chargeCooldown -= dt;
  u.retargetIn -= dt;
  u.rushTimer -= dt;
  u.morale = Math.min(1, u.morale + b.data.battle.rules.moraleRegen * dt);
}

/** Panique, fuite et ruées téméraires. Renvoie vrai si l'unité fuit ce tick. */
export function updateMorale(b: Battle, u: Unit): boolean {
  const dt = b.dt;
  const rules = b.data.battle.rules;
  const p = u.personality;
  // Bagarre générale (invasion du public) : plus personne ne fuit ni ne tire de loin, tout le monde fonce.
  if (b.brawling) {
    if (u.state === 'flee') u.state = 'choose';
    u.rushTimer = Math.max(u.rushTimer, 0.5);
    return false;
  }
  // Fuite : on court loin de l'ennemi le plus proche jusqu'à reprendre ses esprits.
  if (u.state === 'flee') {
    u.stateTimer -= dt;
    if (u.stateTimer > 0) {
      steerFlee(b, u);
      return true;
    }
    u.state = 'choose';
    u.morale = Math.max(u.morale, p.panicThreshold + b.tuning.panicRecovery);
  }
  if (u.morale < p.panicThreshold && b.rng.chance(p.panicChance * dt)) {
    u.state = 'flee';
    u.charging = false;
    u.stateTimer = b.rng.range(...rules.panicDuration);
    releaseTarget(b, u);
    b.events.push({ type: 'panic', unit: u.index });
    steerFlee(b, u);
    return true;
  }
  // Tendance, pas règle : même un peureux peut se jeter dans la mêlée.
  if (u.rushTimer <= 0 && b.rng.chance(p.recklessChance * dt)) {
    u.rushTimer = b.rng.range(...b.tuning.rushDuration);
    if (u.role.keepDistance > 0 || p.distanceFactor > 1) b.events.push({ type: 'rush', unit: u.index });
  }
  return false;
}

/** Garde la cible, ou en change : morte, surchargée, ou simple caprice selon la personnalité. */
export function pickTarget(b: Battle, u: Unit): Unit | undefined {
  const rules = b.data.battle.rules;
  const target = u.target >= 0 ? b.units[u.target] : undefined;
  if (!target || target.state === 'dead' || target.swallowed) return chooseTarget(b, u);
  const crowded = occupiesSlot(u) && b.attackers[target.index] > rules.maxAttackersPerTarget;
  if (crowded && !u.charging && b.rng.chance(b.tuning.crowdedRetargetChance * b.dt)) {
    // Cible surchargée : on va chercher quelqu'un d'autre plutôt que de faire la queue.
    return chooseTarget(b, u);
  }
  if (u.retargetIn <= 0) {
    u.retargetIn = b.rng.range(...rules.retargetInterval);
    if (!u.charging && b.rng.chance(u.personality.fickleness)) return chooseTarget(b, u);
  }
  // Deux fois par seconde (décalé d'une unité à l'autre) : cible partie loin alors qu'un ennemi est à portée de main,
  // on se bat avec celui d'à côté au lieu de lui courir après.
  if (!u.charging && (b.tick + u.index) % 15 === 0 && gapTo(u, target) > nearRadius(b, u) * b.tuning.targeting.dropFactor && hasNearEnemy(b, u)) return chooseTarget(b, u);
  return target;
}

/** Distance de bord à bord. */
function gapTo(u: Unit, e: Unit): number {
  return hypot(e.x - u.x, e.y - u.y) - u.radius - e.radius;
}

/** Rayon de proximité de l'unité (tuning.targeting.nearRadius). */
function nearRadius(b: Battle, _u: Unit): number {
  return b.tuning.targeting.nearRadius;
}

/** Un ennemi à portée de main ? Les tireurs, eux, gardent leur choix habituel (ils ne courent pas au contact). */
function hasNearEnemy(b: Battle, u: Unit): boolean {
  if (u.role.keepDistance > 0) return false;
  const r = nearRadius(b, u);
  let found = false;
  b.grid.query(u.x, u.y, r + u.radius + b.maxRadius, (e) => {
    if (!found && e.team !== u.team && e.state !== 'dead' && !e.swallowed && gapTo(u, e) <= r) found = true;
  });
  return found;
}

/** Bloqué derrière la foule sans progresser depuis un moment ? */
export function isBlocked(b: Battle, u: Unit, gap: number): boolean {
  if (u.state === 'approach' && !u.charging && gap >= u.lastGap - 0.02) u.blockedTime += b.dt;
  else u.blockedTime = 0;
  u.lastGap = gap;
  if (u.blockedTime <= b.tuning.blockedRetargetAfter) return false;
  u.blockedTime = 0;
  u.lastGap = Infinity;
  return true;
}

/** Charge en cours ou nouvelle charge. Renvoie vrai si l'unité charge ce tick. */
export function tryCharge(b: Battle, u: Unit, gap: number, nx: number, ny: number): boolean {
  if (u.charging) {
    updateCharge(b, u);
    return true;
  }
  const charge = u.role.charge;
  if (!charge || u.chargeCooldown > 0 || gap < charge.minDistance || gap > charge.maxDistance) return false;
  if (!b.rng.chance(b.tuning.charge.chancePerSecond * b.dt)) return false;
  u.charging = true;
  u.stateTimer = charge.duration;
  u.chargeDir = { x: nx, y: ny };
  u.state = 'approach';
  b.events.push({ type: 'charge', unit: u.index });
  updateCharge(b, u);
  return true;
}

/** Déplacement voulu : garder ses distances (tireurs), sinon aller au contact. */
export function steer(b: Battle, u: Unit, gap: number, nx: number, ny: number): void {
  const t = b.tuning.ranged;
  const keep = u.rushTimer > 0 ? 0 : u.role.keepDistance * u.personality.distanceFactor;
  const ranged = u.role.attacks.find((a) => a.kind === 'ranged');
  const melee = u.role.attacks.find((a) => a.kind === 'melee');
  let speed = 0;
  let dirX = nx;
  let dirY = ny;
  if (keep > 0 && gap < keep * t.retreatBelow) {
    // Recul, en glissant vers le centre quand un mur barre la route.
    const f = b.field;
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
  } else if (gap > (melee?.maxRange ?? 2) * b.tuning.meleeApproach) {
    // Adversaire tout proche : on s'avance en marchant, on ne court que pour le rejoindre de loin (ruée exceptée).
    speed = u.speed * (gap < b.tuning.targeting.nearRadius && u.rushTimer <= 0 ? b.tuning.targeting.closeSpeed : 1);
  }
  u.vx = dirX * speed;
  u.vy = dirY * speed;
}

export function chooseTarget(b: Battle, u: Unit, avoid = -1): Unit | undefined {
  const rules = b.data.battle.rules;
  releaseTarget(b, u);
  let best: Unit | undefined;
  let bestScore = Infinity;
  // Ennemis à portée de main d'abord ; s'il n'y en a aucun, tout le terrain.
  const near = nearRadius(b, u);
  const local = hasNearEnemy(b, u);
  for (const e of b.units) {
    if (e.team === u.team || e.state === 'dead' || e.swallowed) continue;
    if (local && gapTo(u, e) > near && e.index !== avoid) continue;
    let score = hypot(e.x - u.x, e.y - u.y) * (1 + b.rng.next() * rules.targetRandomness);
    const t = b.tuning.targeting;
    if (b.attackers[e.index] >= rules.maxAttackersPerTarget && occupiesSlot(u)) score *= t.saturatedPenalty;
    if (e.state === 'flee') score *= t.fleeingFactor; // les fuyards attirent les poursuivants
    if (e.index === avoid) score *= t.avoidPenalty;
    if (score < bestScore) {
      bestScore = score;
      best = e;
    }
  }
  u.retargetIn = b.rng.range(...rules.retargetInterval);
  if (best) {
    u.target = best.index;
    b.attackers[best.index]++;
    u.state = 'approach';
  }
  return best;
}

export function releaseTarget(b: Battle, u: Unit): void {
  if (u.target >= 0) b.attackers[u.target] = Math.max(0, b.attackers[u.target] - 1);
  u.target = -1;
}

/** Seuls les assaillants au corps à corps occupent une place autour de la cible ; les tireurs à distance non. */
export function occupiesSlot(u: Unit): boolean {
  return u.state !== 'dead' && u.state !== 'flee' && u.target >= 0 && (u.role.keepDistance === 0 || u.rushTimer > 0);
}

export function countAttackers(b: Battle): void {
  b.attackers.fill(0);
  for (const u of b.units) {
    if (occupiesSlot(u)) b.attackers[u.target]++;
  }
}

const fleeScratch: Unit[] = [];

export function steerFlee(b: Battle, u: Unit): void {
  let fx = 0;
  let fy = 0;
  const around = b.grid.gather(u.x, u.y, b.tuning.fleeRadius, fleeScratch);
  for (let i = 0; i < around.length; i++) {
    const e = around[i];
    if (e.team === u.team) continue;
    const dx = u.x - e.x;
    const dy = u.y - e.y;
    const d2 = dx * dx + dy * dy + 1;
    fx += dx / d2;
    fy += dy / d2;
  }
  const len = hypot(fx, fy);
  if (len < 1e-6) {
    // Personne autour : on court vers son côté du terrain.
    const homeY = u.team === 'gnomes' ? b.zone.y + b.zone.height : b.zone.y;
    fx = 0;
    fy = Math.sign(homeY - u.y) || 1;
  } else {
    fx /= len;
    fy /= len;
  }
  u.vx = fx * u.speed * b.tuning.fleeSpeed;
  u.vy = fy * u.speed * b.tuning.fleeSpeed;
  if (Math.abs(u.vx) > 1) u.facing = u.vx > 0 ? 1 : -1;
}

export function nearest(b: Battle, u: Unit, accept: (o: Unit) => boolean): Unit | undefined {
  let best: Unit | undefined;
  let bestD = Infinity;
  for (const o of b.units) {
    if (o.state === 'dead' || o.swallowed || !accept(o)) continue;
    const d = hypot(o.x - u.x, o.y - u.y);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}
