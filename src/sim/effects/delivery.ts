// Briques de livraison : elles ne font rien elles-mêmes, elles portent d'autres effets plus loin ou plus tard.
// - projectile : vole jusqu'au point visé (ou tombe du ciel), puis déclenche ses effets à l'impact (projectiles.ts) ;
// - fuse : l'objet reste posé au sol, mèche allumée, puis ses effets se déclenchent là où il est.
// - spawn : des unités entrent dans l'arène (spawn.ts).
import { spawnEffectProjectile } from '../projectiles';
import { spawnReinforcements } from '../spawn';
import { runEffects } from './index';
import type { EffectHandler, EffectOf } from './types';

export const projectile: EffectHandler<EffectOf<'projectile'>> = {
  apply: (b, effect, ctx) => spawnEffectProjectile(b, effect, ctx),
};

export const fuse: EffectHandler<EffectOf<'fuse'>> = {
  apply(b, effect, ctx) {
    // Les cibles ont pu s'écarter pendant la mèche : l'explosion ne vise plus personne en particulier.
    b.events.push({ type: 'fuse', visual: effect.visual, x: ctx.x, y: ctx.y, duration: effect.delay });
    const at = { ...ctx, target: undefined };
    b.defer(effect.delay, () => runEffects(b, effect.effects, at));
  },
};

export const spawn: EffectHandler<EffectOf<'spawn'>> = {
  apply: (b, effect, ctx) => spawnReinforcements(b, effect, ctx),
};
