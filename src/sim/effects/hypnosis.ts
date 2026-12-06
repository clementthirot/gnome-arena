// Hypnose (pouvoir de Triple T) : l'arène passe au ralenti, sauf le lanceur et les héros de son camp, qui prennent son
// apparence et frappent à la batte en cône. Le ralenti lui-même est appliqué par la boucle (battle.ts), le déplacement
// (movement.ts) et les projectiles (projectiles.ts), via hypnoSlowdown.
import type { Battle } from '../battle';
import { nthRoot } from '../detmath';
import type { Unit } from '../types';
import { buffUnit } from './buff';
import { emitVisual } from './shared';
import type { EffectHandler, EffectOf } from './types';

export const hypnosis: EffectHandler<EffectOf<'hypnosis'>> = {
  apply(b, effect, ctx) {
    const src = ctx.source;
    if (!src || src.state === 'dead') return;
    if (b.hypno) endHypnosis(b);
    emitVisual(b, effect.visual, src.x, src.y, 0, ctx);
    const k = effect.slowdown;
    const casters = b.units.filter((u) => u === src || (effect.allies && u.hero && u.team === src.team && u.state !== 'dead' && !u.swallowed));
    const skin = effect.buff.skin ?? src.visual;
    for (const u of casters) {
      // Les alliés deviennent des copies du lanceur : son apparence, ses coups de batte. Ils sortent de ce qu'ils faisaient.
      const own = u === src;
      buffUnit(b, u, { type: 'buff', duration: effect.duration, ...effect.buff, ...(own || !skin ? { skin: undefined } : { skin }) });
      if (!own) {
        u.transformUntil = Math.min(u.transformUntil, b.time);
        u.castUntil = 0;
        u.charging = false;
      }
    }
    b.hypno = {
      team: src.team,
      source: src.index,
      until: b.time + effect.duration,
      slowdown: k,
      casters: casters.map((u) => u.index),
      decay: nthRoot(b.decayPerTick, k),
      airDecay: nthRoot(b.airDecayPerTick, k),
    };
    b.events.push({ type: 'hypnosis', phase: 'start', unit: src.index, team: src.team, casters: b.hypno.casters, duration: effect.duration, slowdown: k });
  },
};

/** Facteur de ralenti de l'unité (1 hors hypnose, ou pour Triple T et ses copies). */
export function hypnoSlowdown(b: Battle, u: Unit): number {
  const h = b.hypno;
  return h && !h.casters.includes(u.index) ? h.slowdown : 1;
}

/** Fin de l'hypnose (durée écoulée, ou lanceur tombé) : les copies redeviennent elles-mêmes. */
export function endHypnosis(b: Battle): void {
  const h = b.hypno;
  if (!h) return;
  b.hypno = null;
  for (const i of h.casters) {
    const u = b.units[i];
    if (u.buff && u.buff.until > b.time) u.buff.until = b.time;
  }
  b.events.push({ type: 'hypnosis', phase: 'end', unit: h.source });
}

/** À chaque tick : l'hypnose s'arrête à l'heure, ou tout de suite si son lanceur est K.O. */
export function updateHypnosis(b: Battle): void {
  const h = b.hypno;
  if (h && (b.time >= h.until || b.units[h.source].state === 'dead')) endHypnosis(b);
}
