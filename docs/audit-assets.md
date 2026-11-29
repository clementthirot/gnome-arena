# Audit des assets

Généré par `npm run audit -- --write` (scripts/assets-audit.ts) le 2026-11-29.
Rien n'est supprimé automatiquement : chaque ligne attend la validation de Clément (règle « économie d'assets », docs/charte.md).

162 fichiers dans public/, 6 sans référence, 10 groupes de doublons exacts.

## Sans référence (candidats à la suppression ou à l'archivage)

- [ ] `public/sprites/fx/impact.png` (2 Ko)
- [ ] `public/sprites/themes/noel/arena/gingerbread_house.png` (3 Ko)
- [ ] `public/sprites/themes/noel/arena/ground_slush.png` (7 Ko)
- [ ] `public/sprites/themes/noel/arena/ground_snow_light.png` (9 Ko)
- [ ] `public/sprites/themes/noel/arena/stands.png` (1 Ko)
- [ ] `public/sprites/themes/noel/fx/trap_bauble.png` (1 Ko)

## Réserve de l'outil sprites (non chargée par le jeu, gardée)

27 fichiers dans public/sprites/generated/ : sheets de remplacement fabriquées par `npm run sprites -- generate`.

## Doublons exacts (même contenu)

Voulus pour la plupart : une copie par clé de sprite, pour pouvoir en remplacer une seule plus tard (docs/sprites.md).
À valider : les fusionner en une seule image référencée par plusieurs clés économiserait des fichiers, pas des générations.

- `sprites/gnome_archer.directions.json` = `sprites/gnome_charger.directions.json` = `sprites/gnome_mage.directions.json` = `sprites/gnome_melee.directions.json`
- `sprites/gnome_archer.png` = `sprites/gnome_charger.png` = `sprites/gnome_mage.png` = `sprites/gnome_melee.png`
- `sprites/goblin_archer.directions.json` = `sprites/goblin_charger.directions.json` = `sprites/goblin_melee.directions.json` = `sprites/goblin_shaman.directions.json` = `sprites/hero_grok.directions.json` = `sprites/hero_morva.directions.json` = `sprites/hero_snik.directions.json`
- `sprites/goblin_archer.png` = `sprites/goblin_charger.png` = `sprites/goblin_melee.png` = `sprites/goblin_shaman.png` = `sprites/hero_grok.png` = `sprites/hero_morva.png` = `sprites/hero_snik.png`
- `sprites/hero_bob.directions.json` = `sprites/hero_gertrude.directions.json` = `sprites/hero_kevin.directions.json`
- `sprites/hero_bob.png` = `sprites/hero_gertrude.png` = `sprites/hero_kevin.png`
- `sprites/themes/noel/gnome_charger.directions.json` = `sprites/themes/noel/gnome_mage.directions.json` = `sprites/themes/noel/gnome_melee.directions.json`
- `sprites/themes/noel/gnome_charger.png` = `sprites/themes/noel/gnome_mage.png` = `sprites/themes/noel/gnome_melee.png`
- `sprites/themes/noel/goblin_charger.directions.json` = `sprites/themes/noel/goblin_melee.directions.json` = `sprites/themes/noel/goblin_shaman.directions.json`
- `sprites/themes/noel/goblin_charger.png` = `sprites/themes/noel/goblin_melee.png` = `sprites/themes/noel/goblin_shaman.png`

## Incohérences relevées à l'écran (captures du 29/11, seed 7, thème Noël)

Écrans contrôlés : hook (scénette), combat, fin (rideau « le meilleur et le pire »), cadeaux, carte de vote.

| Écran | Constat | État |
| --- | --- | --- |
| Tous | Deux polices (Press Start 2P dans la vidéo, système dans la régie) ; texte lissé | Corrigé : Pixelify Sans seule, rendue nette (charte) |
| Combat | Jauge verticale à gauche + annonces à deux endroits (carton bas, « toast » haut) + bulles des héros et du DJ | Corrigé : jauge en haut, bandeau unique dessous, plus de bulles en combat |
| Combat | Cris de capacités (« ROULADE ! », « SAC ! ») au-dessus des unités | Corrigé : actions courantes sans texte ; sorts des mini-boss dans le bandeau |
| Combat | Corps sombres et transparents qui se confondent avec la mêlée | Corrigé : silhouettes grisées |
| Fin, vote | Bas de l'écran (sous la légende des réseaux) vide | Corrigé : gradins en décor |
| Tous | Trois familles de cadres : carte 9-slice (art.menu.card), aplats unis `textBacking` avec contour, bulles blanches arrondies | À trancher : la charte garde la carte 9-slice pour tout cadre d'information, l'aplat pour les étiquettes de nom, la bulle pour les répliques |
| Tous | Deux échelles d'art : arène et unités à 4 px écran par pixel, cadres et cartes PixelLab à 1,5 | À trancher : refaire les cadres à l'échelle 4 coûterait des générations ; la charte l'exige pour tout nouvel asset |
| Thème de base | `public/sprites/ui/plaque*.png`, `slot_frame.png` ne servent qu'au thème de base | Gardés tant que le thème de base existe |
