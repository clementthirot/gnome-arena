// Déplacement : séparation des corps, errance, murs, zone, recul amorti ; vol balistique et atterrissage.
import type { Battle } from './battle';
import { applyDamage } from './combat';
import { cos, hypot, sin } from './detmath';
import { buffOf } from './effects/buff';
import { hypnoSlowdown } from './effects/hypnosis';
import { endRoll } from './effects/roll';
import { stunUnit } from './status';
import type { Unit } from './types';

/** projette une unité en l'air (vitesse verticale minimale). */
export function launchUnit(b: Battle, u: Unit, lift: number): void {
  if (lift <= 0) return;
  u.vz = Math.max(u.vz, lift);
  u.charging = false;
  u.castUntil = 0;
  if (u.roll) endRoll(b, u, false);
  if (u.z <= 0) {
    u.z = 0.001;
    b.events.push({ type: 'launch', unit: u.index });
  }
}

/** Vol balistique : peu de frottement, gravité, atterrissage avec étourdissement. */
export function moveAirborne(b: Battle, u: Unit): void {
  // Hypnose : vol au ralenti (même trajectoire, `slowdown` fois plus longue).
  const slowdown = hypnoSlowdown(b, u);
  const dt = b.dt / slowdown;
  const airDecay = slowdown > 1 ? b.hypno!.airDecay : b.airDecayPerTick;
  const air = b.tuning.airborne;
  u.x += u.kx * dt;
  u.y += u.ky * dt;
  u.kx *= airDecay;
  u.ky *= airDecay;
  u.vz -= air.gravity * dt;
  u.z += u.vz * dt;
  clampToField(b, u);
  if (u.z > 0) return;
  const impact = -u.vz;
  u.z = 0;
  u.vz = 0;
  u.vx = u.vy = 0;
  if (u.state !== 'dead') {
    b.landing = true;
    applyDamage(b, u, (air.landingDamage * u.maxHp * impact) / 100, null, 0, 0, 0, true);
    b.landing = false;
  }
  bowl(b, u, impact);
  const bounce = b.tuning.bounce;
  if (impact > bounce.minImpact) {
    // Rebond : on repart vers le haut, un peu moins vite à chaque fois.
    u.vz = impact * bounce.restitution;
    u.z = 0.001;
    b.events.push({ type: 'bounce', unit: u.index, x: u.x, y: u.y, impact });
    return;
  }
  if (u.state !== 'dead') u.stunTimer = air.stun;
  b.events.push({ type: 'land', unit: u.index, x: u.x, y: u.y, impact, dead: u.state === 'dead' });
}

/** Effet bowling : en retombant, l'unité (vivante ou non) repousse et étourdit ceux sur qui elle tombe, sans dégâts. */
export function bowl(b: Battle, u: Unit, impact: number): void {
  const bw = b.data.battle.gags.bowling;
  if (impact < bw.minImpact) return;
  b.grid.query(u.x, u.y, u.radius + b.maxRadius + bw.reach, (o) => {
    if (o === u || o.state === 'dead' || o.z > 0) return;
    const d = hypot(o.x - u.x, o.y - u.y);
    if (d > u.radius + o.radius + bw.reach) return;
    const nx = d > 0.01 ? (o.x - u.x) / d : 1;
    const ny = d > 0.01 ? (o.y - u.y) / d : 0;
    o.kx += (nx * bw.push) / o.mass;
    o.ky += (ny * bw.push) / o.mass;
    if (bw.stun > 0) stunUnit(b, o, bw.stun);
    b.events.push({ type: 'gag', unit: o.index, kind: 'bowled', x: o.x, y: o.y });
  });
}

/** Tableau de travail de la séparation (move n'est jamais rappelé pendant sa propre boucle). */
const neighbours: Unit[] = [];

