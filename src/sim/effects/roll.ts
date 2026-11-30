// Roulade (Gros Glaçon) : le lanceur devient une boule de billard qui rebondit sur les murs et renverse
// chaque ennemi touché. Tant que `u.roll` est défini, Battle.step appelle updateRoll au lieu de la décision.
import type { Battle } from '../battle';
import { applyDamage, rollDamage } from '../combat';
import { hypot } from '../detmath';
import { launchUnit } from '../movement';
import { stunUnit } from '../status';
import type { Unit } from '../types';
import { direction, emitVisual } from './shared';
import type { EffectHandler, EffectOf } from './types';

export const roll: EffectHandler<EffectOf<'roll'>> = {
  apply(b, effect, ctx) {
    if (!ctx.source) return;
    emitVisual(b, effect.visual, ctx.source.x, ctx.source.y, 0, ctx);
    const [dx, dy] = direction(ctx.source.x, ctx.source.y, ctx.x, ctx.y);
    startRoll(b, ctx.source, effect, dx, dy);
  },
};

/** L'unité se met en boule et part dans une direction. */
export function startRoll(b: Battle, u: Unit, effect: EffectOf<'roll'>, dirX: number, dirY: number): void {
  if (u.state === 'dead' || u.z > 0) return;
  u.roll = { until: b.time + effect.duration, dx: dirX, dy: dirY, effect, hit: [] };
  u.charging = false;
  u.stunTimer = 0;
  b.events.push({ type: 'roll', unit: u.index, phase: 'start', hits: 0 });
  updateRoll(b, u);
}

/** Roulade : trajectoire de boule de billard, renverse chaque ennemi touché une fois. */
export function updateRoll(b: Battle, u: Unit): void {
  const r = u.roll!;
  if (b.time >= r.until) {
    endRoll(b, u, true);
    return;
  }
  const f = b.field;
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
  if (bounced) b.events.push({ type: 'roll', unit: u.index, phase: 'bounce', hits: r.hit.length });
  u.vx = r.dx * e.speed;
  u.vy = r.dy * e.speed;
  u.kx = u.ky = 0;
  if (Math.abs(r.dx) > 0.05) u.facing = r.dx > 0 ? 1 : -1;
  const victims: Unit[] = [];
  b.grid.query(u.x, u.y, u.radius + b.maxRadius + e.reach, (o) => {
    if (o.team === u.team || o.state === 'dead' || o.z > 0 || r.hit.includes(o.index)) return;
    if (hypot(o.x - u.x, o.y - u.y) <= u.radius + o.radius + e.reach) victims.push(o);
  });
  victims.sort((a, c) => a.index - c.index);
  for (const o of victims) {
    r.hit.push(o.index);
    // Projetée sur le côté de la trajectoire, un peu vers l'avant.
    const ax = o.x - u.x;
    const ay = o.y - u.y;
    const side = ax * -r.dy + ay * r.dx >= 0 ? 1 : -1;
    const px = r.dx * 0.5 + -r.dy * side;
    const py = r.dy * 0.5 + r.dx * side;
    const pl = hypot(px, py) || 1;
    const dmg = (e.power > 0 ? rollDamage(b, u, u.damage * e.power) : 0) + e.amount;
    applyDamage(b, o, dmg, u, px / pl, py / pl, e.knockback);
    if (o.state !== 'dead' && e.lift > 0 && (e.heroes || !o.hero)) launchUnit(b, o, e.lift / Math.sqrt(o.mass));
  }
}

/** Fin de roulade : étourdi (si elle est allée au bout), puis petite danse s'il a renversé assez de monde. */
export function endRoll(b: Battle, u: Unit, finished: boolean): void {
  const r = u.roll!;
  u.roll = null;
  u.vx = u.vy = 0;
  b.events.push({ type: 'roll', unit: u.index, phase: 'end', hits: r.hit.length });
  if (!finished || u.state === 'dead') return;
  if (r.effect.stun > 0) stunUnit(b, u, r.effect.stun);
  if (r.effect.dance > 0 && r.hit.length >= r.effect.dance) {
    b.defer(r.effect.stun + 0.05, () => {
      if (u.state === 'dead' || u.z > 0 || u.gag !== 'none' || u.stunTimer > 0 || u.roll || u.swallowed) return;
      u.gag = 'dance';
      u.gagTimer = r.effect.danceTime;
      b.events.push({ type: 'gag', unit: u.index, kind: 'dance', x: u.x, y: u.y });
    });
  }
}
