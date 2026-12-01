# Son : musiques et bruitages

Tout le son du jeu a un repli synthétisé (`src/render/audio.ts`). Chaque son a son **emplacement** dans
`src/render/audio.manifest.json` : y déclarer un fichier suffit à remplacer le synthé, sans toucher au code.
Un fichier manquant ou illisible laisse le synthé jouer (avertissement dans la console). Le son n'a aucun effet
sur la simulation (`src/sim`) : il ne fait que réagir aux événements du combat.

## Ajouter un son

1. Déposer le fichier dans `public/audio/` (sous-dossier par thème conseillé : `public/audio/noel/`).
2. L'ajouter à `files` de l'emplacement voulu, avec son origine dans `source` :

   ```json
   "hit": { "files": ["coups/hit1.mp3", "coups/hit2.mp3"], "volume": 0.8, "category": "sfx", "pitch": 0.08, "max": 4,
            "source": "Kenney Impact Sounds, CC0", "note": "Coup de mêlée léger." }
   ```

   Plusieurs fichiers = variantes, tirées au hasard du son à chaque lecture (jamais deux fois la même de suite).
3. `npm test` vérifie que chaque fichier déclaré existe.
4. L'écouter dans la page d'écoute (`?mode=sound`, voir plus bas).

La régie liste tous les emplacements (section Mécaniques du jeu, catégories Son) : vert = fichier, jaune = synthé.

## Champs d'un emplacement

| Champ | Défaut | Rôle |
|---|---|---|
| `files` | `[]` | Fichiers (relatifs à `public/audio/`) ; vide = synthé. |
| `volume` | `1` | Volume de l'emplacement (multiplie celui de son bus), 0 à 4. |
| `category` | `music` (section `music`), `sfx` (section `sfx`) | Bus de mixage : `music`, `sfx`, `voice`, `ui`. |
| `pitch` | `0` (musiques), `0.05` (bruitages) | Variation de hauteur : vitesse de lecture tirée dans [1 − pitch, 1 + pitch]. Le synthé varie aussi. |
| `max` | `3` | Lectures simultanées de ce son au plus (1 à 8). |
| `source` | `""` | Origine et licence des fichiers (texte libre), affichée dans la page d'écoute. |
| `note` | `""` | Quand le son joue. |
| `loop` | `true` | Musiques seulement : la piste boucle. |

## Catégories et emplacements

- **Musiques** (`music`) : `combat_chip`, `combat_metal` (boucles de combat, choisies par
  `staging.combatMusic` du manifeste visuel), `music_box` (scénette d'ouverture, coupée net à l'impact).
