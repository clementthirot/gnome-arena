// Ce que les équipements portés ajoutent à une unité, cumulés une fois pour toutes à sa création.
//
// Ajouter un champ d'équipement (comme onHit, lifesteal, passive) : le déclarer dans EquipmentSchema
// (src/data/schema.ts), le cumuler ici dans GearBonuses / gearBonuses (Unit en hérite, rien à changer dans
// types.ts), puis le lire là où il agit (voir docs/extending.md pour les points d'accroche).
import type { AttackDef, EffectDef, EquipmentDef } from '../data/schema';

export type GearStat = keyof EquipmentDef['stats'];

/** Bonus cumulés des équipements, recopiés tels quels sur l'unité (Unit étend cette interface). */
export interface GearBonuses {
  /** Effets des coups de base (upgrades), avec leur probabilité. */
  readonly onHit: readonly { chance: number; effects: readonly EffectDef[] }[];
  /** Part des dégâts infligés rendue en PV (cumul). */
  readonly lifesteal: number;
  /** Part des dégâts de mêlée reçus renvoyée à l'attaquant (cumul). */
  readonly thorns: number;
  /** Auras des upgrades. */
  readonly passives: readonly { every: number; effects: readonly EffectDef[] }[];
}

export function gearBonuses(equipment: readonly EquipmentDef[]): GearBonuses {
  return {
    onHit: equipment.flatMap((e) => (e.onHit ? [e.onHit] : [])),
    lifesteal: equipment.reduce((m, e) => m + e.lifesteal, 0),
    thorns: equipment.reduce((m, e) => m + e.thorns, 0),
    passives: equipment.flatMap((e) => (e.passive ? [e.passive] : [])),
  };
}

/** Multiplicateur cumulé d'une stat (produit des équipements, 1 sans équipement). */
export function gearStat(equipment: readonly EquipmentDef[], key: GearStat): number {
  return equipment.reduce((m, e) => m * e.stats[key], 1);
}

/** Attaques de base apportées par les équipements, essayées avant celles du rôle. */
export function gearAttacks(equipment: readonly EquipmentDef[]): AttackDef[] {
  return equipment.flatMap((e) => (e.attack ? [e.attack] : []));
}
