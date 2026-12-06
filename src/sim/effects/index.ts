// Bibliothèque d'effets : les seules briques de comportement que les données peuvent combiner.
// Un équipement, un sort ou un incident n'est qu'une liste d'effets ; aucun code spécifique par élément.
//
// Ajouter un type d'effet : son schéma Zod dans src/data/schema.ts (liste EFFECT_SCHEMAS), un fichier ici qui
// exporte son gestionnaire, et une ligne dans le registre ci-dessous (le compilateur signale l'oubli).
import type { EffectDef } from '../../data/schema';
import type { Battle } from '../battle';
import { beam } from './beam';
import { buff } from './buff';
import { damage } from './damage';
import { disable } from './disable';
import { fuse, projectile, spawn } from './delivery';
import { hypnosis } from './hypnosis';
import { knockback } from './knockback';
import { launch } from './launch';
import { obstacle } from './obstacle';
import { ricochet } from './ricochet';
import { roll } from './roll';
import { roller } from './roller';
import { slow } from './slow';
import { stun } from './stun';
import { swallow } from './swallow';
import { transform } from './transform';
import type { EffectContext, EffectHandler, EffectRegistry } from './types';

export type { EffectContext, EffectHandler, EffectOf, EffectType } from './types';

let registry: EffectRegistry | undefined;

/** Construit au premier appel : les modules d'effets s'importent entre eux, on ne lit rien pendant leur chargement. */
function handlers(): EffectRegistry {
  return (registry ??= { damage, knockback, slow, ricochet, launch, beam, spawn, stun, transform, disable, roll, swallow, buff, hypnosis, obstacle, roller, projectile, fuse });
}

function handlerOf(effect: EffectDef): EffectHandler<EffectDef> {
  return handlers()[effect.type] as EffectHandler<EffectDef>;
}

/** Tourbillon & co : un effet `at: 'self'` se centre sur le lanceur au lieu de la cible. */
function centered(effect: EffectDef, ctx: EffectContext): EffectContext {
  return 'at' in effect && effect.at === 'self' && ctx.source
    ? { ...ctx, x: ctx.source.x, y: ctx.source.y, fromX: ctx.source.x, fromY: ctx.source.y, target: undefined }
    : ctx;
}

export function runEffects(b: Battle, effects: readonly EffectDef[], ctx: EffectContext): void {
  for (const effect of effects) handlerOf(effect).apply(b, effect, centered(effect, ctx));
}

/**
 * La capacité a-t-elle de quoi agir ? Une transformation sans assez de cibles, ou une bouchée sans victime à portée,
 * n'est pas lancée (la recharge n'est pas consommée). Ne tire aucun nombre aléatoire.
 */
export function canCast(b: Battle, effects: readonly EffectDef[], ctx: EffectContext): boolean {
  for (const effect of effects) {
    const check = handlerOf(effect).canCast;
    if (check && !check(b, effect, centered(effect, ctx))) return false;
  }
  return true;
}
