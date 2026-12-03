# Crédits

## Sons

### Bruitages Kenney (importés)

Packs [Kenney](https://kenney.nl), licence **CC0 1.0** (domaine public, aucune attribution requise ; on crédite
Kenney par courtoisie). Zips téléchargés à la main dans `assets-src/audio/a-trier/`, dézippés et licence vérifiée par
`npm run audio:fetch` (`assets-src/audio/<pack>/License.txt`, non versionné), puis convertis en MP3 mono
(`public/audio/sfx/<clé>_<n>.mp3`) par `npm run audio:build` selon `scripts/audio/selection.json`.

| Pack | URL | Licence | Clés du manifeste |
| --- | --- | --- | --- |
| Impact Sounds | https://kenney.nl/assets/impact-sounds | CC0 | `hit`, `heavy`, `arrow_hit`, `land`, `bonk`, `hail`, `gong` |
| RPG Audio | https://kenney.nl/assets/rpg-audio | CC0 | `whoosh`, `arrow`, `bat_swing` |
| Interface Sounds | https://kenney.nl/assets/interface-sounds | CC0 | `beep`, `ding`, `tick`, `vote_pop`, `badge_in` |
| Casino Audio | https://kenney.nl/assets/casino-audio | CC0 | `gift_open` |
| Music Jingles | https://kenney.nl/assets/music-jingles | CC0 | `announce`, `giga` |

Le fichier source exact de chaque variante (et le filtre ou la transposition appliqués) est dans le champ `source`
de l'emplacement (`src/render/audio.manifest.json`) et dans `scripts/audio/library.json`.

### Bruitages générés (dans le dépôt)

- Les autres fichiers de `public/audio/sfx/` sont **générés** avec [jsfxr](https://github.com/chr15m/jsfxr)
  (port JavaScript de sfxr, licence **Unlicense** / domaine public), par `npm run audio:sfxr` à partir de
  `scripts/audio/presets.json` (seed fixe, sortie reproductible) : `explosion`, `laserCharge`, `laser`, `cheer`,
  `ooh`, `boo`, `angry`, `splat`, `wind`, `swallow`, `spit`, `roll`, `transform`, `ko_hero`, `talent_charge`,
  `meteor_fall`. Ces bruitages sont libres de droits : aucune attribution requise, réutilisation et modification
  libres.
- La liste des fichiers par emplacement et leur origine est dans `scripts/audio/library.json`.

### Cris des créatures

- Cris des lutins et des vilains (`public/audio/voice/cry_elf_*.mp3`, `cry_villain_*.mp3`) : création de Clément
  (01/12/2026), droits du projet. Original : `scripts/audio/sources/sfx-minions.mp3`, transposé par
  `npm run audio:voices` (`scripts/audio/voices.json`).

### Musiques

- Musique de combat « music fond 2 » (`public/audio/music/combat_fond.mp3`, 03/12/2026, remplace « christmas arena ») : composée et fournie par Clément, droits du projet.
- Thèmes de victoire des lutins et des vilains (`public/audio/music/victoire_lutins.mp3`, `victoire_vilains.mp3`, 03/12/2026) : composés et fournis par Clément, droits du projet.
- Autres musiques (boîte à musique, fanfare, roulement) : synthétisées dans le code du jeu (`src/render/audio.ts`, Web Audio).
  Les packs Kenney n'ont servi que pour des bruitages et deux courts jingles (`announce`, `giga`).
