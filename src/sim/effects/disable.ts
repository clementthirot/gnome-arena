// Mise hors jeu (boule disco de DJ Grelot, nuage de déprime du Grunch) : quelques ennemis dansent ou boudent un moment,
// sans bouger ni attaquer, mais restent vulnérables. Mêmes cibles que la transformation (voir transform.ts).
import { disableUnit } from '../status';
import { emitVisual } from './shared';
import { transformTargets } from './transform';
import type { EffectHandler, EffectOf } from './types';

export const disable: EffectHandler<EffectOf<'disable'>> = {
  apply(b, effect, ctx) {
    const found = transformTargets(b, effect, ctx);
    if (found.length < effect.minTargets) return;
    emitVisual(b, effect.visual, ctx.x, ctx.y, effect.radius, ctx);
    b.events.push({ type: 'disableZone', anim: effect.anim, x: ctx.x, y: ctx.y, radius: effect.radius, duration: effect.duration, source: ctx.source?.index ?? -1 });
    for (const u of found.slice(0, effect.maxTargets)) disableUnit(b, u, effect.duration, effect.anim);
  },
  // Pas assez de monde sous la boule : le sort attend.
  canCast: (b, effect, ctx) => transformTargets(b, effect, ctx).length >= effect.minTargets,
};
