// Projectiles : flèches et cailloux des tireurs (dégâts tirés au départ), projectiles d'effet (boule de feu,
// cadeau qui tombe du ciel) qui déclenchent leurs effets à l'impact.
import type { EffectDef } from '../data/schema';
import type { Battle } from './battle';
import { applyDamage, basicHit } from './combat';
import { cos, hypot, sin } from './detmath';
import { runEffects, type EffectContext } from './effects';
import { hypnoSlowdown } from './effects/hypnosis';
import type { Projectile, Unit } from './types';

export function updateProjectiles(b: Battle): void {
  for (const p of b.projectiles) {
    if (p.done) continue;
    // Hypnose : les tirs ralentissent aussi, sauf ceux de Triple T et de ses copies.
    const owner = b.units[p.owner];
    p.age += owner && b.hypno ? b.dt / hypnoSlowdown(b, owner) : b.hypno ? b.dt / b.hypno.slowdown : b.dt;
    const k = Math.min(1, p.age / p.flightTime);
    p.x = p.fromX + (p.toX - p.fromX) * k;
    p.y = p.fromY + (p.toY - p.fromY) * k;
    if (k < 1) continue;
    p.done = true;
    if (p.effects) {
      landEffectProjectile(b, p);
      continue;
    }
    const hit = impactTarget(b, p);
    if (hit) {
      const dx = p.toX - p.fromX;
      const dy = p.toY - p.fromY;
      const l = hypot(dx, dy) || 1;
      const owner = b.units[p.owner];
      // Flèches et cailloux : décuplés moins fort que les coups au contact pendant l'événement final.
      b.rangedHit = true;
      if (owner && p.attack) basicHit(b, owner, hit, p.damage, dx / l, dy / l, p.attack.knockback, false);
      else applyDamage(b, hit, p.damage, owner, dx / l, dy / l, p.attack?.knockback ?? 0);
      b.rangedHit = false;
    } else {
      b.events.push({ type: 'miss', x: p.x, y: p.y, source: p.owner });
    }
  }
  // Purge en place pour garder un tableau court.
  let w = 0;
  for (const p of b.projectiles) if (!p.done) b.projectiles[w++] = p;
  b.projectiles.length = w;
}

export function spawnEffectProjectile(b: Battle, effect: Extract<EffectDef, { type: 'projectile' }>, ctx: EffectContext): void {
  const angle = b.rng.range(0, Math.PI * 2);
  const offset = b.rng.next() * effect.spread;
  const toX = ctx.x + cos(angle) * offset;
  const toY = ctx.y + sin(angle) * offset;
  // Tombé du ciel : part d'un peu à côté du point visé, la cloche fait le reste (chute en diagonale).
  const fromX = effect.fromSky ? toX + (b.rng.chance(0.5) ? -1 : 1) * 50 : ctx.fromX;
  const fromY = effect.fromSky ? toY : ctx.fromY;
  const dist = hypot(toX - fromX, toY - fromY);
  b.projectiles.push({
    id: b.nextProjectileId++,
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

export function landEffectProjectile(b: Battle, p: Projectile): void {
  const source = p.owner >= 0 ? b.units[p.owner] : null;
  const target = impactTarget(b, p);
  runEffects(b, p.effects!, { source, team: p.team, x: p.x, y: p.y, target, fromX: p.fromX, fromY: p.fromY });
}

/** Unité touchée au point d'impact : la plus proche, à la tolérance près, hors du camp épargné. */
function impactTarget(b: Battle, p: Projectile): Unit | undefined {
  let hit: Unit | undefined;
  let best = Infinity;
  b.grid.query(p.x, p.y, b.maxRadius + b.tuning.hitTolerance, (e) => {
    if (e.state === 'dead' || (p.team !== null && e.team === p.team)) return;
    const d = hypot(e.x - p.x, e.y - p.y);
    if (d <= e.radius + b.tuning.hitTolerance && d < best) {
      best = d;
      hit = e;
    }
  });
  return hit;
}
