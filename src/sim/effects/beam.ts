// Rayon : du tireur vers la cible, jusqu'au mur, puis rebond ; la trajectoire est fixée au moment du tir.
import { applyDamage } from '../combat';
import { hypot } from '../detmath';
import type { BeamSegment, FieldRect, Unit } from '../types';
import { baseDamage, canHit, direction } from './shared';
import type { EffectHandler, EffectOf } from './types';

export const beam: EffectHandler<EffectOf<'beam'>> = {
  apply(b, effect, ctx) {
    const [dx, dy] = direction(ctx.fromX, ctx.fromY, ctx.x, ctx.y);
    const segments = beamPath(b.field, ctx.fromX, ctx.fromY, dx, dy, effect.bounces);
    const fire = () => {
      // Le tireur est tombé pendant la charge : le rayon s'éteint.
      if (effect.delay > 0 && ctx.source && ctx.source.state === 'dead') return;
      const hit = new Set<Unit>();
      if (ctx.source) hit.add(ctx.source);
      let dmg = baseDamage(b, ctx, effect.power, effect.amount);
      for (const s of segments) {
        b.events.push({ type: 'beam', visual: effect.visual, ...s, width: effect.width });
        const [sx, sy] = direction(s.fromX, s.fromY, s.toX, s.toY);
        const len = hypot(s.toX - s.fromX, s.toY - s.fromY);
        for (const u of b.units) {
          if (hit.has(u) || !canHit(u, ctx, effect.friendlyFire)) continue;
          const rx = u.x - s.fromX;
          const ry = u.y - s.fromY;
          const along = rx * sx + ry * sy;
          if (along < 0 || along > len) continue;
          if (Math.abs(rx * sy - ry * sx) > effect.width / 2 + u.radius) continue;
          hit.add(u);
          applyDamage(b, u, dmg, ctx.source, sx, sy, effect.knockback);
        }
        dmg *= effect.falloff;
      }
    };
    if (effect.delay <= 0) return fire();
    b.events.push({ type: 'beamCharge', visual: effect.visual, width: effect.width, duration: effect.delay, source: ctx.source?.index ?? -1, segments });
    b.defer(effect.delay, fire);
  },
};

/** Trajectoire d'un rayon : jusqu'au mur, puis un segment par rebond. */
function beamPath(field: FieldRect, ox: number, oy: number, dx: number, dy: number, bounces: number): BeamSegment[] {
  const out: BeamSegment[] = [];
  for (let i = 0; i <= bounces; i++) {
    const [len, wall] = rayToWall(field, ox, oy, dx, dy);
    const ex = ox + dx * len;
    const ey = oy + dy * len;
    out.push({ fromX: ox, fromY: oy, toX: ex, toY: ey });
    if (wall === 'x') dx = -dx;
    else dy = -dy;
    ox = ex;
    oy = ey;
  }
  return out;
}

/** Distance jusqu'au mur du terrain le long d'un rayon, et l'axe du mur touché. */
function rayToWall(f: FieldRect, ox: number, oy: number, dx: number, dy: number): [number, 'x' | 'y'] {
  const tx = dx > 0 ? (f.x + f.width - ox) / dx : dx < 0 ? (f.x - ox) / dx : Infinity;
  const ty = dy > 0 ? (f.y + f.height - oy) / dy : dy < 0 ? (f.y - oy) / dy : Infinity;
  return tx < ty ? [Math.max(0, tx), 'x'] : [Math.max(0, ty), 'y'];
}
