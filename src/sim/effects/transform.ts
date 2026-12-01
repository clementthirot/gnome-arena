// Transformation (pain d'épices, charbon) : quelques ennemis deviennent inoffensifs un moment, mais restent vulnérables.
import type { Battle } from '../battle';
import { hypot } from '../detmath';
import { transformUnit } from '../status';
import type { Unit } from '../types';
import { canHit, emitVisual, spellbound } from './shared';
import type { EffectContext, EffectHandler, EffectOf } from './types';

export const transform: EffectHandler<EffectOf<'transform'>> = {
  apply(b, effect, ctx) {
    const found = transformTargets(b, effect, ctx);
    if (found.length < effect.minTargets) return;
    emitVisual(b, effect.visual, ctx.x, ctx.y, effect.radius, ctx);
    for (const u of found.slice(0, effect.maxTargets)) transformUnit(b, u, effect.duration, effect.skin);
  },
  // Pas assez de monde à transformer : le sort attend.
  canCast: (b, effect, ctx) => transformTargets(b, effect, ctx).length >= effect.minTargets,
};

/** Cibles d'une transformation, les plus proches du centre d'abord (à égalité, l'ordre de création). */
export function transformTargets(b: Battle, effect: EffectOf<'transform' | 'disable'>, ctx: EffectContext): Unit[] {
  const found: { u: Unit; d: number }[] = [];
  b.queryUnits(ctx.x, ctx.y, effect.radius + b.maxRadius, (u) => {
    if (!canHit(u, ctx, effect.friendlyFire) || u === ctx.source || (u.hero && !effect.heroes) || spellbound(b, u)) return;
    const d = hypot(u.x - ctx.x, u.y - ctx.y);
    if (d <= effect.radius + u.radius) found.push({ u, d });
  });
  found.sort((a, c) => a.d - c.d || a.u.index - c.u.index);
  return found.map((f) => f.u);
}
