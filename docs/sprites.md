# Lot 3 — Intégrer les sprites générés

Le moteur ne connaît que des **clés visuelles** (`gnome_melee`, `hero_bob`, `acc_goggles`…).
Remplacer un sprite = déposer `public/sprites/<clé>.png` puis lancer :

```bash
npm run sprites -- check     # vérifie dimensions, découpage, animations, noms de fichiers
npm run sprites -- import    # écrit le manifeste (src/render/assets.manifest.json)
```

Aucun code à toucher. Tes fichiers passent avant les sheets de remplacement de
`public/sprites/generated/` (produites par `npm run sprites -- generate` à partir des silhouettes,
dans le même format que les vraies). Une exportation Aseprite `<clé>.json` (« Horizontal strip »,
avec des tags `idle`, `walk`, `attack`, `death`) posée à côté du PNG fixe le découpage et les animations ;
sans elle, les images sont supposées carrées et dans l'ordre standard ci-dessous.

Si une image manque ou ne se lit pas, le jeu affiche la silhouette de secours (`placeholder` de
l'entrée) et le signale dans la console, au lieu de planter.

## Ce qu'il faut générer

| Clé | Quoi | Taille de cellule | Animations |
| --- | --- | --- | --- |
| `gnome_melee`, `gnome_archer`, `gnome_charger` | troupes gnomes | 16 × 16 | idle, walk, attack, death |
| `goblin_melee`, `goblin_archer`, `goblin_charger` | troupes gobelins | 16 × 16 | idle, walk, attack, death |
| `hero_bob`, `hero_kevin`, `hero_gertrude` | héros gnomes | 32 × 32 | idle, walk, attack, death |
| `hero_grok`, `hero_snik`, `hero_morva` | héros gobelins | 32 × 32 | idle, walk, attack, death |
| `acc_goggles`, `acc_sword`, `acc_grenades`, `acc_glue`, `acc_chicken`, `acc_pot` | accessoires d'upgrade, séparés du personnage | ~12 × 12 | aucune |

Nouveaux emplacements (novembre 2026), tous avec un dessin de secours tant qu'aucune image n'est fournie :

| Clé (section du manifeste) | Quoi | État |
| --- | --- | --- |
| `acc_pie`, `acc_umbrella`, `acc_whistle` (`accessories`) | tarte à la crème, parapluie à foudre, sifflet à supporters | placeholder PixelLab dans `sprites/generated/` |
| `boss_crown` (`overlays`) | couronne du mini-boss (3 upgrades et plus) | placeholder PixelLab |
| `boss_aura` (`overlays`) | aura du mini-boss | dessin par code |
| `gag_tophat`, `gag_helmet`, `gag_umbrella`, `gag_flower`, `gag_viking`, `gag_propeller`, `gag_duck` (`overlays`) | accessoires du spectateur récurrent (un par épisode) | dessin par code |
| `fx_crowd_burst` (`overlays`) | éclats du public qui explose | dessin par code |
| `giant_chicken` (`accessories`) | la poule géante (incident désactivé par défaut) | dessin par code |
| `ui_slot_frame` (`staging.reveal.slot.url`) | cadre de la machine à sous | dessin par code |

Pour une image : `"type": "image", "url": "sprites/...png", "size": <hauteur en px monde>` en gardant `placeholder` en secours.

Règles communes, pour que la nuée reste lisible sur téléphone :

- pixel art 16 bits, fond transparent, **personnage tourné vers la droite** (le moteur retourne l'image) ;
- contour sombre d'un pixel ; les héros ont en plus un léger contour clair ;
- silhouettes distinctes par camp (gnomes ronds à bonnet, gobelins pointus à oreilles), pas seulement des couleurs ;
- une sprite sheet par clé, toutes les images sur **une seule ligne**, dans l'ordre : idle, walk, attack, death.

## Prompts de départ (PixelLab / Retro Diffusion)

- Troupe : `16x16 pixel art garden gnome soldier, red pointy hat, white beard, blue tunic, holding a small sword, side view facing right, 16-bit SNES style, transparent background, dark 1px outline`
- Archer gnome : idem avec `holding a short bow, green hat`.
- Gobelin : `16x16 pixel art goblin warrior, green skin, big pointy ears, brown loincloth, rusty dagger, side view facing right, 16-bit, transparent background, dark 1px outline`
- Héros : passer en `32x32`, ajouter le trait d'archétype (`brave stance, golden helmet` pour Bob, `nervous, purple hat, glasses` pour Kevin…).
- Animations : générer `walk cycle 4 frames`, `attack 3 frames`, `death 4 frames` à partir de l'image de base pour garder le même personnage.
- Accessoires : `12x12 pixel art laser goggles, red lenses, transparent background, side view` — sans personnage, ils sont superposés par le moteur.

Retouche dans Aseprite : vérifier que chaque cellule fait exactement la taille prévue et que les pieds sont au même endroit d'une image à l'autre.

## Entrée de manifeste (écrite par `npm run sprites -- import`)

```json
"gnome_melee": {
  "type": "spritesheet",
  "url": "sprites/gnome_melee.png",
  "frameWidth": 16, "frameHeight": 16,
  "size": 16,
  "animations": {
    "idle":   { "frames": [0, 1],       "fps": 4 },
    "walk":   { "frames": [2, 3, 4, 5], "fps": 10 },
    "attack": { "frames": [6, 7, 8],    "fps": 14 },
    "death":  { "frames": [9, 10, 11, 12], "fps": 10 }
  }
}
```

`size` est la hauteur affichée en px monde (×4 à l'écran) : 16 pour une troupe, 24 à 32 pour un héros.
Les briques d'animation (fente, flash, chute…) restent actives par-dessus ; on peut les couper par entrée avec `"bricks": { "death": "fade" }`.

### Export PixelLab en 8 directions

```bash
npm run sprites -- pixellab "<dossier de l'export>" goblin_melee
```

Le dossier contient `metadata.json`, `rotations/<direction>.png` et `animations/<nom>/<direction>/frame_XXX.png`.
Pour un export à plusieurs variantes (un seul `metadata.json` à la racine, un sous-dossier par variante),
on passe le sous-dossier de la variante : la commande prend sa description dans le `metadata.json` parent.
La commande assemble `public/sprites/<clé>.png` (une ligne par direction : rotation fixe, puis les images
de chaque animation) et `<clé>.directions.json`, puis lance `import`. L'entrée reçoit `"directions": 8` :
le rendu choisit la ligne selon le déplacement, sinon selon la cible, au lieu du miroir gauche/droite.
Noms reconnus : *punch, attack, slash…* → attack ; *kick* → kick (coup de pied, attaque secondaire) ;
*taking punch, hurt…* → hurt (coup encaissé) ; *getting up* → getup (relevé après une projection) ;
*run* → walk (course) ; *walk* → stroll (marche, au contact) ; *fight stance* → guard (garde à l'arrêt) ;
*death, die* → death.
Une animation absente retombe sur la rotation fixe (walk), sur le coup de poing (kick), ou sur les briques
(death : chute). Pour une direction en double (« west-8062cc6e »), la première variante est prise.

`--hit=attack:5,kick:3` indique l'image de chaque coup où il touche (rang dans l'animation, à partir de 0).
Le rendu règle la cadence pour que cette image tombe pile au moment de l'impact simulé
(`rules.tuning.melee.windup` et `kick.windup` dans battle.json). Sans `--hit`, l'image du milieu.
`size` est calculé pour que le personnage ait la hauteur de sa silhouette ; `--scale=1.25` le grossit
(mémorisé dans `<clé>.directions.json`, donc conservé par `import`).

Plusieurs clés après le dossier partagent le même skin (une copie par clé, remplaçable seule plus tard) :

```bash
npm run sprites -- pixellab "<export gnome>" gnome_melee gnome_archer gnome_charger gnome_mage hero_bob hero_kevin hero_gertrude fan_gnome --scale=1.25
npm run sprites -- pixellab "<export gobelin>" goblin_melee goblin_archer goblin_charger goblin_shaman hero_grok hero_snik hero_morva fan_goblin --scale=1.25
```

Accessoire :

```json
"acc_goggles": { "type": "image", "url": "sprites/acc_goggles.png", "size": 6, "anchor": [0.18, -0.22] }
```

`anchor` place l'accessoire par rapport au centre du héros, en fraction de sa taille (x vers l'avant du regard, y vers le bas).

## Thèmes (mêmes règles, autres assets)

Un thème est un fichier `src/render/themes/<id>.json` choisi dans l'URL : `?theme=noel` (la régie ouverte
avec `?theme=noel` prévisualise aussi dans ce thème). Il ne contient que ce qui change :

- `name` : titre de l'onglet ;
- `teams` : nom et couleurs des deux camps à l'écran (`label`, `main` pour le texte, `bar` pour les jauges) ;
  les identifiants `gnomes` / `goblins` des données et des règles ne changent pas ;
- `manifest` : morceaux de `assets.manifest.json` à remplacer. Les objets sont fusionnés clé par clé, les
  tableaux et valeurs remplacés, `null` retire une entrée (retour au placeholder ou au repli dessiné).

Les images du thème vont dans `public/sprites/themes/<id>/`. Pour un personnage PixelLab :
`npm run sprites -- pixellab <dossier> <clés…> --theme=noel` range la sheet dans ce dossier et écrit son entrée
dans le thème, sans toucher au manifeste de base. Pour une image (sol, titre, cadre…), ajouter son chemin à la main
sous `manifest.art`, `manifest.staging`, etc. Le test `tests/themes.test.ts` vérifie que chaque thème donne un
manifeste valide, ne vise que des clés connues et que ses images existent.

Les règles (`src/data`) restent communes. Un thème peut en plus porter :

- `heroes`, `biome`, `upgrades` : roster, arène et pool d'upgrades votables proposés par défaut
  (`npm run episode -- new-arc --theme noel`, sélecteur « Thème » de la régie) ; l'arc enregistre `theme` et `upgrades` ;
- `labels` : noms affichés des équipements (`equipment.<id>.label/short`), des unités et des incidents. Seul le texte
  à l'écran change, les identifiants et les stats restent ceux des données.

Un arc qui a un `theme` recharge la page dans ce thème (jeu et régie), même sans `?theme=` dans l'URL.

## Vérifier

1. `npm run dev`, puis `?seed=1&up=bob:laser_goggles` pour voir un héros équipé.
2. Une clé absente ou mal orthographiée affiche un placeholder et un avertissement dans la console.

## Assets PixelLab du lot G (titre, accessoires, sols, effets)

Générés avec l'outil MCP PixelLab `create_image_pixen` (1 génération par appel ; 20 générations au total, retouches comprises).
Paramètres communs sauf mention : `outline: "single color black outline"`, `detail: "medium detail"`, `no_background: true`.
Post-traitement (script du lot, reproductible à la main) : alpha seuillé à 128, recadrage sur la boîte englobante.
Chaque clé a un repli dessiné par code : supprimer le fichier (ou l'entrée) suffit à revenir au dessin d'origine.

| Fichier | Clé de manifeste | Taille gén. / seed | Prompt (résumé) | Notes |
| --- | --- | --- | --- | --- |
| sprites/arena/title.png | `art.title` | 256x128 / 7101 | game title logo text 'GNOMES VS GOBELINS', chunky bold blocky letters, GNOMES blue/red, VS yellow, GOBELINS green, fantasy arcade battle logo | Remplace « 50 GNOMES / vs / 50 GOBELINS » dans `drawOpeningTitle` (reveal.ts), donc aussi sur l'image de boucle de fin ; effectifs affichés dessous (« 50 contre 50 »). Repli : texte. |
| sprites/arena/ground_<biome>.png (sable, foret, neige, volcan) | `art.grounds.<biome>` | 128x128 / 7301-7304 | seamless tileable top-down {desert sand / short grass / packed snow / volcanic ash rock} ground texture, low contrast, flat, no objects ; `no_background: false`, `view: "high top-down"`, `outline: "lineless"`, `detail: "low detail"` | Raccord rendu sans couture (fondu tramé avec la copie décalée d'une demi-tuile), contraste ramené vers la moyenne (x0,3 ; forêt x0,15), 16 couleurs. Répété sur le terrain par arenaArt.ts à la place des mouchetures. Repli : dessin par code. |
| sprites/arena/stands.png | `art.stands` | 64x64 / 3 (`create_image_pro_flash`, style du roi) | seamless tileable colosseum stone bleacher seats seen from above, straight horizontal rows of grey-purple stone steps, flat orthographic | Répété sur tout le fond par arenaArt.ts, en mode « luminosité » sur la couleur des gradins du biome (la pierre prend la teinte du biome). Repli : rangées dessinées. |
| sprites/arena/king.png | `art.king` | 32x32 / 7 (`create_image_pro_flash`) | chubby arena emperor king sitting, front view, big golden crown, purple royal robe with ermine collar, smug grin | Affiché à x0,75 devant le trône (show.ts) ; c'est lui qui tombe dans l'easter egg. Repli : empereur ASCII. |
| sprites/arena/throne.png | `art.throne` | 32x32 / 7 (`create_image_pro_flash`, style du roi) | empty royal throne, red velvet, ornate golden frame with a small crown | Reste en place quand le roi tombe. |
| sprites/themes/noel/arena/dj_booth_villain.png | `art.dj.booth` (thème Noël, haut) | 64x32 / 6751 (`create_image_pro_flash`, style de l'ancienne cabine sucre d'orge) | villain DJ booth seen from the front and slightly above, two black vinyl turntables on top, front panel with dark purple and soot black diagonal stripes, grimy, lumps of coal, broken christmas lights, cracked speakers | Cabine des vilains sur le muret du haut, un reflet tourne sur chaque disque (`records`). |
| sprites/themes/noel/arena/dj_villain_dance.png, dj_villain_hype.png | `art.dj.dance` / `art.dj.hype` | base 48x48 / 6741 (`create_image_pro_flash`, référence : troupe vilain) : green-skinned christmas goblin villain DJ, purple santa hat, big purple headphones, evil grin ; recadrée en 64x64 puis `animate-with-text-v3` 8 images, seeds 6781 (bobbing head, scratching) et 6782 (fists up taunting) | DJ vilain derrière sa cabine : danse en boucle, poings levés aux annonces ; c'est lui qui tombe (« MES PLATINES ! »). |
| sprites/themes/noel/arena/dj_booth_back.png | `art.djBottom.booth` (bas) | 64x32 / 6771 | festive DJ booth seen from behind, from the DJ side, two turntables and a mixer, plain back panel with candy cane trim, holly | Cabine du lutin sur le muret du bas (face-à-face). |
| sprites/themes/noel/arena/dj_elf_back_dance.png, dj_elf_back_hype.png | `art.djBottom.dance` / `.hype` | base 48x48 / 6762 (back view of a small christmas elf DJ, red headphones) recadrée en 64x64, `animate-with-text-v3` seeds 6783 et 6784 | Lutin DJ vu de dos devant sa cabine ; lève les bras juste après le DJ vilain. Particules parasites retirées au script. |
| fx/gas_1.png, fx/gas_2.png | `staging.gas.sprites` | 48x48 / 11, 27 (`create_image_pixflux`) | puff of toxic green poison gas cloud, billowy, lineless | Bouffées du gaz de la zone (gas.ts) : grossissent, tournent, s'effacent. Repli : disques de couleur. |
| sprites/ui/pattern.png | `art.menu.pattern` | 32x32, tuile refaite à partir de `create_image_pro_flash` | seamless repeating pattern of tiny gnome hats and goblin heads on dark purple | Fond des écrans de fin et du rideau de la roulette, pixels x4, défile en diagonale (`art.menu.scroll`, `patternAlpha`). Repli : fond rayé. |
| sprites/ui/card.png | `art.menu.card` | 173x260 (`create_ui_asset`) | ornate golden pixel art card frame, dark purple inside | Cadre unique des écrans de fin (src/render/frame.ts) : cartes de vote, plaques de titre, fenêtres des rouleaux et rideau de la roulette, en 9-slice (bords 20/20/22/22) x1,5. Repli : rectangles. |
| sprites/ui/plaque.png, sprites/ui/plaque_crown.png | `art.menu.plaque`, `art.menu.crown` | 151x88 + 41x18 (`create_ui_asset`, couronne détachée) | golden royal title plaque with a small crown on top | Seule la couronne sert, posée sur le cadre doré des titres (la plaque est remplacée par le cadre des cartes, pour des cadres identiques). |
| sprites/ui/slot_frame.png | `staging.reveal.slot.url` | 32x33 (`create_ui_asset`) | golden slot machine reel frame | Non utilisé : les rouleaux prennent le cadre des cartes (sans card.png, cadre dessiné). |
| generated/acc_goggles.png | `accessories.acc_goggles` | 32x32 / 7211 | pair of round red glass goggles with black rims and black strap | Recadré sur la bande des verres (lignes 11-26). 1er essai (7201) inutilisable. |
| generated/acc_sword.png | `acc_sword` | 32x32 / 7202 | short steel sword pointing up, brown leather hilt, gold crossguard | |
| generated/acc_grenades.png | `acc_grenades` (size 4 -> 4,5) | 32x32 / 7203 | belt of three small round green grenades on a brown leather strap | |
| generated/acc_glue.png | `acc_glue` | 32x32 / 7204 | small glass jar of bright lime green glue with grey metal lid | |
| generated/acc_chicken.png | `acc_chicken` | 32x32 / 7205 | small white chicken with red comb and orange beak, facing right | |
| generated/acc_pot.png | `acc_pot` (size 5 -> 6, ancre y -0,5 -> -0,38) | 32x32 / 7216 | empty grey iron cooking pot with two small handles, no face | Retourné verticalement (casque). 1er essai (7206) dessinait un visage. |
| fx/explosion.png | `effects.explosion.sprite`, `effects.meteor_blast.sprite` | 64x64 / 7401 | cartoon explosion burst, orange yellow fireball with dark smoke puffs | |
| fx/dust.png | `effects.dust.sprite` | 48x48 / 7404 | cartoon dust cloud puff, beige grey round puffs | |
| fx/lightning.png | `effects.lightning.sprite`, `effects.storm_bolt.sprite` (anchor bottom) | 32x64 / 7403 | vertical zigzag lightning bolt, pale blue and white electric | |
| fx/cream_splat.png | `effects.cream_splat.sprite` | 48x48 / 7415, `view: "high top-down"` | flat splash of white whipped cream on the ground, droplets, no pie crust | 1er essai (7405) dessinait une tarte entière. |
| fx/impact.png | (non branché) | 48x48 / 7402 | comic hit impact star burst, white and yellow spiky flash | Livré pour un futur effet d'impact ; brancher via `"sprite": { "url": "sprites/fx/impact.png", "size": 12 }`. |

Schéma (src/render/manifest.ts) : `art` (facultatif, `title`, `grounds`, `stands`, `king`, `throne`, `menu`) et `effects.<clé>.sprite`
(`url`, `size` px monde minimum — un gros rayon d'effet l'agrandit —, `anchor` `center` | `bottom`). L'image d'effet
grossit de 0,6 à 1,1 fois sa taille en s'effaçant (durée = `duration` de l'effet, 250 ms minimum), par-dessus le dessin par code.
Les accessoires restent orientés vers la droite (retournés quand le héros regarde à gauche) et servent aussi d'icônes
dans la machine à sous.

## Pack Noël « Calendrier de l'Avent » (thème `noel`)

Brief : doc Claude « Pack Noël — Calendrier de l'Avent ». Même moteur, même équilibrage de base ; tout passe par
`src/render/themes/noel.json` et les ajouts de données (héros `active: false`, upgrades `pack: "noel"`, capacités `innate`).

### Personnages (PixelLab API v2, `create-character-v3`)

Paramètres communs : `view: "low top-down"`, 8 directions, template `mannequin`, `outline: single color black outline`.
Animations par template (1 génération par direction) : `running-6-frames`, `cross-punch`, `falling-back-death`.
Import : `npm run sprites -- pixellab <dossier dézippé>/Idle <clé> --theme=noel --scale=1.25 --hit=attack:3` (invocations : `--scale=1`).
La mort sud-ouest de Mère Noël n'a pas été générée : c'est le miroir de la sud-est (à régénérer si besoin).
Gros Glaçon : `shrinkWithHp: 0.6` (rapetisse avec ses PV) et `rollOnCharge` (roule pendant sa charge).

| Clé | Taille / seed | character_id | Prompt |
| --- | --- | --- | --- |
| hero_marcel | 64 / 4101 | e031cef2-cca1-4972-aedb-9fffa8814663 | Chubby Christmas elf blacksmith, green tunic with red trim, brown leather apron, pointy green elf hat, thick white beard, big rounded nose, holding a huge iron forge hammer |
| hero_mere_noel | 64 / 4102 | 3e73b0ce-8672-4de6-8c32-7b7534b0912f | Mrs. Claus, plump kind grandmother, red velvet dress with white fur trim, white apron, white hair in a bun, small round glasses, holding a giant wooden rolling pin |
| hero_papy_boulon | 64 / 4103 | 2e0f738a-303f-431c-9f51-995593a3e4e1 | Old elf inventor, green overalls with red patches, brass goggles on the forehead, very long white beard, pointy green elf hat, holding a big steel wrench |
| hero_glacon | 64 / 4104 | fdf32248-aa70-4494-b40d-c033b631598c | Evil snowman, round body of dirty grey snow, angry coal eyes, crooked carrot nose, purple scarf, black top hat, twig arms |
| hero_fouettard | 64 / 4105 | 6f624ee2-fb0b-4ed7-a83f-2a6377edb21b | Pere Fouettard, gaunt sinister old man in a charcoal black hooded robe with purple trim, long black beard, big brown sack over the shoulder, bundle of twigs in hand |
| hero_gobbo | 64 / 4106 | 72a1e32a-be84-46f9-b3af-665cae04d4a5 | Green goblin disguised as Santa Claus, dark purple Santa suit with black fur trim, fake white cotton beard askew, big pointy ears, sneaky grin, black boots |
| toy_soldier | 32 / 4107 | 5d6fe650-3ff3-478c-8602-f6ecc19a9c8b | Small wooden toy soldier, red jacket, blue trousers, tall black shako hat, painted rosy cheeks, wind-up key in the back |
| mimic_gift | 32 / 4108 | cb5a79d6-34b3-4f6b-9d07-5973fb4c97e2 | Mimic gift box monster, dark purple wrapped present with black ribbon, open lid with sharp teeth and red tongue, small legs |

Troupes : les sheets du lutin (gnomes) sont reprises telles quelles ; celles du voleur (gobelins) sont recolorées en
violet et noir charbon (décalage de teinte des verts, script de post-traitement du lot), rangées sous
`sprites/themes/noel/gnome_*`, `goblin_*`, `fan_*`.

### Images (`create-image-pixen`, synchrone)

Commun : `no_background: true`, `outline: single color black outline`, `detail: medium detail` sauf mention.

| Fichier (sous `sprites/themes/noel/`) | Clé | Taille / seed | Prompt (résumé) |
| --- | --- | --- | --- |
| acc/star.png | `accessories.acc_goggles` (Étoile de sapin laser) | 32 / 5201 | golden Christmas tree topper star |
| acc/candycane.png | `acc_sword` (Sucre d'orge géant) | 32 / 5202 | giant red and white striped candy cane |
| acc/crackers.png | `acc_grenades` (Pétards de Noël) | 32 / 5203 | bundle of three Christmas crackers |
| acc/marshmallow.png | `acc_glue` (Bombe à guimauve) | 32 / 5204 | glass jar of pink and white marshmallows |
| acc/turkey.png | `acc_chicken` (Lance-dinde) | 32 / 5225 | cooked roast turkey, no face (essais précédents avec un visage écartés) |
| acc/sweater.png | `acc_pot` (Pull de Noël moche) | 32 / 5206 | ugly Christmas sweater, green knit with red reindeer |
| acc/snowball.png | `acc_snowball` (Boule à neige géante) | 32 / 5207 | big round snowball |
| acc/bells.png | `acc_bells` (Grelots du traîneau) | 32 / 5208 | two golden jingle sleigh bells on a red strap |
| ui/gift_box.png | `art.menu.gift` | 64 / 5209 | closed Christmas gift box, red paper, gold ribbon |
| ui/card.png | `art.menu.card` (slice 18/19/20/17) | 128 / 5304 | gingerbread cookie frame, white icing, flat dark chocolate inside |
| ui/pattern.png | `art.menu.pattern` | dessiné (PIL) | papier cadeau rayé rouge et blanc (la tuile PixelLab ne raccordait pas) |
| arena/stands.png | `art.stands` | dessiné (PIL) | gradins en pain d'épice glacé (idem) |
| fx/trap_bauble.png | `effects.meteor.sprite` (Boule piégée) | 32 / 5210 | dark purple bauble with a lit fuse |
| fx/skin_gingerbread.png, fx/skin_coal.png | `overlays.skin_*` | 16 / 5211, 5212 | bonhomme de pain d'épice, morceau de charbon |
| fx/poof.png | `effects.poof_*` | 48 / 5233, lineless | white and pale pink smoke puff |
| fx/rolling_pin.png | `effects.rolling_pin`, `snowball_roll` | 32 / 5401 | giant wooden rolling pin |
| fx/coal_sack.png | `effects.sack_spit` | 32 / 5402 | big brown burlap sack |
| fx/boss_crown.png | `overlays.boss_crown` (mini-boss) | 32 / 6201 | small royal crown made of green holly leaves and red berries with a golden star on top |

Mini-boss : couronne de houx, aura givrée (`overlays.boss_aura`, couleurs du thème), accessoires à 0,6 fois leur taille de base (héros Noël plus petits que ceux de base).
Les héros de base (Bob, Kevin…) prennent les planches des héros Noël du même rôle quand un arc sans thème est joué en `?theme=noel`.

Sol : `sprites/arena/ground_neige.png` du lot G. Chute de neige : ambiance du biome `noel`.
Tempête : `staging.gas.style: "blizzard"` (dans `noel.json`) remplace le gaz par `src/render/storm.ts` : neige
cinglante poussée par un vent à rafales, grêlons qui tombent en biais et éclatent au sol, nuages de rafale, ciel
assombri hors zone (`staging.gas.shade`) et congère le long de la limite. Rendu seulement, les dégâts restent ceux du moteur.
Depuis le 28/11/2026 : le ciel bouché et la congère sont peints sous le public et les unités (les sprites passent
par-dessus la limite), la tempête souffle aussi sur les gradins, monte en ~18 s jusqu'à devenir intense et retombe
en quelques secondes quand le combat est fini. Un mort resté `staging.gas.freeze.after` secondes (4) dans la
tempête bleuit puis gèle dans un bloc de glace :

| Fichier | Clé | Taille / seed | Prompt |
| --- | --- | --- | --- |
| sprites/themes/noel/fx/ice_block.png | `staging.gas.freeze.sprite` | 48 / 6101 (`create-image-pixen`, `view: low top-down`, sans fond ; 3 essais 6101-6103) | block of clear pale blue ice lying flat on the ground, jagged frozen icicles on top, frosty white highlights, translucent glassy ice, empty inside |

Posé à 80 % d'opacité sur le corps teinté bleu glacier (on devine le mort dedans). Sans l'image, le corps bleuit seulement.

## Allures : marche et garde de combat (PixelLab, 28/11/2026)

Le rendu choisit l'allure de chaque unité au sol (`playGait` dans ArenaScene.ts) :
`walk` (course) quand elle fonce, `stroll` (marche) quand elle avance lentement ou se replace au contact,
`guard` (garde en boucle) à l'arrêt face à un adversaire, `idle` (pose fixe) sinon. La cadence suit la vitesse
réelle. Sans `stroll`, la course est jouée ralentie ; sans `guard`, la pose fixe. Seules `idle`, `guard`, `stroll`
et `walk` bouclent : coups, coup de pied, blessure, relevé et mort ne jouent qu'une fois, et un coup cède à la
course dès l'image d'impact passée si l'unité repart.

Générées par l'API v2 (`POST /characters/animations`, mode template, 1 génération par direction) sur les
personnages existants, puis ajoutées en colonnes à droite des sheets (centrées dans l'image, sans
ré-assembler le reste) :

| Personnage (character_id) | Sheets | Templates |
| --- | --- | --- |
| gnome de base 78b1b8f0-4f53-432b-9e8a-0615c13c0226 | gnome_*, fan_gnome | `walking-6-frames` → stroll, `fight-stance-idle-8-frames` → guard |
| gobelin de base 7c57e856-1348-4d26-82ea-2bd621a89ae7 | goblin_*, fan_goblin, hero_grok/snik/morva | idem |
| lutin ea8c68d0-591e-433b-9c47-82ddaf2a34d4 | themes/noel/gnome_*, fan_gnome | idem |
| voleur 407a3794-6160-4067-91c2-7bdc9d0b9cfe | themes/noel/goblin_*, fan_goblin (recolorés : rouge → violet, jaune → orange) | idem |
| héros Noël, soldat, cadeau mimic (ids ci-dessus) | themes/noel/hero_*, toy_soldier, mimic_gift | idem |

Les héros de base Bob, Kevin et Gertrude n'ont pas de personnage PixelLab sur le compte : ils gardent la course,
jouée ralentie au contact.

## Fin de combat : célébrations et brouillard (PixelLab, 28/11/2026)

Trois animations vue de face (`south`), recopiées sur les 8 lignes de la sheet et ajoutées en colonnes à la fin :

| Animation | Génération | Où |
| --- | --- | --- |
| `cheer` | template `jumping-1` (bras écartés, saut) | vainqueurs dans l'arène, un sur deux |
| `toast` | v3, 8 images : « raising a big wooden beer mug high in the air in a joyful victory toast » | vainqueurs dans l'arène (l'autre moitié), carte MVP |
| `sulk` | v3, 8 images : « kneeling on the ground, angrily pounding the ground with his fist in frustration » | survivants du camp battu, carte « LE PIRE » |

Personnages : gnome et gobelin de base (toutes les sheets gnome_*, goblin_*, hero_grok/snik/morva), lutin et voleur
(recoloré violet comme ses sheets), les 6 héros Noël. Bob, Kevin et Gertrude (sans personnage PixelLab) gardent le
sautillement. Le canevas v3 (44 / 92 px) est recadré au centre sur celui de la sheet, avec un décalage horizontal
de 4 px au plus pour garder la chope dans le cadre. Sans ces animations, l'écran de fin retombe sur les tweens.

Brouillard du blizzard : `staging.gas.sprites` du thème Noël (`fx/fog_1.png`, `fx/fog_2.png`, `create-image-pixen`,
seeds 6304 et 6302), dessinés à la place des disques des rafales dans `src/render/storm.ts`, hors zone saine seulement.

## Gradins en pain d'épice (PixelLab, 29/11/2026)

Décors posés dans les gradins du thème Noël (`staging.crowd.props` de `noel.json`) : chaque décor prend la place
des supporters qui seraient dessous ; les bonshommes (`cheer: true`) sautillent avec leur camp et peuvent prendre une
flèche perdue comme un spectateur. `create-image-pixen`, `view: low top-down`, sans fond, `outline: single color black outline`,
`detail: medium detail` ; post-traitement : alpha seuillé à 128, recadrage sur la boîte englobante. 6 générations.

| Fichier (sous `sprites/themes/noel/arena/`) | Taille gén. / seed | Prompt |
| --- | --- | --- |
| gingerbread_house.png | 48 / 6401 | small gingerbread house, brown cookie walls, thick white icing on the roof edges, colorful gumdrops on the roof, tiny candy cane by the door |
| gingerbread_man_cheer.png | 32 / 6402 | giant gingerbread man cookie standing upright, white icing smile, white icing buttons, arms raised cheering |
| gingerbread_man_wave.png | 32 / 6412 | gingerbread man cookie, white icing smile, pink icing buttons, one arm waving, isolated object |
| candy_cane.png | 32 / 6413 | single red and white striped candy cane standing upright, hook at the top, small green ribbon bow, isolated object, no ground (6403 avait une motte d'herbe) |
| gumdrops.png | 32 / 6404 | small pile of colorful sugar gumdrop candies, red green yellow purple |

Placement : `x` en px monde, `stand` `top` | `bottom`, `row` 0 (bord du terrain) à 2, `size` hauteur en px monde, `flip`.
Supprimer la liste `props` (ou un fichier) suffit à revenir aux gradins pleins de supporters.

## Thème Noël par défaut, sol de neige, marches en pain d'épice, nuage du pire (PixelLab, 29/11/2026)

Depuis le 29/11/2026, la page et la régie s'ouvrent dans le thème Noël sans paramètre (`DEFAULT_THEME` dans
`src/render/themes.ts`) ; `?theme=base` (ou « Gnomes vs Gobelins » dans le menu de la régie) revient au thème de base.

| Fichier (sous `sprites/themes/noel/`) | Clé | Génération | Prompt |
| --- | --- | --- | --- |
| arena/ground_snow.png (256 × 352) | `art.grounds.noel` | `create-tileset` 32 px, seed 6511, transition 0.25 (tileset 2f9f7f48-d4b4-4181-9de3-cfd10d1e881e) | lower « fresh white powder snow, soft pale blue shadows, tiny sparkles », upper « trampled packed snow with faint footprints, light blue grey » |
| arena/stands_gingerbread.png (32 × 32) | `art.stands` (avec `art.steps`) | `create-tileset` 32 px, seed 6521 (tileset 4c61ed66-bfda-4e09-a2db-20790874328c) | lower « baked gingerbread cookie surface, warm golden brown, tiny crumbs » ; tuile pleine « lower » assombrie (×0,74 / 0,66 / 0,86) |
| ui/sulk_cloud.png | `art.menu.cloud` (`cloudFall: "snow"`) | `create-image-pixen` 64, vue `side`, seed 6502 (essais 6501-6503) | small grumpy dark grey storm cloud with an angry frowning face, white snowflakes falling below it, Christmas winter style ; flocons dessinés retirés (la neige tombe en tweens) |

Sol : assemblé en Wang à partir des 16 tuiles du tileset (neige fraîche partout, 5 plaques de neige tassée au
centre), flocons du motif redistribués au hasard pour casser la répétition. Gradins : `art.steps` dessine une marche
par rangée de supporters (`standRowY` dans `arenaArt.ts`) — dessus en biscuit, nez glacé à gouttes, contremarche,
bonbons rouges / verts / dorés ; `art.wallStripes` raye le muret en sucre d'orge. Retirer `steps` revient à la
texture teintée (`arena/stands.png`). 3 générations d'image + 2 tilesets.

## Neige propre / neige sale (PixelLab, 29/11/2026)

| Fichier (sous `sprites/themes/noel/`) | Clé | Génération | Prompt |
| --- | --- | --- | --- |
| arena/ground_slush.png (256 × 352) | `art.slush.url` | `create-tileset` 32 px, seed 6531, transition 0.25 (tileset 97037dec-aea8-4615-b7c5-8a86d9229a15) | lower « dirty grey brown slushy snow, coal dust and soot specks, muddy slush », upper « trampled dark muddy slush with black coal footprints, grey brown » |

Révision du 29/11 au soir (lisibilité) : `ground_snow.png` et `ground_slush.png` refaits à partir de la seule tuile
pleine « lower » de chaque tileset, contraste ramené à 35 % autour de la couleur moyenne (plus de plaques de glace ni
de flaques de charbon : les cratères ne viennent plus que des météores). Propagation en cercles nets de
`radius` × la hitbox de chaque unité qui marche ; lignes de terrain de rugby à demi effacées et poteaux sucre d'orge
(`art.slush.rugby`). Puis (20h) : `ground_slush.png` = la neige propre passée en gris clair (plus de marron), effet plus discret (liseré
×0,94), traces irrégulières (bord des cercles et seuil bruités), terrain de foot : bandes de tonte (`art.slush.stripes`),
ligne médiane et rond central seulement. Puis (20h40) : patinoire de départ `arena/ground_ice.png` (`art.slush.ice`, `create-tileset` 32 px, seed 6541, tileset
c5c4e4e0-2046-471d-aaa1-d04643aa226d, lower « smooth frozen ice rink surface, pale cyan blue, faint white scratches »,
tuile pleine adoucie à 30 % et éclaircie) ; les lutins la peignent en neige claire (`ground_snow.png`), les vilains en
neige foncée (`ground_slush.png` = la même ×0,91), contraste des neiges ramené à 20 %. `art.slush.start: "split"`
revient au terrain déjà partagé. Puis (21h15, à la demande de Clément : pas de glace) : `ground_ice.png` retiré ; départ en neige neutre
(`ground_snow.png` ×0,975), teintée un peu plus claire par les lutins (`ground_snow_light.png`, `art.slush.light`) et un
peu plus foncée par les vilains (`ground_slush.png`). Ancienne version : Assemblé en Wang comme la neige propre (tuile pleine « lower » tournée / retournée au hasard, 4 flaques de gadoue
sombre), puis désaturé (×0,72) et éclairci pour se lire comme de la neige sale plutôt que du sable. 1 tileset.
**Remplacé le 29/11 (brief « Lot hook, DA et lisibilité », chantier 4)** : plus de neige salie / nettoyée par camp.
Neige piétinée `src/render/trample.ts` (`art.trample`) : la neige propre du thème (`ground_snow.png`) est tassée par toutes
les unités qui passent, gris bleuté (`packed`), plus creusée à chaque palier (`deepen`, ombre sur le bord haut), bourrelet
clair au bord des traces (`rim`). `ground_slush.png` et `ground_snow_light.png` ne sont plus chargés (voir docs/audit-assets.md).

Ancien rendu : `src/render/slush.ts` (supprimé) (purement visuel) — frontière de départ irrégulière et asymétrique
(`art.slush.tilt`, `wobble`), rond central, les vilains salissent sous leurs pas, les lutins nettoient (`rate`, `radius`).

## Lancers et projectiles de Noël (PixelLab, 29/11/2026)

Thème Noël seulement : les tireurs lancent au lieu de rester figés, et les flèches deviennent des objets.

| Quoi | Génération | Où |
| --- | --- | --- |
| Animation `throw` | template `throw-object` (`POST /characters/animations`, 1 génération par direction, 32 au total) sur le lutin, le voleur (recoloré comme ses sheets : rouges et bruns → violet, jaunes → orange), Mère Noël et le Père Fouettard | colonnes ajoutées à `gnome_archer`, `goblin_archer`, `hero_mere_noel` (aussi Kevin), `hero_fouettard` (aussi Snik) ; troupes : images 0-4 et 6 du modèle (la 5, presque couchée, écartée), héros : 0-3 et 6 ; 16 i/s, `hit: 3` = lâcher |
| fx/bauble.png | `create-image-pixen` 16 px, seed 6611 : « shiny round red Christmas bauble ornament, small golden cap on top, white glossy highlight » | `effects.arrow_gnomes` (boule de Noël des Lutins) |
| fx/coal.png | idem, seed 6601 : « small lump of black coal, rough chunky faceted rock, glossy dark grey highlights, faint glowing orange ember cracks » | `effects.arrow_goblins` (charbon des Vilains) |

Rendu : une flèche ordinaire prend `effects.arrow_<camp>` quand le thème le fournit. Une image `anchor: "fly"`
remplace le dessin du projectile : elle part de la main à l'image `hit` du lancer (le vol est raccourci d'autant,
l'impact ne bouge pas), tourne (`spin`, tours/s), garde une ombre au sol et éclate en éclats aux couleurs de l'effet
à l'arrivée. Les tirs perdus dans le public utilisent la même image. Rien ne change dans la simulation ni dans le thème de base.

## Carte de vote d'après le croquis de Clément (PixelLab, 29/11/2026)

Nouvelle mise en page de la carte de vote (`voteCard` dans `ResultScene.ts`) : texte à gauche (jour, nom du
bénéficiaire, « recevra le prochain cadeau »), portrait en grand à droite, trois cartes numérotées dans le coin, une
nom du cadeau en bas de chaque carte, puis « VOTEZ POUR L'AMÉLIORATION DE … ! » avec une bulle, dans le cadre pain d'épice
(l'étiquette kraft, seed 6701, a été retirée le 29/11 à la demande de Clément).

| Fichier (sous `sprites/themes/noel/`) | Clé | Génération | Prompt |
| --- | --- | --- | --- |
| ui/holly.png | `art.menu.holly` | `create-image-pixen` 48, seed 6711 | holly sprig with three red berries and two green leaves, Christmas decoration |
| ui/comment_bubble.png | `art.menu.bubble` | `create-image-pixen` 64, seed 6721 | white comment speech bubble icon with three dots, small red Christmas ribbon bow on top, cartoon |

Sans ces fichiers (thème de base), ni houx ni bulle. 4 générations.

## Carl, Triple T et Mimic remplacent trois héros Noël (PixelLab, 29/11/2026)

Demande de Clément (références de style : son gnome musclé, un « Triple T » de Noël, un mimic cadeau bleu). Personnages
`create-character-v3` (64 px, `low top-down`, template `mannequin`, contour noir), deux graines chacun, la meilleure gardée.
Animations comme les autres héros Noël : templates `running-6-frames`, `walking-6-frames`, `fight-stance-idle-8-frames`,
`falling-back-death`, `cross-punch`, `throw-object`, `jumping-1` (cheer, sud) ; toast et sulk en v3 (sud, 8 images).
Sheets assemblées dans la disposition des anciennes (colonne 0 rotation, puis walk, attack, death, stroll, guard,
cheer, toast, sulk, throw), sans le script `pixellab` (colonnes v3 recadrées au centre).

| Clé (remplace) | Seed | character_id | Prompt |
| --- | --- | --- | --- |
| hero_carl (hero_mere_noel, aussi Kevin) | 6802 | 3752eac0-1b60-4a73-b958-1849a8bb026b | Huge muscular Christmas elf bodybuilder, shirtless bare chest with big pecs, six pack and bulging biceps, small pointy green elf hat with red trim and a golden bell, big pointy elf ears, short brown beard, cocky grin, red and white striped elf trousers, curled green elf shoes, fists clenched |
| hero_triple_t (hero_papy_boulon, aussi Gertrude) | 6812 | 23f67fb3-74d6-44ca-90fa-b99b619f414a | Tall skinny wooden tiki man carved from orange-brown wood, long rectangular wooden head with big round white googly eyes and a smug smile, red Santa hat with white fur and pompom, red and white striped scarf, holding a big wooden baseball bat wrapped in colorful Christmas string lights, bare wooden feet |
| hero_mimic (hero_fouettard, aussi Snik) | 6821 | cc037b9b-fb04-4375-971c-3da3e9d3256a | Evil mimic monster made of a dark navy blue Christmas gift box, pale blue ribbon and a big pale blue bow on top, lid half open showing rows of sharp jagged white teeth and small glowing red eyes inside, long dark red tongue hanging out, two short stubby legs |

Triple T : pas de coup de poing ni de lancer, son `attack` est un coup de batte v3 (« swinging the big baseball bat hard
in a wide horizontal arc… », 6 images + la pose de départ, `hit: 3`), joué aussi pour son coup spécial `home_run`.
Mimic : la mort du template donnait un mannequin humain ; remplacée par une bascule v3 (« tips over onto its side, the lid
slams shut… ») prise de profil ouest (miroir pour les directions est, vue nord pour le nord). ~190 générations en tout.

## Événements de fin de combat : cadeaux explosifs (PixelLab, 29/11/2026)

La fin du combat est tirée au sort (déterministe par seed) entre trois événements, voir `battle.ending.finales` :
blizzard (« UNE TEMPÊTE SE LÈVE... »), pluie de cadeaux explosifs (« QUELQUE CHOSE TOMBE DU CIEL... ») et
invasion du public (« LE PUBLIC EN A MARRE, BAGARRE GÉNÉRALE ! »). L'invasion reprend les supporters déjà animés
(`fan_gnome`, `fan_goblin`, 8 directions, marche/garde/coup) : aucune nouvelle planche.

| Fichier (sous `sprites/themes/noel/`) | Clé | Taille / seed | Prompt |
| --- | --- | --- | --- |
| fx/gift_bomb_red.png | `effects.gift` | `create-image-pixen` 32, vue `side`, seed 6801 | explosive Christmas gift box, red wrapping paper with gold ribbon bow, a lit sparkling fuse sticking out of the top, cartoon bomb present |
| fx/gift_bomb_green.png | `effects.gift_green` | idem, seed 6802 | idem, green wrapping paper with red ribbon bow |
| fx/gift_bomb_purple.png | `effects.gift_purple` | idem, seed 6803 | idem, purple wrapping paper with white polka dots and gold ribbon |

Rendu : image `anchor: "fly"` (16 px, tourne lentement, `land: true`) qui tombe du ciel comme le météore, se pose
sans éclater, tremble et crépite pendant la mèche (effet `fuse`, 2,2 s) puis explose (`sprites/fx/explosion.png` aux
couleurs du cadeau). Thème de base : boules de couleur, sans image.
Invasion (retour de Clément du 29/11) : plus de zone qui se resserre, tous les spectateurs des gradins sautent dans
l'arène (rendu) ; dans la simulation, 2 vagues de 6 supporters du camp mené, et plus personne ne fuit ni ne tire de loin.

## Bordure du rideau de transition d'après le croquis de Clément (PixelLab, 29/11/2026)

Le pan haut du rideau finit sur un simple liseré doré avec un cadre de portrait posé à cheval au milieu ; le pan bas
commence par une bande bordée d'un double liseré, guirlande dedans (`border` dans `src/render/curtain.ts`). Dans le cadre :
l'ombre chinoise du MVP au rideau « LE MEILLEUR ET LE PIRE... » (la plaque du titre descend sous le cadre), puis, au
rideau de boucle, le héros qui recevra le prochain cadeau en couleurs (sinon le MVP).

| Fichier (sous `sprites/themes/noel/`) | Clé | Génération | Prompt |
| --- | --- | --- | --- |
| ui/curtain_frame.png (54 × 57) | `art.menu.curtainPortrait` (×4, fenêtre transparente 28 px) | `create-image-pixen` 64, vue `side`, seed 6932 (essai doré 6931 écarté ; serrure 6901-6902 abandonnée à la demande de Clément) | small square gingerbread cookie picture frame with white icing border and gold corners, holly sprig on top, empty plain dark center, Christmas, front view, flat |
| ui/curtain_garland.png (512 × 24) | `art.menu.curtainGarland` (×3, répétée) | `create-image-pixen` 256 × 32, seed 6921 (essai 6911 sucre d'orge écarté) ; recadrée à 24 px de haut et doublée en miroir pour se raccorder | long horizontal Christmas garland border band, dark green pine garland with small red baubles and gold ribbon between two thin gold rails, flat front view, repeating pattern |

Sans ces fichiers (thème de base), bande unie à double liseré, sans cadre ni portrait. 6 générations.
Pluie de cadeaux (retour de Clément du 29/11, 22 h) : plus de zone qui se resserre ; cadence qui s'accélère
(`accel`), trois tailles (vert petit 11 px, rouge moyen 16 px, violet gros 24 px, rayons d'explosion 12/18/28) ;
les cadeaux visent plutôt le camp qui mène et, à 6 combattants ou moins, plus personne ne fuit (`brawlBelow`).

## Mécaniques uniques des héros : sprites remappés, visuels à valider (29/11/2026)

Aucune génération : les six héros réutilisent des images existantes (règle d'économie d'assets).
- Karl : `hero_carl` (inchangé). Mode Giga : copie noir et blanc contrastée de ses propres images, créée au chargement
  (`monoTexture`, src/render/recolor.ts), un tiers plus grande.
- Le Mimique : `hero_mimic`. Triple T : `hero_triple_t`. Gros Glaçon : `hero_glacon` (plus de `rollOnCharge` : la boule
  ne tourne que pendant sa roulade, par rotation du sprite).
- Le Pain d'épices mage : `hero_pain_epices` = `gnome_mage.png` du thème recoloré en brun biscuit (champ `recolor`
  du manifeste ; les blancs restent, ils font le glaçage).
- Le Grunge : `hero_grunge` = `hero_gobbo.png` recoloré (peau violette, costume gris anthracite) pour s'éloigner du
  Grinch ; Morva le porte aussi en thème Noël.

Visuels manquants, à générer seulement après validation :
1. Le Grunge : silhouette propre (aujourd'hui celle du faux Père Noël recoloré).
2. Le Pain d'épices mage : vrai personnage biscuit (aujourd'hui le mage gnome recoloré, sprite 32 px agrandi).
3. Gros Glaçon en boule : une animation de rotation (aujourd'hui le sprite debout qui tourne).
4. Animations de signature : Triple T qui arme sa batte, mage bras levés, Mimique bouche ouverte, Karl mâchoire carrée
   et regard de côté (aujourd'hui des poses par déformation du sprite et des particules).

### Incidents de Noël (01/12/2026)

`create-image-pixen`, sans fond, `outline: single color black outline`, `detail: medium detail`.

| Fichier (sous `sprites/themes/noel/`) | Clé | Taille / seed | Prompt |
| --- | --- | --- | --- |
| fx/yule_log.png | `effects.yule_log` (`anchor: "roll"`, bûche qui dévale) | 32, vue `low top-down`, seed 7101 | Christmas yule log, a thick round brown birch wood log lying on its side, bark texture, snow on top, small holly sprig with red berries |
| fx/fir_tree.png | `effects.fir_tree` (sapin obstacle, src/render/arena/obstacles.ts) | 48, vue `side`, seed 7111 | small snowy Christmas fir tree, dark green pine branches with snow, red baubles and a little gold star on top, sprouting from the ground |
| fx/mistletoe.png | `effects.mistletoe_hearts` (sous le gui) | 32, vue `side`, seed 7121 | sprig of mistletoe hanging from a red ribbon bow, green leaves and white berries, Christmas decoration |
| acc/turkey.png (réutilisée) | `effects.roast_turkey` (`anchor: "fly"`, dinde servie) | — | — |

## Nouvelle distribution des héros de Noël (01/12/2026)

Brief mis à jour : Karl → Chad, Le Pain d'épices mage → DJ Grelot, Le Mimique → La Patate Raclette (le Mimique redevient
une troupe), Gros Glaçon → Mr Fridge, Le Grunge → Le Grunch. Toujours aucune génération : Clément cherche d'abord la DA
sur PixelLab ; d'ici là, images existantes recolorées (champ `recolor`, qui accepte maintenant `minLight` / `maxLight`).
- Chad : `hero_carl` recoloré (peau grise, barbe presque noire, bonnet et pantalon verts ; les rayures blanches restent).
  Kevin le porte aussi en thème Noël.
- DJ Grelot : `hero_dj_grelot` = `gnome_mage.png` du thème, bandeau et liserés passés en rose disco ; `groove` le fait
  danser en permanence. Boule disco dessinée par code (src/render/signatures.ts).
- La Patate Raclette : `hero_patate` = `hero_mimic.png` recoloré en patate dorée, ruban et langue en fromage
  (provisoire, en attendant les visuels de Clément). Petites patates et grosse patate fusionnée dessinées par code.
- Le Mimique en troupe : `troopLooks.goblin_melee` du thème, un Charbonneux sur six prend `hero_mimic` à 22 px (rendu seul).
- Mr Fridge : `hero_glacon`. Lunettes de soleil (`windupProp: shades`) et tête qui roule (`headCut: 0.5`, découpe du
  sprite) dessinées par code.
- Le Grunch : `hero_grunge` inchangé (gris et violet). Nuage de déprime et petits nuages de pluie dessinés par code.
- Supprimés : `skin_gingerbread`, `skin_coal`, `poof_gingerbread`, `poof_coal` et leurs images (fx/skin_*.png, fx/poof.png).

Visuels à générer après la DA de Clément : La Patate Raclette (et ses petites patates en trois tailles), DJ Grelot,
Mr Fridge en boule, Chad en mode Giga (aujourd'hui copie noir et blanc), danse et bouderie partagées.

### Chad, DJ Grelot et La Patate Raclette : personnages de Clément (PixelLab, 01/12/2026)

Personnages faits par Clément sur PixelLab (32 px, `low top-down`), animés par l'API v2 (`POST /characters/animations`) puis
assemblés en sheets 8 directions (colonne 0 rotation, puis walk, attack, death, stroll, guard, cheer, toast, sulk, throw ;
images de 48 ou 44 px, les canevas d'animation étant plus grands). Environ 137 générations.

| Clé (aussi) | character_id | Animations |
| --- | --- | --- |
| hero_chad (hero_carl, hero_kevin) | eac9c653-5745-47f0-a625-a1f3dde858d3 | templates `running-6-frames`, `walking-6-frames`, `cross-punch` (hit 3), `falling-back-death`, `fight-stance-idle-8-frames`, `throw-object` (hit 3), `jumping-1` (sud) ; toast et sulk en v3 (sud, 8 images) |
| hero_dj_grelot | 1a08687e-c747-4d00-ab7d-ec759e2d37dc | mêmes templates sans coup de poing ni lancer ; attaque v3 « casting a magic spell: raising the candy cane staff high and swinging it forward, sparkles bursting from its tip » (6 images, hit 4) |
| hero_patate (hero_snik) | 10e27a9c-8875-4e57-a167-fab5f6262ebf | personnage sans squelette (template `custom`) : tout en v3, 8 directions (course, marche, coup de poing, mort, garde, lancer) + cheer, toast, sulk au sud |

Les recolorations provisoires de Chad (peau grise) et de la Patate (cadeau doré) sont retirées : le modèle de Clément fait foi.

## Panneaux de fin de scénette (PixelLab, 01/12/2026)

« LE PÈRE NOËL A DISPARU » puis « BAGARRE GÉNÉRALE ! » ne sont plus des étiquettes de texte : deux panneaux peints
(`art.menu.signCry`, `art.menu.signBrawl`, `signCards` dans src/render/reveal.ts), affichés tour à tour. Le fond vient de
PixelLab (`create-image-pixen` 192 × 112, vue `side`, sans fond, contour noir, détail moyen) ; le lettrage en glaçage a
été posé ensuite pixel par pixel avec Pixelify Sans Bold (16 px pour le premier, 18 px pour le second, contours
dilatés). Changer le texte = refaire le lettrage sur le fond vierge (mêmes seeds). Un titre de scénette différent de
`staging.hook.cry` garde l'étiquette de texte.

| Fichier (sous `sprites/themes/noel/`) | Seed | Prompt |
| --- | --- | --- |
| ui/sign_cry.png | 7301 | blank wide horizontal gingerbread cookie signboard, brown gingerbread biscuit board with thick white icing piped border and icing swirls in the corners, small holly sprig with red berries on top corner, two red and white candy cane posts below, empty plain center for text, Christmas, front view, flat |
| ui/sign_brawl.png | 7311 | blank jagged starburst shaped gingerbread cookie sign, brown gingerbread biscuit explosion shape with spiky points, thick red and white icing piped border, little gumdrops and candy pieces on the points, empty plain center for text, Christmas, comic action sign, front view, flat |

2 générations.

### Héros de base retirés (01/12/2026)

Bob, Kevin, Gertrude, Grok, Snik et Morva sont supprimés à la demande de Clément : les six héros de Noël sont les seuls
héros du jeu, actifs par défaut. Images retirées : hero_bob, hero_kevin, hero_snik (base) et hero_marcel (Noël) ;
hero_gertrude.png, hero_grok.png et hero_morva.png restent, car les entrées de base de Triple T, Mr Fridge et du Grunch
les utilisent. Un arc qui cite un ancien héros passe automatiquement à celui qui le remplace (src/data/arc.ts).

### Retouches DJ Grelot, Triple T, Mr Fridge et nuages du Grunch (01/12/2026)

Retours de Clément : DJ Grelot perdait son bâton selon l'angle, Triple T changeait de main ou perdait sa batte, Mr Fridge
avait des bras en brindilles, et le Grunch n'avait pas de vrais nuages au-dessus de ses cibles.

- DJ Grelot (1a08687e…) et Triple T (23f67fb3…) : course (`walk`), marche (`stroll`), garde et mort refaites en v3,
  8 directions, `keep_first_frame: false`, à la place des gabarits (qui gommaient l'accessoire). Animations
  `R4_Run_staff`/`R4_Walk_staff`/`R4_Guard_staff`/`R4_Death_staff` (seeds 7101 à 7104) et `R4_*_bat` (7201 à 7204),
  prompt « always holding the … in one hand, visible in every frame ». Sheets ré-assemblées en entier
  (`assemble.py`) : DJ en cases de 48 px (taille 54 inchangée), Triple T en cases de 92 px (taille 37 → 53, même
  échelle de pixels). L'attaque, le cheer, le toast et le sulk sont les mêmes qu'avant.
- Nuages du Grunch (`art.gloom`, src/render/signatures.ts) : `fx/gloom_small.png` (nuage grognon qui pleut, pixen 32 px
  seed 7303 posé sur 48 px puis `animate-with-text-v3` 9 images, seed 7321) au-dessus de chaque cible qui boude ;
  `fx/gloom_big.png` (gros nuage triste, pluie et petit éclair, pixen 64 px seed 7311, animé seed 7322) au-dessus de la
  zone du sort. Sans `art.gloom`, les nuages dessinés par code restent.
- Mr Fridge : état « gros bras en neige » du personnage hero_glacon (`create-character-state`, seed 4120 :
  « thick, chunky, round arms made of packed snow, with big round snow-ball fists »), nouveau personnage
  df7d0e4b-b861-4eb8-9866-e3fbeaa75103. Les gabarits perdaient ou amincissaient les bras : course, marche, garde, coup de
  poing (hit 3) et mort (il s'écroule en tas de neige, le chapeau tombe) sont en v3, 8 directions, seeds 7501 à 7505 ;
  cheer (`jumping-1`), toast et sulk au sud. Cases de 92 px, taille 41 → 59 (même échelle), `headCut` 0.5 inchangé.

## Cratère de météore (PixelLab, 01/12/2026)

| Fichier (sous `sprites/themes/noel/`) | Clé | Génération | Prompt |
| --- | --- | --- | --- |
| fx/crater.png | `staging.juice.crater` (Juice.crater, sous l'explosion `meteor_blast`, 10 s puis fondu) | `create-image-pixen` 64, vue `high top-down`, seed 7401 (essai 7402 écarté : fond parasite) | meteor impact crater in snowy ground, round scorched dark hole with cracked earth, smoking embers and charred rocks in the center, white snow pushed up in a ring around the rim, top-down view, flat |

2 générations.
- Boule disco de DJ Grelot (`art.discoBall`) : `fx/disco_ball.png`, pixen 32 px seed 7602 (« shiny round silver disco
  mirror ball… small red Christmas ribbon bow on top »), posée sur 48 px puis `animate-with-text-v3` 9 images seed 7611
  (elle tourne sur elle-même). Ramenée à 20 px monde sous sa ficelle ; les taches de lumière au sol restent dessinées.
  Son provisoire : `disco` et `gloom` passent du synthé à deux variantes jsfxr (`scripts/audio/presets.json`).

## Boss en quatre tailles : mini bébé, moyen, grand, giga (PixelLab, 02/12/2026)

Demande de Clément : les six héros de Noël déclinés en quatre gabarits. Rangés dans
`public/sprites/themes/noel/boss_tailles/` (une sheet + un `.directions.json` par variante, même format que les sheets
du jeu : une ligne par direction dans l'ordre `DIRECTIONS`, colonne 0 = rotation fixe, puis walk, attack, death).
**Pas encore branchés dans le jeu** : aucune entrée de manifeste ne les cite.

Méthode (économe, 2 à 3 générations par variante) :
1. `edit-image-pixen` (1 génération) sur la rotation sud du personnage d'origine, redessinée sur un canevas de
   32 (bébé), 48 (moyen), 64 (grand) ou 96 px (giga) ; prompt « MINI BABY / MEDIUM / GRAND / GIGA version… keep exactly
   the same design: … ». Les premiers bébés de DJ Grelot, Triple T, Mr Fridge et du Grunch étaient devenus des bébés
   humains : refaits avec « tiny chibi BABY version of this same … Not a human baby ».
2. `create-character-v3` en mode référence (1 génération, 2 pour le giga) : 8 rotations + squelette.
   Exceptions : Chad bébé et Chad giga sont des `create-character-state` du personnage de Clément (10 et 15 générations,
   essais du début avant de trouver la méthode ci-dessus).
3. Animations `POST /characters/animations` sur 5 directions (sud, sud-est, est, nord-est, nord) ; ouest, sud-ouest et
   nord-ouest sont des miroirs faits à l'assemblage (Triple T et DJ Grelot changent donc de main de ce côté-là).
   - Chad et le Grunch : gabarits `running-6-frames`, `cross-punch` (hit 3), `falling-back-death`.
   - DJ Grelot, Triple T, Mr Fridge, Patate : v3 6 images (`keep_first_frame: false`), prompts « always holding the
     … in one hand » pour le bâton et la batte (les gabarits les gomment) ; la Patate n'a pas de squelette (`custom`).
   - Mort seulement pour Chad giga, Chad grand et le Grunch giga (quota épuisé).
   Coût : 1 génération par direction, 2 en v3 sur un giga (cases de 128 à 136 px).
4. Le Grunch part du personnage hero_gobbo (vert) : en jeu, la règle `recolor` de `hero_grunge` le passera en violet
   et gris comme aujourd'hui, à condition de la recopier sur l'entrée de la variante.

Pour en brancher une : entrée `spritesheet` dans le manifeste du thème (url, `frameWidth`/`frameHeight` du sidecar,
`directions: 8`, animations du sidecar, `size` en unités monde), puis l'utiliser comme `visual`. Il leur manque
cheer, toast, sulk, guard, stroll, throw et les poses de signature (danse, bouderie, lunettes, tête qui roule) : à générer
avec le quota de demain avant de les mettre en combat.

Environ 380 générations au total (quota du 02/12 vidé, 5 restantes).

| Héros | Taille | Fichier | Canevas / cases | Animations (images) | character_id |
| --- | --- | --- | --- | --- | --- |
| Chad | bebe | `chad_bebe.png` | 32 px / cases 32 px | walk 6, attack 6 | 606d4b09-6c5f-4b64-abab-441aaa32e35f |
| Chad | moyen | `chad_moyen.png` | 48 px / cases 48 px | walk 6, attack 6 | b31c5a17-7df1-44c3-9cc7-ec61967df88c |
| Chad | grand | `chad_grand.png` | 64 px / cases 64 px | walk 6, attack 6, death 7 | 3003dc14-a109-449e-a619-c33f6bf08500 |
| Chad | giga | `chad_giga.png` | 96 px / cases 96 px | walk 6, attack 6, death 7 | a6b8a4a4-0b20-428b-9e55-55e10fff16fb |
| DJ Grelot | bebe | `dj_bebe.png` | 32 px / cases 44 px | walk 6, attack 6 | 513b1906-3ad6-4700-8474-a2dd59941a08 |
| DJ Grelot | moyen | `dj_moyen.png` | 48 px / cases 68 px | walk 6, attack 6 | 9fe2736c-7d3e-448d-b688-c8abf8574ede |
| DJ Grelot | grand | `dj_grand.png` | 64 px / cases 84 px | walk 6, attack 6 | e3dfef91-b324-414e-9ec2-d7c940d3c679 |
| DJ Grelot | giga | `dj_giga.png` | 96 px / cases 136 px | walk 6, attack 6 | 134c938c-3e78-4574-b8b1-a31def2105b5 |
| La Patate Raclette | bebe | `patate_bebe.png` | 32 px / cases 40 px | walk 6, attack 6 | 5ff1ef46-8985-43f8-a008-5fabfdb902b1 |
| La Patate Raclette | moyen | `patate_moyen.png` | 48 px / cases 60 px | walk 6, attack 6 | 329ef4bc-6cf6-41b7-8d78-21fc44340f34 |
| La Patate Raclette | grand | `patate_grand.png` | 64 px / cases 84 px | walk 6, attack 6 | c1161236-380d-4018-9059-8fb5c04cb098 |
| La Patate Raclette | giga | `patate_giga.png` | 96 px / cases 128 px | walk 6, attack 6 | 49525e0a-7c0d-473a-8833-982e7ea52e9e |
| Triple T | bebe | `triple_t_bebe.png` | 32 px / cases 48 px | walk 6, attack 6 | 4087c04b-e1a2-4a90-b647-c951697251fc |
| Triple T | moyen | `triple_t_moyen.png` | 48 px / cases 68 px | walk 6, attack 6 | f817c1ee-42fd-4f7e-b931-ce45a4524fed |
| Triple T | grand | `triple_t_grand.png` | 64 px / cases 88 px | walk 6, attack 6 | 2359a434-0f98-44cb-8faf-3b6234291337 |
| Triple T | giga | `triple_t_giga.png` | 96 px / cases 132 px | walk 6, attack 6 | 475d52e7-882b-420a-8be0-1749db99c3b1 |
| Mr Fridge | bebe | `glacon_bebe.png` | 32 px / cases 44 px | walk 6, attack 6 | 665e4283-2734-4109-b8f9-011465f4b27c |
| Mr Fridge | moyen | `glacon_moyen.png` | 48 px / cases 68 px | walk 6, attack 6 | 7f23707c-782b-49d3-8078-8c9e961f052d |
| Mr Fridge | grand | `glacon_grand.png` | 64 px / cases 88 px | walk 6, attack 6 | 56210097-aaf6-45a6-b4e9-76b9238036c3 |
| Mr Fridge | giga | `glacon_giga.png` | 96 px / cases 136 px | walk 6, attack 6 | 465a0568-b8a7-47db-9d50-89deba231cff |
| Le Grunch | bebe | `grunch_bebe.png` | 32 px / cases 32 px | walk 6, attack 6 | d1dbd8bf-9010-4e92-9ac7-ea7b9ec0d355 |
| Le Grunch | moyen | `grunch_moyen.png` | 48 px / cases 48 px | walk 6, attack 6 | 4915bd9d-957e-4f8e-8d50-206b06d2ac1f |
| Le Grunch | grand | `grunch_grand.png` | 64 px / cases 64 px | walk 6, attack 6 | 5f50b9d9-64f6-451b-9887-a711b8ec7512 |
| Le Grunch | giga | `grunch_giga.png` | 96 px / cases 96 px | walk 6, attack 6, death 7 | b9e5cd99-7e77-43b9-bf43-24bed3e977ed |

### Attaque du géant (Mode géant de Chad, 05/12/2026)

`chad_giga.png`, colonnes 7 à 12 (animation `attack`, hit 4) : la frappe en cône « giant cone sweep » remplace le
cross-punch (la direction sud ne bougeait presque pas). `create-character` animations en v3 sur le personnage
a6b8a4a4-0b20-428b-9e55-55e10fff16fb, groupe 8ce87d9f-99cc-471c-a247-c3bad353345e, 6 images sans image de départ,
5 directions (est refaite une fois : il se retournait), ouest / sud-ouest / nord-ouest en miroir ; images de 132 px
recalées sur la rotation fixe (bas et centre) puis coupées à 96 px. 12 générations.
