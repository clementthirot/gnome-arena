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
  `staging.combatMusic` du manifeste visuel), `music_box` (scénette d'ouverture, coupée net à l'impact),
  `victory_gnomes` / `victory_goblins` (thèmes de victoire de Clément, celui du camp gagnant).
- **Fin de combat** : au dernier K.O., la musique de combat descend à 35 % en 0,5 s (elle passe sous la foule
  pendant le ralenti) ; avec le bandeau « VICTOIRE DES … », le thème du gagnant monte en 2 s (volume 0,5, musique
  d'accompagnement) pendant que la musique de combat s'éteint en 2,5 s (`Sound.victory`, `Sound.fadeMusic`). Match
  nul : la musique de combat s'éteint en 2 s.
- **Interface et jingles** (`ui`) : `fanfare`, `drumroll` (section `music` du manifeste, mais jingles : pas de
  ducking), `beep`, `gong`, `tick`, `ding`, `announce` (bandeau d'annonce), `badge_in` (badge du type de vidéo),
  `vote_pop` (carte de vote qui apparaît), `gift_open` (cadeau qui s'ouvre sur un héros).
- **Voix et cris** (`voice`) : `cry_elf` (cri aigu d'une troupe lutin qui tombe), `cry_villain` (cri plus grave
  d'une troupe vilain), tous deux tirés des cris enregistrés par Clément (voir « Cris des créatures » plus bas) ;
  `ko_hero` (K.O. d'un héros, avec l'acclamation de la foule).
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
- **Intention (Clément, 01/12/2026, mise à jour)** : la musique est présente en fond, en continu (le thème porte
  l'ambiance) ; les coups sont légers, au niveau de la musique ou en dessous ; les moments forts (explosion, K.O.,
  gong, annonces) passent un peu au-dessus. Premier réglage (bus musique 0,18) : la musique se noyait, ~19 dB sous
  le tapis de coups.
- **Valeurs** : `master` 0,5 ; `music` 1 (le fichier, normalisé vers −18,7 LUFS, sort donc à ~−25 LUFS) ; `sfx` 0,6 ;
  `voice` 0,7 ; `ui` 0,7 ; `duck` −6. Volumes d'emplacement du tapis de mêlée : `hit` 0,6, `heavy` 0,5, `arrow`
  0,4, `arrow_hit` 0,45, `land` 0,4, `whoosh` 0,55, `hail` 0,45 ; plafonds `hit`, `arrow`, `hail` 3, `land` 2.
  Moments forts relevés : `explosion` 1,4, `ko_hero` 1,2, `gong` 1,6. Sons Kenney courts relevés pour garder la
  sonie des jsfxr remplacés (voir « Sons Kenney ») : `bonk` 1,6, `ding` 1,5, `gift_open` 1,8, `tick` 1,2, `beep` 1,1.
- **Mesure** (rendu hors ligne de combats réels, seeds 3, 7, 12, 21, 40 : événements de la simulation passés par
  `EVENT_SOUNDS` et le limiteur de voix du jeu, soit ~21 à 25 bruitages lancés par seconde, mixés aux gains
  effectifs bus × emplacement × général, loudness EBU R128) :

  | | Musique seule | Bruitages seuls (court terme, médiane) | Musique − bruitages | Mix | Pic du mix |
  |---|---|---|---|---|---|
  | Avant (`music` 0,18, emplacements à 1) | −40,4 LUFS | −21,1 LUFS | −19,4 dB | −21,3 LUFS | −7,4 dBFS |
  | Après | −25,5 LUFS | −26,3 LUFS | +0,4 à +0,8 dB | −22,7 LUFS | −7,0 à −8,8 dBFS |

  Un son isolé, en sonie momentanée (400 ms) face à la musique (−25,5) : coup léger −39, gros coup −36, flèche
  −41 ; explosion et K.O. −23,5 (+2 dB), gong −22 (+3,5 dB) ; bandeau d'annonce −26,4, mais la musique baisse
  alors de 6 dB. Le niveau général reste celui d'avant (−22 à −23 LUFS), avec 7 dB de marge avant saturation.
- Le curseur Musiques de la régie va maintenant jusqu'à 200 % comme les autres bus. Un réglage gardé dans un
  navigateur (`localStorage`) passe avant le manifeste : « Volumes du manifeste » pour reprendre ces valeurs.
- Le synthé de repli de la musique (`combat_chip`, `combat_metal`) ne joue que si le fichier manque ou a échoué :
  un combat lancé avant la fin du décodage (`skipIntro`, `seek`) attend le fichier au lieu de lancer le synthé.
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

## Musiques de Clément (`npm run audio:music`)

Déposer le morceau dans `scripts/audio/sources/` sous le nom attendu, puis lancer `npm run audio:music` (ffmpeg
requis : à faire dans le cloud, le PC de Clément n'en a pas) :

| Source | Fichier produit | Emplacements |
| --- | --- | --- |
| `musique-combat.mp3` | `public/audio/music/combat_fond.mp3` | `combat_chip`, `combat_metal` |
| `musique-victoire-lutins.mp3` | `public/audio/music/victoire_lutins.mp3` | `victory_gnomes` |
| `musique-victoire-vilains.mp3` | `public/audio/music/victoire_vilains.mp3` | `victory_goblins` |

(.wav, .ogg, .m4a ou .flac marchent aussi.) Le script prépare chaque morceau comme la première musique de combat :
stéréo 44,1 kHz, MP3 160 kb/s sans métadonnées ni pochette, silences de tête et de queue coupés, fondus de 10 et
40 ms contre les clics, sonie intégrée ramenée à −18,7 LUFS par un gain linéaire (crête vraie ≤ −2 dBTP), puis
écrit le chemin et la source dans `audio.manifest.json`. Le niveau étant celui de la première musique, l'équilibre
du mix (plus bas) ne bouge pas. Musique de combat actuelle : « music fond 2 » (03/12/2026, 177 s, −15,4 LUFS à
l'origine, gain −2,9 dB), jouée au volume 0,7 (−3 dB) depuis le 03/12/2026 : Clément la trouvait trop forte.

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
  pack) ; la clé quitte alors jsfxr, et les MP3 jsfxr devenus inutiles sont supprimés. Par clé : `gainDb`
  (correction de niveau), `filter` (filtres ffmpeg, ex. `highpass=f=150,lowpass=f=4000`), `semitones`
  (transposition fixe en varispeed : hauteur et durée changent ensemble), `maxDuration`, `why` (raison du choix,
  pour mémoire). `npm run audio:sfxr` saute ensuite ces clés (leur source commence par « Kenney »).
- Le pic de la conversion (`convert.ts`) est relu en flottant (astats) quand volumedetect, qui passe par du 16 bits,
  le voit à 0 dBFS : les .ogg Kenney montent jusqu'à +3 dBFS une fois mixés en mono, et dépassaient sinon le plafond
  de −3 dB. Deux sources jsfxr étaient dans ce cas : `explosion_1` (−0,4 dB) et `splat_1` (−1,5 dB) ont baissé
  d'autant à la régénération.
- `npm run audio:voices` : cris des créatures à partir des enregistrements de Clément (voir ci-dessous).

### Cris des créatures (`npm run audio:voices`)

Source : `scripts/audio/sources/sfx-minions.mp3` (création de Clément, 01/12/2026, droits du projet ; versionné,
c'est l'original), six petits cris séparés par du silence. `scripts/audio/voices.json` donne les segments de
chaque cri (repérés au silencedetect à −70 dB, avec un peu de marge pour garder attaques et queues) et, par clé,
les cris à prendre et la transposition. `scripts/audio/voices.ts` découpe, transpose, puis convertit comme les
autres bruitages (`convert.ts` : mono, moyenne pondérée −20 dB, pic −3 dB, micro-fondus) vers
`public/audio/voice/<clé>_<n>.mp3`, et met à jour `library.json` et le manifeste. Sortie reproductible.

- `cry_elf` : **+7 demi-tons** en varispeed (rééchantillonnage : hauteur, timbre et durée changent ensemble, sans
  artefact ; le cri est 1,5 fois plus court, plus vif). f0 ~340 Hz, centroïde spectral moyen ~2,6 kHz (original
  ~225 Hz et ~1,7 kHz). +5/+6 restaient proches de la voix d'origine ; à +8, les cris les plus brillants passent
  3,5 kHz de centroïde, la zone qui pique sur un haut-parleur de téléphone ; le chipmunk est vers +12.
- `cry_villain` : **−3 demi-tons** en varispeed (cri 1,19 fois plus long, le plus long fait 1,04 s). f0 ~190 Hz,
  centroïde ~1,45 kHz : un peu plus grave que les gobelins d'origine, encore mignon (plus bas, ça devient monstre).
- `method: "rubberband"` dans `voices.json` transpose sans changer la durée (filtre rubberband de ffmpeg), au prix
  d'un léger flou sur des sons aussi courts.
- Les six cris servent aux deux camps (variantes tirées au hasard, `pitch` 0,04 en plus). `ko_hero` et `angry`
  restent en jsfxr : ces deux sons servent aux deux camps (un cri de lutin ou de vilain désignerait un camp), et
  réentendre un cri de mort quand un supporter entre dans l'arène brouillerait la lecture.
- `npm run audio:sfxr` saute ces clés (leur source ne commence plus par « jsfxr ») ; leurs presets jsfxr restent
  dans `presets.json` mais ne servent plus.

Règle d'économie : aucun fichier dans `public/audio/` sans clé dans le manifeste, aucun son inutilisé.

## Sons Kenney (`scripts/audio/selection.json`)

Choisis sans écoute, sur mesures (ffmpeg + numpy, scripts jetables) : durée, pic, sonie pondérée K, enveloppe
(attaque, chute à −20 dB), centroïde spectral, énergie par bande et part au-dessus de 300 Hz (ce qu'un haut-parleur
de téléphone restitue). Familles visées : chocs mats et feutrés (neige, bois, coup de poing étouffé) pour les coups ;
froissements de tissu pour les élans ; clochettes, verre et petits bips pour l'interface ; jingles 8 bits (même
famille que la musique chiptune de Clément) pour les annonces. Aucun son retenu ne dépasse 2,6 kHz de centroïde
moyen (sauf le papier de `gift_open`, ~3,3 kHz après passe-bas 4 kHz).

| Clé | Source (Kenney) | Réglages | Pourquoi |
|---|---|---|---|
| `hit` | impact-sounds `impactGeneric_light_000/002/003/004` | passe-haut 150 Hz, ≤ 0,16 s, +2 dB, volume 0,6 | toc mat de 60-90 ms, corps 300-1200 Hz (audible sur téléphone), 4 variantes proches : tient 20 lectures/s |
| `heavy` | impact-sounds `impactPunch_medium_000/001/003/004` | +2 demi-tons, passe-haut 150 Hz, ≤ 0,28 s | coup de poing étouffé, plus grave et plus long que `hit` |
| `arrow_hit` | impact-sounds `impactWood_light_000/002/004` | +3 demi-tons, passe-haut 150 Hz, +1 dB | petit toc de bois sec, distinct du coup de mêlée |
| `land` | impact-sounds `footstep_snow_000…003` | passe-haut 120, passe-bas 6000, −1,3 dB | atterrissage dans la neige |
| `bonk` | impact-sounds `impactWood_medium_002/003` | +7 demi-tons, +3 dB, volume 1,6 | bois creux aigu : bonk de dessin animé |
| `hail` | impact-sounds `impactGlass_light_000/002/003/004` | passe-bas 5 kHz, ≤ 0,11 s, −5,5 dB | tintement de glaçon |
| `gong` | impact-sounds `impactBell_heavy_000` | ≤ 1,4 s, +2 dB, volume 1,6 | grosse cloche de Noël (corps 300-600 Hz, bien restitué sur téléphone, à l'inverse du gong jsfxr à 220 Hz) |
| `whoosh` | rpg-audio `cloth1`, `cloth3` | passe-haut 200, ≤ 0,5 s, +2 dB, volume 0,55 | froissement doux, beaucoup moins brillant que le souffle jsfxr |
| `arrow` | rpg-audio `cloth2`, `cloth4` | passe-haut 250, passe-bas 4000, ≤ 0,2 s | lancer léger (le jsfxr était à 3,6 kHz de centroïde, joué très souvent) |
| `bat_swing` | rpg-audio `cloth1`, `cloth3` | −3 demi-tons, passe-haut 150, ≤ 0,35 s, −4 dB | même famille que `whoosh`, plus grave et ample |
| `beep` | interface-sounds `glass_002` | −5 demi-tons (~1,5 kHz), +4 dB, volume 1,1 | clochette du compte à rebours, avant la grosse cloche |
| `ding` | interface-sounds `glass_001`, `glass_003` | +5 dB, volume 1,5 | tintement pur ~1,9 kHz |
| `tick` | interface-sounds `click_002`, `click_003` | +4 dB, volume 1,2 | clic de 10 ms : cran de machine à sous, jamais fatigant |
| `vote_pop` | interface-sounds `drop_002`, `drop_003` | −2,5 dB | bloup rond ~750-850 Hz |
| `badge_in` | interface-sounds `maximize_007` | +4 dB | petit bip montant |
| `gift_open` | casino-audio `cards-pack-open-1/2` | passe-haut 300, passe-bas 4000, volume 1,8 | papier qui se déchire ; joue avec `ding` ou `cheer`, volontairement en retrait (−3,7 dB face au jsfxr) |
| `announce` | music-jingles `jingles_NES09` | passe-bas 3,5 kHz, +1,5 dB | quinte montante 8 bits (0,33 s) |
| `giga` | music-jingles `jingles_NES12` | passe-bas 3,5 kHz | gamme par tons montante 8 bits : power-up |

Restent en jsfxr, faute d'équivalent dans les cinq packs : foules (`cheer`, `ooh`, `boo`, `angry`, `ko_hero`),
`explosion`, `laser`, `laserCharge`, `wind`, `splat`, `swallow`, `spit`, `roll`, `transform`, `talent_charge`,
`meteor_fall`. `fanfare` et `drumroll` restent synthétisés : les jingles Kenney font 0,3 à 1,8 s, aucun n'est une
fanfare montante qui tient le titre ; `drumroll` n'est joué que par la page d'écoute.

**Équilibre** : `gainDb` et volumes visent la même sonie momentanée (400 ms, pondération K) que le jsfxr remplacé ;
quand le plafond de pic (−3 dB) bridait le gain (sons courts et pointus), le volume de l'emplacement compense.
Tapis de coups simulé (30 s, ~19 bruitages/s, mêmes gaps et plafonds que le jeu, 4 seeds) : −0,4 à −0,5 dB face aux
jsfxr (−0,5 dB au-dessus de 300 Hz), donc toujours au niveau de la musique ou juste en dessous ; pic du tapis +3 dB
(transitoires réels plus nets que le synthé), la marge de 7 dB du mix reste suffisante.

