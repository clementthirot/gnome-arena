// Obstacle (sapin qui sort de terre) : il occupe le terrain un moment, les unités au sol en sont repoussées
// (movement.ts, pushOutOfObstacles) ; au-delà de `max` obstacles, le plus ancien tombe. Ne tire aucun nombre aléatoire.
import type { Battle } from '../battle';
import type { EffectHandler, EffectOf } from './types';

export const obstacle: EffectHandler<EffectOf<'obstacle'>> = {
  apply(b, effect, ctx) {
    while (b.obstacles.length >= effect.max) fell(b, 0);
    const o = { id: b.nextObstacleId++, x: ctx.x, y: ctx.y, radius: effect.radius, until: b.time + effect.duration, visual: effect.visual };
    b.obstacles.push(o);
    b.events.push({ type: 'obstacle', id: o.id, phase: 'grow', visual: o.visual, x: o.x, y: o.y, radius: o.radius });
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
