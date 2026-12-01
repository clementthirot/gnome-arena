// Obstacle (sapin qui sort de terre) : il occupe le terrain un moment, les unités au sol en sont repoussées
// (movement.ts, pushOutOfObstacles) ; au-delà de `max` obstacles, le plus ancien tombe. Ne tire aucun nombre aléatoire.
import type { Battle } from '../battle';
import { cos, sin } from '../detmath';
import type { EffectHandler, EffectOf } from './types';

export const obstacle: EffectHandler<EffectOf<'obstacle'>> = {
  apply(b, effect, ctx) {
    const f = b.field;
    for (let i = 0; i < effect.count; i++) {
      while (b.obstacles.length >= effect.max) fell(b, 0);
      // Bosquet : en cercle autour du point (un seul : au point), toujours dans le terrain.
      const a = (i / effect.count) * Math.PI * 2 - Math.PI / 2;
      const r = effect.count > 1 ? effect.spread : 0;
      const x = Math.min(f.x + f.width - effect.radius, Math.max(f.x + effect.radius, ctx.x + cos(a) * r));
      const y = Math.min(f.y + f.height - effect.radius, Math.max(f.y + effect.radius, ctx.y + sin(a) * r));
      const o = { id: b.nextObstacleId++, x, y, radius: effect.radius, until: b.time + effect.duration, visual: effect.visual };
      b.obstacles.push(o);
      b.events.push({ type: 'obstacle', id: o.id, phase: 'grow', visual: o.visual, x: o.x, y: o.y, radius: o.radius });
    }
  },
};

function fell(b: Battle, i: number): void {
  const [o] = b.obstacles.splice(i, 1);
  b.events.push({ type: 'obstacle', id: o.id, phase: 'fall', visual: o.visual, x: o.x, y: o.y, radius: o.radius });
}

/** Les obstacles dont le temps est passé tombent. */
export function updateObstacles(b: Battle): void {
  for (let i = b.obstacles.length - 1; i >= 0; i--) if (b.time >= b.obstacles[i].until) fell(b, i);
}
