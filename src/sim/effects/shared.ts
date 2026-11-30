// Outils communs aux briques d'effet : qui peut être touché, qui est le plus proche, atténuation de zone.
import type { Battle } from '../battle';
import { rollDamage } from '../combat';
import { hypot } from '../detmath';
import type { Unit } from '../types';
import type { EffectContext } from './types';

export const alive = (u: Unit) => u.state !== 'dead' && !u.swallowed;

export function canHit(u: Unit, ctx: EffectContext, friendlyFire: boolean): boolean {
  return alive(u) && (friendlyFire || ctx.team === null || u.team !== ctx.team);
}

/** Unité acceptée la plus proche du point (bord à bord), à moins de `reach`. */
export function nearestAt(b: Battle, x: number, y: number, reach: number, accept: (u: Unit) => boolean): Unit | undefined {
  let best: Unit | undefined;
  let bestD = Infinity;
  b.queryUnits(x, y, reach + b.maxRadius, (u) => {
    if (!accept(u)) return;
    const d = hypot(u.x - x, u.y - y) - u.radius;
    if (d <= reach && d < bestD) {
      bestD = d;
      best = u;
    }
  });
  return best;
}

/** Cible d'un effet sans rayon : la cible visée si elle est touchable, sinon la plus proche du point à `reach` près. */
export function singleTarget(b: Battle, ctx: EffectContext, friendlyFire: boolean, reach: number): Unit | undefined {
  const accept = (u: Unit) => canHit(u, ctx, friendlyFire);
  return ctx.target && accept(ctx.target) ? ctx.target : nearestAt(b, ctx.x, ctx.y, reach, accept);
}

/** Visite les unités touchables dans le disque de l'effet (rayon + rayon de l'unité), dans l'ordre de la grille. */
export function forEachInRadius(b: Battle, ctx: EffectContext, radius: number, friendlyFire: boolean, visit: (u: Unit) => void): void {
  b.queryUnits(ctx.x, ctx.y, radius + b.maxRadius, (u) => {
    if (canHit(u, ctx, friendlyFire) && hypot(u.x - ctx.x, u.y - ctx.y) <= radius + u.radius) visit(u);
  });
}

/** Dégâts d'un effet : part des dégâts du lanceur (power, avec ses bonus) + montant fixe (amount), dispersés. */
export function baseDamage(b: Battle, ctx: EffectContext, power: number, amount: number): number {
  const fromSource = ctx.source && power > 0 ? rollDamage(b, ctx.source, ctx.source.damage * power) : 0;
  const [lo, hi] = b.tuning.effectSpread;
  return fromSource + amount * (lo + b.rng.next() * (hi - lo));
}

/** Plein effet au centre, `edge` au bord de la zone. */
export function edgeFactor(edge: number, d: number, reach: number): number {
  return 1 - (1 - edge) * Math.min(1, d / reach);
}

/** Direction de poussée depuis le centre de la zone ; au centre même, dans l'axe du tir. */
export function pushDirection(ctx: EffectContext, u: Unit, d: number): [number, number] {
  return d > 0.5 ? direction(ctx.x, ctx.y, u.x, u.y) : direction(ctx.fromX, ctx.fromY, u.x, u.y);
}

/** Effet visuel facultatif joué au point donné. */
export function emitVisual(b: Battle, visual: string | undefined, x: number, y: number, radius: number, ctx: EffectContext): void {
  if (visual) b.events.push({ type: 'effect', visual, x, y, radius, source: ctx.source?.index ?? -1 });
}

/** Hors d'atteinte d'une transformation ou d'une bouchée : déjà transformée ou avalée. */
export function spellbound(b: Battle, u: Unit): boolean {
  return u.transformUntil > b.time || u.swallowed !== null;
}

export function direction(fx: number, fy: number, tx: number, ty: number): [number, number] {
  const dx = tx - fx;
  const dy = ty - fy;
  const l = hypot(dx, dy);
  return l > 1e-6 ? [dx / l, dy / l] : [0, 1];
}
