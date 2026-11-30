# Rendu de l'arène : d'un événement du combat à l'image et au son

La simulation (`src/sim/`) ne dessine rien : à chaque pas, elle range ce qui vient de se passer dans
`battle.events` (types listés dans `src/sim/types.ts`, union `BattleEvent`). Le rendu lit ces événements et
l'état des unités ; il ne modifie jamais les règles.

## Le trajet d'un événement

`ArenaScene.tick()` fait un pas de simulation, puis `handleEvents()` passe chaque événement, dans cet ordre, à :

| Étape | Fichier | Rôle |
|---|---|---|
| 1. `show.onEvent` | `src/render/show.ts` | DJ et annonces du bandeau (premier sang, triplé, héros en feu, météore…) |
| 2. `sigFx.onEvent` | `src/render/signatures.ts` | Signatures des héros : anticipation, roulade, bouchée du Mimique, mode Giga |
| 3. `playEventSound` | `src/render/arena/events.ts` | **Bruitage** : table `EVENT_SOUNDS` |
| 4. `upgradeFx` | `src/render/upgradeFx.ts` | Mots et gags d'upgrades réglés dans le manifeste (bloc `upgradeFx`) |
| 5. `dispatch(eventFx)` | `src/render/arena/eventFx.ts` | **Réaction visuelle de l'arène** : une entrée par type d'événement |

Ce qui dure (et non un instant) se lit dans l'état des unités, à chaque image : `src/render/arena/units.ts`
(vol, allure, rotation, avalé, transformé…), `juice.drawStatus` (étoiles d'étourdi, sueur),
`SignatureFx.pose` (poses des signatures), `FinaleFx.angryLook` (supporters furieux).

## Ajouter le son d'un nouvel événement

1. Le son existe déjà (`SoundKind` dans `src/render/audio.ts`) : ajouter une ligne à `EVENT_SOUNDS` dans
   `src/render/arena/events.ts`.

   ```ts
   freeze: 'hail',                                        // toujours le même son
   shield: (e) => (e.broken ? 'heavy' : 'ding'),          // selon l'événement
   death: (e, battle) => (battle.units[e.unit].hero ? ['ko_hero', 'cheer'] : undefined), // plusieurs, ou aucun
   ```

2. Nouveau son : l'ajouter à `SoundKind`, lui donner un synthé de secours dans `Sound.fallback` (`audio.ts`), et
   un emplacement `sfx` dans `src/render/audio.manifest.json` avec sa `category` (`sfx`, `voice`, `ui`) et sa note
   (le fichier viendra plus tard, voir `docs/audio.md`). `npm test` vérifie que chaque son a son emplacement et
   qu'il est joué quelque part.

Le son ne tire jamais `rand()` : variantes et hauteurs viennent du hasard du son (`audioMix.ts`), réamorcé avec la
seed. Ajouter un son ne décale donc aucun tirage visuel. Sons joués hors de `EVENT_SOUNDS` : bandeau d'annonce
(`announcer.ts`), chute d'objets du ciel (`ArenaScene.hearFalls`), badge, huées de victoire des vilains
(`ArenaScene`), cadeaux et cartes de vote (`slotMachine.ts`, `ResultScene.ts`).

## Ajouter la réaction visuelle d'un nouvel événement

Ajouter une entrée à l'objet rendu par `arenaEventFx()` dans `src/render/arena/eventFx.ts`. La clé est le type
de l'événement ; TypeScript donne à `e` le bon type (champs de l'événement) :

```ts
freeze: (e) => {
  const v = view(e.unit);
  v.sprite.setTint(0xb8dcff);               // le sprite de l'unité
  Bricks.hurt(ctx, v, e.x, e.y, false);     // briques d'animation partagées (animations.ts)
  s.comic(e.x, e.y, 'CRAC !', '#ffffff');   // onomatopée
  s.cinema.hitStop();                       // arrêt sur image
  s.crowd.cheer('gnomes', 0.3);             // le public réagit
},
```

