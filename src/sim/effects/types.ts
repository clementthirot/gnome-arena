// Contrat d'une brique d'effet. Un équipement, un sort ou un incident n'est qu'une liste d'effets ;
// chaque type d'effet (`type` dans les JSON) a un et un seul gestionnaire, déclaré dans le registre (index.ts).
import type { EffectDef, TeamId } from '../../data/schema';
import type { Battle } from '../battle';
import type { Unit } from '../types';

export type EffectType = EffectDef['type'];
export type EffectOf<K extends EffectType> = Extract<EffectDef, { type: K }>;

export interface EffectContext {
  /** Unité à l'origine de l'effet (null pour un incident d'arène). */
  source: Unit | null;
  /** Camp épargné ; null = tout le monde est touché (incident, tir raté). */
  team: TeamId | null;
  x: number;
  y: number;
  /** Unité visée, si l'effet vise quelqu'un en particulier. */
  target?: Unit;
  /** Point de départ des projectiles. */
  fromX: number;
  fromY: number;
}

export interface EffectHandler<E extends EffectDef> {
  /**
   * Applique l'effet. Si l'effet a `at: 'self'`, le contexte est déjà recentré sur le lanceur.
   * Tout aléa passe par `b.rng`, dans un ordre fixe : c'est ce qui rend les seeds rejouables.
   */
  apply(b: Battle, effect: E, ctx: EffectContext): void;
  /**
   * Facultatif : l'effet a-t-il de quoi agir ? Faux = la capacité n'est pas lancée (recharge non consommée).
   * Ne doit tirer aucun nombre aléatoire ni rien modifier.
   */
  canCast?(b: Battle, effect: E, ctx: EffectContext): boolean;
}

/** Un gestionnaire par type d'effet du schéma : oublier d'en écrire un est une erreur de compilation. */
export type EffectRegistry = { [K in EffectType]: EffectHandler<EffectOf<K>> };
