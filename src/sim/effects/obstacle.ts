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
      // Haie en travers du terrain, ou bosquet en cercle (un seul : au point) ; toujours dans le terrain.
      let ox = 0;
      let oy = 0;
      if (effect.layout === 'row') {
        ox = (i - (effect.count - 1) / 2) * effect.spread;
        // Légère quinconce : une haie naturelle, pas une palissade.
        oy = i % 2 ? effect.radius * 0.6 : -effect.radius * 0.6;
      } else if (effect.count > 1) {
        const a = (i / effect.count) * Math.PI * 2 - Math.PI / 2;
        ox = cos(a) * effect.spread;
        oy = sin(a) * effect.spread;
      }
      // La haie barre le terrain d'un bord à l'autre : centrée sur le milieu du terrain, à la hauteur du point visé.
      const cx = effect.layout === 'row' ? f.x + f.width / 2 : ctx.x;
      const x = Math.min(f.x + f.width - effect.radius, Math.max(f.x + effect.radius, cx + ox));
      const y = Math.min(f.y + f.height - effect.radius, Math.max(f.y + effect.radius, ctx.y + oy));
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
