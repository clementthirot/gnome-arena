// Dégâts ponctuels (radius 0 : la cible, ou l'unité la plus proche du point) ou de zone, atténués vers le bord.
import { applyDamage } from '../combat';
import { hypot } from '../detmath';
import type { Unit } from '../types';
import { baseDamage, direction, edgeFactor, emitVisual, forEachInRadius, pushDirection, singleTarget } from './shared';
import type { EffectHandler, EffectOf } from './types';

export const damage: EffectHandler<EffectOf<'damage'>> = {
  apply(b, effect, ctx) {
    emitVisual(b, effect.visual, ctx.x, ctx.y, effect.radius, ctx);
    const dmg = baseDamage(b, ctx, effect.power, effect.amount);
    if (effect.radius <= 0) {
      const t = singleTarget(b, ctx, effect.friendlyFire, b.tuning.hitTolerance);
      if (!t) return;
      const [dx, dy] = direction(ctx.fromX, ctx.fromY, t.x, t.y);
      applyDamage(b, t, dmg, ctx.source, dx, dy, effect.knockback);
      return;
    }
    // Les victimes sont relevées avant les dégâts : un K.O. en cours de route ne change pas qui est dans la zone.
    const victims: Unit[] = [];
    forEachInRadius(b, ctx, effect.radius, effect.friendlyFire, (u) => victims.push(u));
    for (const u of victims) {
      const d = hypot(u.x - ctx.x, u.y - ctx.y);
      const k = edgeFactor(effect.edge, d, effect.radius + u.radius);
      const [dx, dy] = pushDirection(ctx, u, d);
      applyDamage(b, u, dmg * k, ctx.source, dx, dy, effect.knockback * k);
    }
  },
};
