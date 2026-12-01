# Crédits

## Sons

### Bruitages générés (dans le dépôt)

- Tous les fichiers de `public/audio/sfx/` sont **générés** avec [jsfxr](https://github.com/chr15m/jsfxr)
  (port JavaScript de sfxr, licence **Unlicense** / domaine public), par `npm run audio:sfxr` à partir de
  `scripts/audio/presets.json` (seed fixe, sortie reproductible). Ces bruitages sont libres de droits :
  aucune attribution requise, réutilisation et modification libres.
- La liste des fichiers par emplacement et leur origine est dans `scripts/audio/library.json`.

### Packs prévus — pas encore importés : réseau bloqué

Packs [Kenney](https://kenney.nl), licence **CC0 1.0** (domaine public), à importer avec
zips téléchargés à la main dans `assets-src/audio/a-trier/`, puis `npm run audio:fetch` et `npm run audio:build` (la licence de chaque pack est vérifiée à l'import) :

| Pack | URL | Licence | État |
| --- | --- | --- | --- |
| RPG Audio | https://kenney.nl/assets/rpg-audio | CC0 | pas encore importé : réseau bloqué |
| Impact Sounds | https://kenney.nl/assets/impact-sounds | CC0 | pas encore importé : réseau bloqué |
| Casino Audio | https://kenney.nl/assets/casino-audio | CC0 | pas encore importé : réseau bloqué |
| Music Jingles | https://kenney.nl/assets/music-jingles | CC0 | pas encore importé : réseau bloqué |
| Interface Sounds | https://kenney.nl/assets/interface-sounds | CC0 | pas encore importé : réseau bloqué |

Le CC0 n'impose pas d'attribution ; on crédite Kenney par courtoisie une fois les sons intégrés.

### Musiques

- Musique de combat « christmas arena » (`public/audio/music/christmas_arena.mp3`) : composée et fournie par Clément, droits du projet.
- Autres musiques (boîte à musique, fanfare, roulement) : synthétisées dans le code du jeu (`src/render/audio.ts`, Web Audio).
