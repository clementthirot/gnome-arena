// Propulsion : recul horizontal et envol (les unités lourdes volent moins haut).
import { hypot } from '../detmath';
import { launchUnit } from '../movement';
import { canHit, edgeFactor, pushDirection } from './shared';
import type { EffectHandler, EffectOf } from './types';

export const launch: EffectHandler<EffectOf<'launch'>> = {
  apply(b, effect, ctx) {
    b.queryUnits(ctx.x, ctx.y, effect.radius + b.maxRadius, (u) => {
      if (!canHit(u, ctx, effect.friendlyFire) || (u.hero && !effect.heroes)) return;
      const d = hypot(u.x - ctx.x, u.y - ctx.y);
      if (d > effect.radius + u.radius) return;
      const k = edgeFactor(effect.edge, d, effect.radius + u.radius);
      const [dx, dy] = pushDirection(ctx, u, d);
      u.kx += (dx * effect.force * k) / u.mass;
      u.ky += (dy * effect.force * k) / u.mass;
      launchUnit(b, u, (effect.lift * k) / Math.sqrt(u.mass));
    });
  },
};
