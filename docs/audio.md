# Son : musiques et bruitages

Tout le son du jeu est aujourd'hui synthétisé (`src/render/audio.ts`). Chaque son a pourtant déjà un
**emplacement** dans `src/render/audio.manifest.json` : y déclarer un fichier suffit à remplacer le synthé,
sans toucher au code. Un fichier manquant ou illisible laisse le synthé jouer (avertissement dans la console).

## Ajouter un son

1. Déposer le fichier dans `public/audio/` (sous-dossier par thème conseillé : `public/audio/noel/`).
2. L'ajouter à `files` de l'emplacement voulu :

   ```json
   "hit": { "files": ["coups/hit1.mp3", "coups/hit2.mp3"], "volume": 0.8 }
   ```

   Plusieurs fichiers = variantes jouées à tour de rôle (évite l'effet mitraillette sur les coups).
3. `npm test` vérifie que chaque fichier déclaré existe.

La régie liste tous les emplacements (section Mécaniques du jeu, catégories Son) : vert = fichier, jaune = synthé.

## Emplacements

- **Musiques** (`music`) : `combat_chip`, `combat_metal` (boucles de combat, choisies par
  `staging.combatMusic` du manifeste visuel), `music_box` (scénette d'ouverture, coupée net à l'impact),
  `fanfare`, `drumroll` (coupé à la durée de la roulette). `loop` dit si la piste boucle.
- **Bruitages** (`sfx`) : un par `SoundKind` de `audio.ts` (coups, laser, foule, tempête, signatures des
  héros : `swallow`, `spit`, `roll`, `giga`, `transform`, `angry`…). La note de chaque emplacement dit quand il joue.

## Mixage

`mix.master` (volume général), `mix.music`, `mix.sfx`. Le volume de chaque emplacement multiplie celui de son bus.
La touche M coupe le son en jeu. L'enregistrement vidéo capte le bus général : les fichiers y sont inclus.

## Par thème

Un thème (`src/render/themes/<id>.json`) peut surcharger le manifeste audio avec une clé `audio`, comme `manifest`
pour les visuels : seuls les emplacements cités changent.

```json
"audio": { "music": { "combat_metal": { "files": ["noel/riff.mp3"] } } }
```

## Formats

MP3 ou OGG, 44,1 kHz. Musiques : boucles coupées sur le temps (pas de silence en tête ni en queue).
Bruitages : courts (moins de 1 s), sans silence en tête, normalisés vers -3 dB ; le jeu espace déjà
deux sons identiques (table `GAP` de `audio.ts`).

## Ajouter un nouveau son au code

1. Ajouter le nom à `SoundKind` dans `audio.ts`, avec un repli synthétisé dans `play()`.
2. Ajouter l'emplacement dans `audio.manifest.json` (le test `tests/audio.test.ts` le réclame).
3. Le jouer depuis la scène : `sound.play('nom')`, en général dans `ArenaScene.soundFor()` à partir d'un événement du combat.
