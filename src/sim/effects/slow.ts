// Ralentissement (glu, boue) : un plus fort remplace le précédent ; un plus faible ne le prolonge pas.
import type { Unit } from '../types';
import { canHit, emitVisual, forEachInRadius } from './shared';
import type { EffectHandler, EffectOf } from './types';

export const slow: EffectHandler<EffectOf<'slow'>> = {
  apply(b, effect, ctx) {
    emitVisual(b, effect.visual, ctx.x, ctx.y, effect.radius, ctx);
    const apply = (u: Unit) => {
      const until = b.time + effect.duration;
      if (u.slowUntil <= b.time) {
        u.slowFactor = effect.factor;
        u.slowUntil = until;
      } else if (effect.factor <= u.slowFactor) {
        u.slowFactor = effect.factor;
        u.slowUntil = Math.max(u.slowUntil, until);
      }
    };
    if (effect.radius <= 0) {
      if (ctx.target && canHit(ctx.target, ctx, effect.friendlyFire)) apply(ctx.target);
      return;
    }
    forEachInRadius(b, ctx, effect.radius, effect.friendlyFire, apply);
  },
};
