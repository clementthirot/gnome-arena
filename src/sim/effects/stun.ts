// Étourdissement : la cible (ou tout le monde dans la zone) titube puis reprend le combat.
import { stunUnit } from '../status';
import { emitVisual, forEachInRadius, singleTarget } from './shared';
import type { EffectHandler, EffectOf } from './types';

export const stun: EffectHandler<EffectOf<'stun'>> = {
  apply(b, effect, ctx) {
    emitVisual(b, effect.visual, ctx.x, ctx.y, effect.radius, ctx);
    if (effect.radius <= 0) {
      const t = singleTarget(b, ctx, effect.friendlyFire, b.tuning.hitTolerance + 2);
      if (t) stunUnit(b, t, effect.duration);
      return;
    }
    forEachInRadius(b, ctx, effect.radius, effect.friendlyFire, (u) => stunUnit(b, u, effect.duration));
  },
};