export function move(b: Battle, u: Unit): void {
  if (u.swallowed) return;
  const slowdown = hypnoSlowdown(b, u);
  const dt = b.dt / slowdown;
  const rules = b.data.battle.rules;
  const decay = slowdown > 1 ? b.hypno!.decay : b.decayPerTick;
  if (u.z > 0) {
    moveAirborne(b, u);
    return;
  }
  if (u.state === 'dead') {
    // Les corps glissent encore un peu sous l'effet du dernier coup.
    u.x += u.kx * dt;
    u.y += u.ky * dt;
    u.kx *= decay;
    u.ky *= decay;
    clampToField(b, u);
    return;
  }

  // Séparation : boucle chaude (chaque unité, chaque tick), donc sans fonction de rappel ni allocation.
  let sx = 0;
  let sy = 0;
  const sep = b.tuning.separation;
  const strength = rules.separationStrength;
  const around = b.grid.gather(u.x, u.y, u.radius * 2 + 12, neighbours);
  for (let i = 0; i < around.length; i++) {
    const o = around[i];
    if (o === u || o.state === 'dead' || o.z > 0) continue;
    const dx = u.x - o.x;
    const dy = u.y - o.y;
    const ally = o.team === u.team;
    const minD = u.radius + o.radius + (ally ? sep.allyGap : sep.enemyGap);
    const reach = minD + sep.reach;
    const contact = u.radius + o.radius;
    // Trop loin pour pousser ou se recouvrir (marge d'un pixel : la racine n'est calculée que si elle peut servir).
    const lim = (reach > contact ? reach : contact) + 1;
    const d2 = dx * dx + dy * dy;
    if (d2 >= lim * lim) continue;
    const d = Math.sqrt(d2) || 0.01;
    if (d < reach) {
      const push = ((reach - d) / reach) * strength * (ally ? 1 : sep.enemyFactor);
      sx += (dx / d) * push;
      sy += (dy / d) * push;
    }
    // Recouvrement franc : on sépare les corps, le plus lourd bouge moins.
    const overlap = contact - d;
    if (overlap > 0) {
      const share = o.mass / (u.mass + o.mass);
      u.x += (dx / d) * overlap * share * 0.5;
      u.y += (dy / d) * overlap * share * 0.5;
    }
  }

  b.wanderAngle[u.index] += b.rng.range(-1, 1) * b.tuning.wanderTurn * dt;
  const wa = b.wanderAngle[u.index];
  const slow = (u.slowUntil > b.time ? u.slowFactor : 1) * (u.roll ? 1 : buffOf(b, u, 'speed'));
  if (u.slowUntil <= b.time) u.slowFactor = 1;
  let vx = u.vx * slow + sx + cos(wa) * rules.wander;
  let vy = u.vy * slow + sy + sin(wa) * rules.wander;

  // Les murs repoussent doucement : personne ne reste coincé dans un coin.
  const f = b.field;
  const margin = b.tuning.walls.margin;
  const wallPush = u.speed * b.tuning.walls.push;
  vx += wallRepel(u.x - f.x, margin, wallPush) - wallRepel(f.x + f.width - u.x, margin, wallPush);
  vy += wallRepel(u.y - f.y, margin, wallPush) - wallRepel(f.y + f.height - u.y, margin, wallPush);

  // Hors de la zone : on revient vers le centre.
  const z = b.zone;
  if (u.x < z.x || u.x > z.x + z.width || u.y < z.y || u.y > z.y + z.height) {
    const cx = z.x + z.width / 2 - u.x;
    const cy = z.y + z.height / 2 - u.y;
    const cl = hypot(cx, cy) || 1;
    vx += (cx / cl) * u.speed * b.tuning.zonePull;
    vy += (cy / cl) * u.speed * b.tuning.zonePull;
    const zoneDamage = (b.finale.zoneDamage ?? b.data.battle.ending.zoneDamage) * u.maxHp * dt;
    if (zoneDamage > 0) applyDamage(b, u, zoneDamage, null, 0, 0, 0, true);
    if (u.hp <= 0) return;
  }

  u.x += (vx + u.kx) * dt;
  u.y += (vy + u.ky) * dt;
  u.kx *= decay;
  u.ky *= decay;
  pushOutOfObstacles(b, u);
  clampToField(b, u);
}

/**
 * Sapins et autres obstacles : une unité au sol qui y entre est replacée sur le bord, en glissant le long (elle le
 * contourne). Sans tirage aléatoire : une unité pile au centre sort par le haut.
 */
export function pushOutOfObstacles(b: Battle, u: Unit): void {
  for (let i = 0; i < b.obstacles.length; i++) {
    const o = b.obstacles[i];
    const min = o.radius + u.radius;
    const dx = u.x - o.x;
    const dy = u.y - o.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= min * min) continue;
    const d = Math.sqrt(d2);
    const nx = d > 0.01 ? dx / d : 0;
    const ny = d > 0.01 ? dy / d : -1;
    u.x = o.x + nx * min;
    u.y = o.y + ny * min;
    // Le recul qui pousse vers le tronc est absorbé.
    const into = u.kx * nx + u.ky * ny;
    if (into < 0) {
      u.kx -= into * nx;
      u.ky -= into * ny;
    }
  }
}

/** Poussée d'un mur à la distance d (nulle au-delà de la marge). */
function wallRepel(d: number, margin: number, push: number): number {
  return Math.max(0, (margin - d) / margin) * push;
}

export function clampToField(b: Battle, u: Unit): void {
  const f = b.field;
  u.x = Math.min(f.x + f.width - u.radius, Math.max(f.x + u.radius, u.x));
  u.y = Math.min(f.y + f.height - u.radius, Math.max(f.y + u.radius, u.y));
}