- **Interface et jingles** (`ui`) : `fanfare`, `drumroll` (section `music` du manifeste, mais jingles : pas de
  ducking), `beep`, `gong`, `tick`, `ding`, `announce` (bandeau d'annonce), `badge_in` (badge du type de vidéo),
  `vote_pop` (carte de vote qui apparaît), `gift_open` (cadeau qui s'ouvre sur un héros).
- **Voix et cris** (`voice`) : `cry_elf` (cri aigu d'une troupe lutin qui tombe, provisoire), `cry_villain` (cri
  grave d'une troupe vilain), `ko_hero` (K.O. d'un héros, avec l'acclamation de la foule).
- **Bruitages** (`sfx`) : coups (`hit`, `heavy`, `arrow`, `arrow_hit`), laser, foule (`cheer`, `ooh`, `boo`,
  `angry`), tempête (`wind`, `hail`), chutes du ciel (`meteor_fall`), signatures des héros (`swallow`, `spit`, `roll`,
  `giga`, `transform`, `bat_swing`), préparation d'un talent caché (`talent_charge`)… La note de chaque emplacement
  dit quand il joue ; `src/render/arena/events.ts` (table `EVENT_SOUNDS`) dit sur quel événement.

## Mixage

- `mix.master` (volume général), puis un bus par catégorie : `mix.music`, `mix.sfx`, `mix.voice`, `mix.ui`.
  Le volume de chaque emplacement multiplie celui de son bus.
- **Régie, section SON** : curseurs des cinq volumes, gardés dans ce navigateur (`localStorage`) ; l'aperçu les
  prend aussitôt. Ils valent aussi pour les enregistrements faits depuis ce navigateur. « Volumes du manifeste »
  revient aux valeurs du fichier.
- **Intention (Clément, 01/12/2026)** : ensemble léger. La musique est un petit thème de fond qui ne passe jamais
  devant (fichier normalisé vers −18 LUFS, bus musique 0,18, soit ~9 dB sous les bruitages) ; les bruitages restent
  doux (bus 0,6, voix et interface 0,7), jamais « plein pot ».
- **Ducking** : la musique baisse de `mix.duck` dB (−6 par défaut), avec des rampes douces, pendant le bandeau
  d'annonce, les répliques (face-à-face, scénette d'ouverture) et la révélation du vote.
- **Plafonds** (`VoiceLimiter`, `src/render/audioMix.ts`) : au plus **8 bruitages** en même temps (les musiques et
  jingles lancés par `startMusic`, `musicBox`, `fanfare`, `drumroll` n'y comptent pas), au plus `max` par clé, et
  un écart minimal entre deux sons identiques (table `GAP` de `audio.ts`). Les cris partagent un écart : un cri
  toutes les 0,5 s au plus, lutins et vilains confondus. Quand tout est plein, un son `voice` ou `ui` coupe le plus
  vieux bruitage ordinaire ; un bruitage ordinaire, lui, ne part pas.
- **Variété reproductible** : variante et hauteur sont tirées d'un hasard du son à part (`soundRng`), réamorcé avec
  la seed au début de chaque combat. Il ne touche pas au hasard des images (`random.ts`) : ajouter un son ne change
  aucune image. Un épisode réenregistré sonne pareil.
- La touche M coupe le son en jeu. L'enregistrement vidéo capte le bus général (`sound.track`) : fichiers, synthés
  et tous les bus y sont inclus.
- Scénette d'ouverture : la boîte à musique est coupée net à l'impact, puis `staging.hook.silenceMs` (2 s) de
  silence avant le dézoom et la musique de combat.

## Page d'écoute

`?mode=sound` (thème de l'URL : `?mode=sound&theme=base`) liste tous les emplacements, groupés par catégorie :
un bouton par fichier, un bouton « synthé » pour le repli, la note, la source, le volume, la hauteur et le
plafond. La case « à remplacer » est gardée dans ce navigateur ; « Exporter la liste » copie le JSON dans le
presse-papiers (sinon le télécharge). Toucher l'écran une fois pour activer le son.

## Par thème

Un thème (`src/render/themes/<id>.json`) peut surcharger le manifeste audio avec une clé `audio`, comme `manifest`
pour les visuels : seuls les emplacements cités changent.

```json
"audio": { "music": { "combat_metal": { "files": ["noel/riff.mp3"], "source": "…" } } }
```

## Formats

MP3 ou OGG, 44,1 kHz. Musiques : boucles coupées sur le temps (pas de silence en tête ni en queue).
Bruitages : courts (moins de 1 s), sans silence en tête, normalisés vers -3 dB.

## Ajouter un nouveau son au code

1. Ajouter le nom à `SoundKind` dans `audio.ts`, avec un repli synthétisé dans `fallback()` (et un écart dans `GAP`
   si le son peut se répéter vite).
2. Ajouter l'emplacement dans `audio.manifest.json`, avec sa `category` et sa `note` (le test `tests/audio.test.ts`
   le réclame).
3. Le jouer depuis le rendu : `sound.play('nom')`, en général dans `EVENT_SOUNDS` (`src/render/arena/events.ts`) à
   partir d'un événement du combat. Le test refuse un son qui n'est joué nulle part.

## Bibliothèque de sons : d'où viennent les fichiers

Les fichiers de `public/audio/` ne s'éditent pas à la main : des scripts les produisent et remplissent
`files` et `source` du manifeste (via `scripts/audio/library.json`). Origines et licences : `CREDITS.md`.

- `npm run audio:sfxr` : génère tous les bruitages rétro avec jsfxr à partir de `scripts/audio/presets.json`
  (seed fixe : deux lancements donnent les mêmes fichiers), bruts dans `assets-src/audio/sfxr/` (non versionné),
  MP3 mono normalisés dans `public/audio/sfx/<clé>_<n>.mp3`.
- `npm run audio:fetch` : importe les packs Kenney (CC0). Kenney n'a pas de lien direct : télécharger chaque zip
  à la main depuis sa page (bouton « Download ») et le déposer tel quel dans `assets-src/audio/a-trier/` ; le
  script les reconnaît à leur nom, les dézippe dans `assets-src/audio/<pack>/` et vérifie la licence CC0. S'il
  en manque, il liste les pages à ouvrir.
- `npm run audio:build` : convertit les sons choisis dans `scripts/audio/selection.json` (clé → fichiers d'un
  pack) ; la clé quitte alors jsfxr, et les MP3 jsfxr devenus inutiles sont supprimés.

Règle d'économie : aucun fichier dans `public/audio/` sans clé dans le manifeste, aucun son inutilisé.
