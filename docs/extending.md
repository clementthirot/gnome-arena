# Étendre le moteur

Guide pour ajouter une mécanique sans tout repenser. Le contenu ordinaire (unité, héros, upgrade composée
d'effets existants, incident) se fait en JSON seul : voir « Ajouter du contenu » dans le README. Ce guide
couvre le cas où il faut du code.

## Où vit quoi (`src/sim/`)

| Fichier | Rôle |
| --- | --- |
| `battle.ts` | classe `Battle` : état du combat, ordre des phases d'un tick (`step`), API lue par le rendu |
| `spawn.ts` | mise en place des armées, création d'une unité, renforts |
| `gear.ts` | ce que les équipements ajoutent à une unité (stats, attaques, onHit, vol de vie, épines, auras) |
| `ai.ts` | décisions d'une unité : gags, moral et fuite, cible, charge, placement, auras qui se déclenchent |
| `movement.ts` | séparation des corps, errance, murs, zone ; vol balistique, atterrissage, `launchUnit` |
| `combat.ts` | attaques de base, charge, chaîne des dégâts (`applyDamage`), mort, gags de coup |
| `projectiles.ts` | flèches et projectiles d'effet |
| `abilities.ts` | capacités spéciales : portée, recharge, `maxUses`, raté, `windup`, `trigger.hpBelow` |
| `status.ts` | états partagés : étourdi, transformé |
| `effects/` | une brique d'effet par fichier, registre dans `effects/index.ts` |
| `arena.ts` | incidents, événement final, zone, fin du combat |
| `types.ts` | types publics (`Unit`, `BattleEvent`…) lus par le rendu |

Les modules sont des fonctions qui reçoivent le combat en premier argument (`applyDamage(b, cible, …)`).
Les champs marqués `@internal` de `Battle` sont réservés à ces modules ; le rendu ne les lit pas.

## Règle d'or : le déterminisme

Une seed publiée doit rejouer le même combat. Donc :

- tout aléa passe par `b.rng` ; jamais `Math.random`, ni `Math.sin/cos/hypot/pow` (utiliser `detmath.ts`) ;
- ajouter un tirage ne change que les combats où la nouvelle mécanique sert : ne tirez rien « au cas où »
  dans un chemin emprunté par tout le monde (une nouvelle étape dans `think` ou `move` qui appelle `b.rng`
  change toutes les seeds) ;
- un `canCast` ne tire rien et ne modifie rien ;
- l'ordre de visite de la grille (`b.grid.query`, `b.queryUnits`) fait partie du résultat.

Vérification après un refactor qui ne doit rien changer : comparer `npm run bench -- --runs 60` et
`npm run bench -- --runs 100 --heroes carl,triple_t,pain_epices,mimic,glacon,gobbo --biome noel` avant / après
(seule la ligne « Temps de calcul » peut bouger).

## 1. Ajouter un type d'effet

Exemple : `heal` (soigne les alliés dans un rayon).

1. **Schéma** — `src/data/schema.ts`, section « effets » : déclarer l'objet Zod
   (`const HealEffect = z.object({ type: z.literal('heal'), at, radius: positive, amount: positive, visual: visualKey.optional() })`)
   puis l'ajouter à la liste `EFFECT_SCHEMAS`. Le type `EffectDef` et la validation suivent tout seuls.
2. **Gestionnaire** — créer `src/sim/effects/heal.ts` en copiant une brique proche (`slow.ts`, `stun.ts`) :

   ```ts
   export const heal: EffectHandler<EffectOf<'heal'>> = {
     apply(b, effect, ctx) {
       emitVisual(b, effect.visual, ctx.x, ctx.y, effect.radius, ctx);
       forEachInRadius(b, { ...ctx, team: null }, effect.radius, true, (u) => {
         if (u.team === ctx.source?.team) u.hp = Math.min(u.maxHp, u.hp + effect.amount);
       });
     },
   };
   ```

   Les outils communs sont dans `effects/shared.ts` (`canHit`, `singleTarget`, `forEachInRadius`, `baseDamage`,
   `edgeFactor`, `pushDirection`, `emitVisual`). Pour infliger des dégâts : `applyDamage` (`combat.ts`) ; pour
   projeter : `launchUnit` (`movement.ts`) ; pour étourdir : `stunUnit` (`status.ts`).
   Si l'effet peut n'avoir « rien à faire » (pas de cible valable), ajouter `canCast` : la capacité attend sans
   consommer sa recharge.
3. **Registre** — `src/sim/effects/index.ts` : importer `heal` et l'ajouter dans `handlers()`. Si on l'oublie,
   `npx tsc --noEmit` le signale (le registre exige un gestionnaire par type du schéma).
4. **Rendu** (si l'effet a un visuel) : clé `visual` dans `manifest.effects` (`src/render/manifest.ts`).
5. **Test** : un cas dans `tests/effects.test.ts`.

`at: 'self'` (centrer l'effet sur le lanceur) est géré par le registre : ne rien faire de plus.
Un effet qui porte d'autres effets (comme `projectile` ou `fuse`) déclare un champ `effects` : la validation
croisée (`forEachEffect` dans `schema.ts`) le parcourt automatiquement.

Avant ce découpage : 3 endroits dans `schema.ts`, un `case` dans le `switch` de `effects.ts`, plus souvent une
méthode dans l'interface `EffectHost` et son implémentation dans `battle.ts` (1 700 lignes). Maintenant :
2 lignes dans `schema.ts`, 1 nouveau fichier, 1 ligne dans le registre.

## 2. Ajouter un champ d'équipement

Exemple : `regen` (PV rendus par seconde).

1. **Schéma** — `EquipmentSchema` dans `src/data/schema.ts` : `regen: z.number().min(0).default(0)`.
2. **Cumul** — `src/sim/gear.ts` : ajouter `readonly regen: number` à `GearBonuses` et son cumul dans
   `gearBonuses` (`regen: equipment.reduce((m, e) => m + e.regen, 0)`). `Unit` hérite de `GearBonuses` :
   rien à changer dans `types.ts` ni dans la création d'unité (`spawn.ts`).
3. **Effet en jeu** — lire `u.regen` là où il agit. Points d'accroche existants :

   | Moment | Où | Exemple existant |
   | --- | --- | --- |
   | chaque tick de décision de l'unité | `tickTimers` dans `ai.ts` | `passives` (auras) |
   | un coup de base touche | `basicHit` dans `combat.ts` | `onHit`, `thorns` |
   | des dégâts sont infligés / subis | `applyDamage` dans `combat.ts` | `lifesteal`, armure du `buff` |
   | une nouvelle attaque de base | `gearAttacks` dans `gear.ts` | `attack` |
   | une stat multipliée | `stats` de l'équipement (aucun code) | `size`, `speed` |

4. **Régie** (facultatif) — `src/regie/mechanics.ts` résume les mécaniques d'une upgrade : y ajouter un libellé.

Si le champ contient des effets, ajouter son chemin dans `forEachEffect` (`schema.ts`) pour qu'ils soient validés.

## 3. Ajouter une signature de héros

**Cas courant, JSON seul** : une signature est un équipement `innate: true` dans `src/data/equipment.json`
dont la capacité (`special`) combine des briques existantes, donné au héros dans `src/data/heroes.json`
(`upgrades`, et `roleSpell: false` s'il remplace le sort de son rôle). Réglages disponibles sur toute
capacité : `maxUses`, `windup` / `windupBack` (anticipation interrompue si le héros est sonné, projeté,
transformé ou avalé), `trigger.hpBelow` (déclenchement automatique), `misfire`. Exemples : `snow_roll`
(roulade), `swallow`, `giga_mode` (buff sous 25 % de PV), `t_hypnose` (hypnosis : arène au ralenti, héros du camp copiés en Triple T), `gingerbread_cloud` (transform avec `minTargets`).
L'anticipation affichée par le rendu se déduit du premier effet (`windupKind`, `src/render/signatures.ts`).

Une signature est soumise au rythme commun du combat : une seule à la fois, toutes les 6 à 8 s
(`battle.json > rules.tuning.signatureGap`), le camp qui n'a pas joué la dernière ayant la main pendant
`signatureTurn` s (`src/sim/abilities.ts`). Une signature déclenchée (`trigger`, mode Giga) passe toujours mais repousse la suivante.

**Cas rare, nouvelle brique qui prend le contrôle de l'unité** (comme la roulade ou la bouchée) :

1. un nouveau type d'effet (section 1), dont le fichier garde aussi la mécanique : voir `effects/roll.ts`
   (`startRoll`, `updateRoll`, `endRoll`) ou `effects/swallow.ts` (`swallowUnit`, `spit`) ;
2. l'état de l'unité dans `Unit` (`types.ts`) et sa valeur initiale dans `createUnit` (`spawn.ts`) ;
3. son tour de tick dans `Battle.step` (`battle.ts`), à côté de `if (u.roll) updateRoll(...)` ;
4. ses interruptions : `launchUnit` (`movement.ts`) et `stunUnit` (`status.ts`) savent déjà arrêter une
   roulade ; faire de même si la brique doit céder à un envol ou un étourdissement ;
5. son événement dans `BattleEvent` (`types.ts`), puis son animation et son son côté rendu
   (`src/render/signatures.ts`, `ArenaScene.ts`, `audio.ts`) ;
6. `npm run signatures` pour mesurer fréquence et effet par héros.
