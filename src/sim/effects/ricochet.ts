// Ricochet : d'une unité touchée à la plus proche suivante (laser qui ricoche, éclair en chaîne).
import { applyDamage } from '../combat';
import { hypot } from '../detmath';
import type { Unit } from '../types';
import { baseDamage, canHit, direction, nearestAt } from './shared';
import type { EffectHandler, EffectOf } from './types';

export const ricochet: EffectHandler<EffectOf<'ricochet'>> = {
  apply(b, effect, ctx) {
    const accept = (u: Unit) => canHit(u, ctx, effect.friendlyFire) && u !== ctx.source;
    // Part de la cible visée même si l'effet précédent vient de la tuer : elle reste le premier maillon.
    let current: Unit | undefined = ctx.target ?? nearestAt(b, ctx.x, ctx.y, b.tuning.ricochetStartReach, accept);
    if (!current) return;
    const hit = new Set<Unit>([current]);
    let dmg = baseDamage(b, ctx, effect.power, effect.amount);
    for (let i = 0; i < effect.bounces; i++) {
      const from: Unit = current;
      let next: Unit | undefined;
      let bestD = Infinity;
      b.queryUnits(from.x, from.y, effect.range + b.maxRadius, (u) => {
        if (hit.has(u) || !accept(u)) return;
        const d = hypot(u.x - from.x, u.y - from.y);
        if (d <= effect.range && d < bestD) {
          bestD = d;
          next = u;
        }
      });
      if (!next) return;
      dmg *= effect.falloff;
      hit.add(next);
      b.events.push({ type: 'beam', visual: effect.visual, fromX: from.x, fromY: from.y, toX: next.x, toY: next.y });
      const [dx, dy] = direction(from.x, from.y, next.x, next.y);
      applyDamage(b, next, dmg, ctx.source, dx, dy, effect.knockback);
      current = next;
    }
  },
};