Boîte à outils disponible depuis `s` (la scène) :

- `s.fxLayer` (`fx.ts`) : effets dessinés par code d'après le manifeste (`effect`, `beam`, `fuse`, `telegraph`) ;
- `s.juice` (`juice.ts`) : débris, flaques, flèches plantées, objets lâchés ;
- `s.comic`, `s.popup`, `s.effectWord` : textes de bande dessinée ; `s.banner`, `s.toast` : bandeau d'annonce ;
- `s.cinema` (`arena/cinema.ts`) : `hitStop`, `bulletTime`, bandes noires ; `s.director` : gros plans ;
- `s.crowd` (`arena/crowd.ts`) : `cheer`, `wave`, `hitStands`, `burst` ;
- `s.overlays` (`arena/heroOverlays.ts`) : nom, barre de vie, accessoires et couronne des héros ;
- `s.topHud` (`arena/topHud.ts`) : `kick` et `flash` de la jauge de rapport de force ;
- `s.finale` (`arena/finale.ts`) : zone, blizzard, invasion ; `s.unitAnim` (`arena/units.ts`) : coups, lancers, réactions.

Une mécanique de héros (signature) qui demande un état suivi sur plusieurs événements (anticipation puis
déclenchement…) va plutôt dans `SignatureFx` (`signatures.ts`) ; un simple mot sur une upgrade ou un effet, dans
le bloc `upgradeFx` du manifeste, sans code.

## Sans code : le manifeste visuel

Beaucoup de nouveaux visuels ne demandent aucune ligne de TypeScript. Dans `src/render/assets.manifest.json`
(ou dans le thème, `src/render/themes/<id>.json`, clé `manifest`) :

- `effects.<visual>` : rendu d'un effet, d'un projectile ou d'un incident désigné par la clé `visual` des données
  (`kind`, `color`, `size`, `duration`, `word`, `spinSource`, `decal`, `sprite` pour une image PixelLab) ;
- `accessories.<visual>` : accessoire d'upgrade porté par le héros ;
- `upgradeFx` : mot au déclenchement d'une spéciale (`specials`), sur un effet (`effects`), personnage qui
  traverse l'arène le long d'un rayon (`runners`), « BONG ! » de la casserole (`potBong`).

## Règles à respecter

- **Déterminisme** : une vidéo doit se rejouer à l'identique. Dans une réaction à un événement, tirer le hasard
  avec `rand()` (`src/render/random.ts`, réamorcé à chaque tick) ; pour un effet joué plus tard (tween, minuterie),
  tirer ses valeurs tout de suite (`streamFrom(rand())`) ou planifier avec `s.atSim(delai, fn)` (temps de combat).
  Jamais de `Math.random()` dans le rendu du combat.
- **L'ordre des appels compte** : chaque `rand()` décale les tirages suivants ; ajouter un tirage dans une réaction
  existante change la suite du combat à l'image (pas la simulation). Même chose pour l'ordre de création des objets
  Phaser (ordre d'affichage à profondeur égale).
- **Pas d'allocation inutile par image** : ce qui tourne dans `update()` (dessin des unités, HUD) réutilise ses
  objets ; les réactions aux événements, elles, sont ponctuelles.
- **Profondeurs** : sol et corps sous `-400`, unités autour de leur `y`, effets `9000`, interface à partir de
  `UI_DEPTH` (`9900`, `arena/constants.ts`) : au-delà, la caméra de jeu ne zoome pas l'objet.

## Vérifier

`npx tsc --noEmit` et `npm test`, puis le jeu : `?seed=3&scrub=0` rejoue toujours le même combat ;
`?eggs=1` force les gags du public ; `?finale=blizzard|gifts|invasion` force l'événement final ; `?up=heros:upgrade`
équipe un héros à la main.
