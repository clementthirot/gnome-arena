// Souffle : repousse tout ce qui est dans la zone, sans dégâts.
import { hypot } from '../detmath';
import { canHit, edgeFactor, pushDirection } from './shared';
import type { EffectHandler, EffectOf } from './types';

export const knockback: EffectHandler<EffectOf<'knockback'>> = {
  apply(b, effect, ctx) {
    b.queryUnits(ctx.x, ctx.y, effect.radius + b.maxRadius, (u) => {
      if (!canHit(u, ctx, effect.friendlyFire)) return;
      const d = hypot(u.x - ctx.x, u.y - ctx.y);
      if (d > effect.radius + u.radius) return;
      const [dx, dy] = pushDirection(ctx, u, d);
      const k = edgeFactor(effect.edge, d, effect.radius + u.radius);
      u.kx += (dx * effect.force * k) / u.mass;
      u.ky += (dy * effect.force * k) / u.mass;
    });
  },
};
