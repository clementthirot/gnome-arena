# Gnomes vs Gobelins — l'arène feuilleton

Une mêlée autonome de 2 × 50 unités au format vertical 9:16, avec des héros nommés, des talents cachés
votées par le public et des incidents d'arène. Les personnages sont des sprite sheets animées de
remplacement, générées à partir de silhouettes, en attendant les sprites PixelLab
(voir [docs/sprites.md](docs/sprites.md) : `npm run sprites -- check` puis `import`).

Les réglages fins du comportement (variations aléatoires, distances des tireurs, charge, fuite,
murs, cadence des incidents…) sont dans `src/data/battle.json` (`rules.tuning` et `events`).

## Lancer

```bash
npm install
npm run dev          # http://localhost:5173 ouvre la régie ; l'arène seule : http://localhost:5173/?seed=1
npm test             # déterminisme, données, mêlée vivante, durée, effets, arcs
npm run bench        # mode accéléré sans rendu (100 seeds)
npm run episode      # état de l'arc en cours
npm run sprites      # vérifie les sprite sheets de public/sprites
npm run audit        # assets utilisés / orphelins / doublons (--write : docs/audit-assets.md)
```

### Dans le navigateur

| URL | Effet |
| --- | --- |
| `?seed=53` | rejoue exactement le combat 53 |
| `?arc=arc1&ep=3` | épisode 3 de l'arc : sa seed, ses héros, leurs talents, les événements maître du jeu, et la carte de vote en fin |
| `?kind=official&day=7` | type de vidéo et badge : `official` (« ÉPISODE OFFICIEL — JOUR 7 — VOTE », porte le vote), `training` (autre seed, sans vote), `replay` (ralenti du meilleur moment), `gag` (extrait court) ; `?close=18:00` heure de clôture affichée |
| `?talents=carl:t_onde+t_colere` | donne des talents cachés à la main (essais) ; liste par héros dans `src/data/talents.json` |
| `?vote=kevin,snik` | héros proposés sur la carte de vote (aperçu sans arc) |
| `?record=1` | un clic lance l'enregistrement (vidéo 1080 × 1920 avec le son, webm), téléchargé à la fin de l'écran de vote |
| `?biome=neige` | biome de l'arène : `sable`, `foret`, `neige` (glissante), `volcan` |
| `?up=bob:magic_sword+grenades,snik:laser_goggles` | équipe des héros à la main (essais) |
| `?speed=4` | affichage accéléré |
| `?theme=noel` | thème visuel (mêmes règles, autres assets) : voir docs/sprites.md, « Thèmes ». Noël par défaut ; `?theme=base` pour Gnomes vs Gobelins |
| `?scene=piles` | scénette d'ouverture (hook) : id dans `src/data/scenettes.json` ; dans un arc, choisie dans la régie (réglages, « Scénette d'ouverture »), sinon elle tourne avec l'épisode |
| `?intro=slow` | intro (titre, face-à-face, révélation) au ralenti ×0,4 pour l'inspecter ; `?intro=0` la passe |
| `?prev=kevin:t_etoile:120` | simule le vote de l'épisode précédent (héros, talent débloqué, voix) pour voir la révélation d'ouverture sans arc |
| `?safe=1` | dessine la zone sûre retenue (union prudente TikTok / Reels / Shorts) ; `?safe=tiktok`, `reels`, `shorts` ou `all` : masques de chaque plateforme (voir `src/render/safeZone.ts`) |
| `?eggs=1` | force les easter eggs (public qui explose, ola, empereur qui tombe…) pour les vérifier |
| `?mode=bench&runs=100&from=1` | mode accéléré dans un Web Worker, avec liens « voir » et « enregistrer » vers les meilleures seeds |

Pendant un combat : `Espace` pause, `1` `2` `4` `8` vitesse, `M` couper le son
(le son démarre au premier clic ou à la première touche, règle des navigateurs).
Pendant un enregistrement, garder l'onglet visible : un onglet caché n'affiche plus d'images.

## Charte visuelle

`docs/charte.md` fait foi (palette, contour, cadres, échelle des pixels, Pixelify Sans nette, hiérarchie des textes,
économie d'assets) ; sa traduction en code est `src/render/charte.ts`. Agents de contrôle dans `.claude/agents/` :
directeur artistique UI, game designer, relecteur (bloque ce qui sort de la charte).

## Régie

`http://localhost:5173/regie.html` (serveur de dev lancé) prépare un épisode sans ligne de commande, avec l'arène toujours visible à droite
(séparation à glisser, ou boutons 2/3, 3/4, 4/5). L'aperçu suit le formulaire en direct : réglages, seed choisie,
héros proposés au vote, même avant d'enregistrer (case « sans intro » pour aller vite).

0. **Journée de publication** : heure de clôture du vote et nombre de satellites. Une fois l'épisode officiel figé,
   liens d'enregistrement pour l'officiel, le replay, les entraînements (seeds choisies par le scout, fins variées) et
   le gag. Les satellites ne touchent jamais à l'arc et finissent sur « Vote dans l'épisode du jour ! ».
1. **Prochain épisode** : lancer le scout (Web Worker), cliquer une seed dans le tableau. Les seeds qui
   finissent comme l'épisode précédent (retournement, héros seul contre tous, écrasement…) sont pénalisées.
2. Cocher les héros du camp perdant proposés au vote (1, 2, 3) : celui qui vient de débloquer un talent et ceux qui
   n'en ont plus sont décochés d'office, on peut les remettre à la main. Un seul héros : talent débloqué sans vote.
3. **Aperçu** ouvre le combat ; **Figer l'épisode** l'écrit dans l'arc (avec la copie des talents actifs) et ouvre la page d'enregistrement.
4. Après publication, saisir les voix ou coller les exports de commentaires (officiel et satellites, numéros ou noms
   des héros, une voix par auteur), puis valider.
4 bis. **Maître du jeu** : choisir un héros et un événement (`src/data/gmEvents.json` : malédiction qui retire son
   dernier talent, gros rhume…), confirmer. Il touche le prochain épisode, est annoncé dans le bandeau au début du
   combat et enregistré dans l'arc. La régie ne déclenche jamais rien seule.
5. **Réglages de l'arc** : biome, effectifs par camp, incidents par minute et poids de chaque incident,
   probabilités des gags. Ils s'appliquent au prochain épisode ; chaque épisode figé garde sa copie, donc les
   épisodes publiés restent rejouables à l'identique.
6. **Fin d'arc** : clore l'arc, en créer un nouveau (héros, biome).

Les fichiers d'arc sont lus et écrits par un petit relais du serveur Vite (`vite.config.ts`), qui les valide avant d'écrire.

## Boucle d'un épisode en ligne de commande

```bash
npm run episode -- scout                 # 1. simule 100 seeds avec l'état actuel des héros, classe les plus spectaculaires
npm run episode -- plan --seed 3047      # 2. fige l'épisode : vainqueur vérifié, héros du camp perdant proposés au vote
                                         #    (--candidates kevin,bob pour choisir à la main)
# 3. ouvrir l'URL affichée avec &record=1 : la vidéo se télécharge à la fin de la carte de vote
# 4. publier, laisser voter en commentaire
npm run episode -- vote --votes 120,340,95          # 5a. saisir les comptes
npm run episode -- vote --comments export.txt       # 5b. ou compter un export de commentaires (une voix par auteur)
npm run episode -- unvote               # annule le dernier vote compté (tant que l'épisode suivant n'est pas figé)
npm run episode -- gm --event malediction --hero kevin   # événement maître du jeu sur le prochain épisode
npm run episode -- status                # état des héros, rapport de force, alerte si l'arc devient prévisible
npm run episode -- close                 # fin d'arc ; new-arc --id arc2 pour la suite
```

**Talents cachés** (brief du 30/11/2026). Le vote porte sur un héros du camp perdant (« Débloque le talent caché
de… ») : le gagnant débloque son talent suivant à l'épisode d'après. Chaque héros a une liste ordonnée de 4 talents
et 1 ou 2 en réserve (`src/data/talents.json`), débloqués dans l'ordre ; un talent est un équipement ordinaire fait
de briques d'effets existantes, sans accessoire : il se voit dans son animation. Un héros qui vient de débloquer un
talent n'est pas proposé au vote suivant. Un vote 0/0/0 est refusé ; à égalité de voix, le plus petit numéro gagne.
Un match nul n'a pas de vote : choisir une autre seed.

À l'écran, un talent se prépare au moins 1 s (`tuning.talentWindup`, déterministe) : zoom sur le héros, aura
scintillante pendant la préparation et toute la durée du talent, barre d'énergie sous la barre de vie s'il dure.
Deux talents en même temps : un seul zoom, sur le plus avancé dans la liste du héros, et jamais deux zooms à moins
de `staging.talent.minGap` secondes.

Déroulé de la vidéo : badge dès la première seconde, scénette d'ouverture (et révélation du talent débloqué au vote
précédent), combat, célébration courte (1 à 2 s), puis la carte de vote : cadeaux qui s'ouvrent sur les héros du
camp perdant, numérotés, une ligne par héros (« 12 K.O. »), appel au vote en commentaire et heure de clôture. Un
rideau se ferme et se rouvre sur la première image : la vidéo boucle. L'ancienne intro longue reste disponible avec
`staging.intro: "classic"` dans le manifeste.

Les arcs sont des fichiers JSON dans `src/data/arcs/` : les talents à l'épisode N se reconstruisent à partir des votes
précédents et des événements maître du jeu, et chaque épisode figé en garde une copie, donc chaque épisode publié reste
rejouable à l'identique. Les arcs à l'ancien format (vote pour une upgrade) sont refusés : repartir d'un arc sans épisode.

### Pack Noël « Calendrier de l'Avent »

Lutins contre Vilains, mêmes règles : six héros propres au pack, en trois paires miroirs, chacun avec une signature
unique décrite en JSON (equipment.json) : cogneurs Karl le Méga lutin (mode Giga une fois par combat, sous 25 % de PV)
et Le Mimique (avale un lutin et le recrache) ; renverseurs Triple T (coup de batte en zone) et Gros Glaçon (roulade de
billard qui rebondit sur les murs) ; contrôleurs Le Pain d'épices mage et Le Grunge (nuage « POUF ! » qui transforme
3 à 5 ennemis, réglages identiques, seul le skin change). Briques moteur réutilisables : `roll`, `swallow`, `buff`,
`transform` (minTargets), et pour toute capacité `maxUses`, `windup` (anticipation), `trigger.hpBelow`.
`npm run signatures` compte leur fréquence et leur effet par héros. Upgrades rhabillées et deux nouvelles (Boule à neige géante, Grelots du
traîneau), arène enneigée, cadeaux qui s'ouvrent à la place des rouleaux. Gnomes contre Gobelins reste l'arc par défaut.

```bash
npm run episode -- close                                  # un seul arc ouvert à la fois
npm run episode -- new-arc --id noel --theme noel         # roster et biome du thème
npm run bench -- --heroes carl,triple_t,pain_epices,mimic,glacon,gobbo --biome noel   # équilibre du pack
```

Aperçu sans arc : `?theme=noel`. Détails des assets et prompts : `docs/sprites.md`.

### Mode accéléré en ligne de commande

```bash
npm run bench -- --runs 200 --from 1 --top 10
npm run bench -- --set battle.rules.damageScale=0.3 --set units.gnome_archer.damage=9
npm run bench -- --up grok:laser_goggles          # poids d'une upgrade sur le rapport de force
npm run bench -- --biome neige                    # un autre biome
```

`--set` teste un réglage sans modifier les JSON (les éléments de tableau sont désignés par leur `id`).

## Organisation

| Dossier | Rôle | Règle |
| --- | --- | --- |
| `src/data` | JSON + schémas Zod, arcs | toute donnée est validée avant usage |
| `src/sim` | moteur : pas fixe 30 Hz, seed, ciblage, recul, rôles, moral, effets, incidents, zone | pas de Phaser, pas de `Math.random`, pas de `Math.sin/cos/hypot/pow` (voir `detmath.ts`) |
| `src/render` | scènes Phaser, manifeste d'assets, placeholders, briques d'animation, effets visuels | lit le moteur, ne change pas les règles |
| `src/capture` | enregistrement vidéo du canvas | — |
| `src/tools`, `scripts` | mesures, mode accéléré, worker, CLI des épisodes | — |
| `tests` | Vitest | — |

Le moteur n'utilise que des opérations exactement arrondies partout : une seed mesurée en ligne de
commande donne le même combat dans Chrome, Firefox ou Safari.

## Ajouter du contenu (JSON uniquement)

Pour une nouvelle brique d'effet, un nouveau champ d'équipement ou une signature de héros qui demande du code :
[docs/extending.md](docs/extending.md).

- **Une unité** : `src/data/units.json`, son effectif dans `battle.json > armies`, sa clé visuelle dans le manifeste.
- **Un héros** : `src/data/heroes.json` (unité de base, personnalité fixe, multiplicateurs), puis l'ajouter à l'arc.
- **Un équipement** : `src/data/equipment.json` — stats, attaque spéciale composée d'effets, raté éventuel (`misfire` : allié, soi-même ou au hasard) — et son accessoire dans `manifest.accessories`.
- **Un incident d'arène** : `src/data/events.json` — poids, moment d'apparition, cible (`densest`, `hero`, `random_unit`, `random_point`), télégraphe, effets.
- **Un rendu d'effet** : `manifest.effects` (trait, boule, anneau, flaque, éclair, étincelles).
- **Une capacité propre à un héros** : un équipement `"innate": true` listé dans `heroes[].upgrades` (jamais votable, pas d'accessoire).
  `"roleSpell": false` sur le héros retire le sort de son rôle de base quand ses capacités le remplacent.
- **Un pack de thème** : héros `"active": false`, upgrades `"pack": "<id>"` (hors du pool de base), puis
  `src/render/themes/<id>.json` (roster, biome, pool, libellés, assets). Voir `docs/sprites.md`, section Thèmes.

Effets disponibles : `damage` (ponctuel ou de zone, tir allié possible), `projectile` (contient d'autres effets à l'impact,
peut tomber du ciel avec `fromSky`), `ricochet` (rebonds en chaîne), `beam` (rayon qui traverse l'arène et rebondit sur les murs),
`launch` (projette dans les airs), `spawn` (renforts qui sautent des gradins, ou invocations autour du lanceur avec `"from": "source"`),
`transform` (change les unités les plus proches en objet inerte pendant `duration`, jamais les héros par défaut), `knockback`, `slow`.
Les effets de zone peuvent se centrer sur le lanceur (`"at": "self"`, le tourbillon de l'épée) et un rayon peut se charger avant de frapper (`delay`). Une boule de feu = un `projectile` qui déclenche un `damage` de zone.

## Mécaniques

- **Machine à états** : choisir une cible → se rapprocher → attaquer, fuir (panique), mort.
- **Recul** à chaque coup, divisé par la masse ; les charges projettent les voisins.
- **Attaquants limités** par cible ; une unité bloquée derrière la foule change de cible.
- **Rôles** : fantassin, archer (garde ses distances, se bat s'il est acculé), chargeur, tirailleur.
- **Personnalités** : tendances probabilistes ; les héros gardent la leur d'un combat à l'autre.
- **Moral** : panique et fuite sous le seuil, poursuites.
- **Rage du camp mené** (`rules.underdog`) : garde des retournements possibles.
- **Incidents** : météore qui tombe du ciel et projette tout le monde, chute de roche sur la mêlée, boule de feu, éclair en chaîne sur un héros, flaque de boue ; plus fréquents quand l'arène rétrécit.
- **Unités en l'air** : projetées par un météore, une charge ou un K.O. aérien, elles volent loin, ne combattent plus pendant le vol et restent étourdies à l'atterrissage. Les héros vaincus s'envolent toujours, les troupes de temps en temps (`rules.tuning.koLaunch`).
- **Rebonds** : un gros recul fait sauter l'unité, qui rebondit au sol tant qu'elle retombe vite (`rules.tuning.bounce`).
- **Supporters** : de temps en temps, des spectateurs sautent le muret et rejoignent un camp, ou le camp mené (jusqu'à 58 s).
- **Fin maîtrisée** : un gaz toxique sort des conduits et resserre l'arène de 23 s à 39 s ; victoire aux PV restants à 48 s (combat d'environ 40 s, une minute avec l'intro et la fin).

## Gags (moteur, rares, probabilité et plafond par combat dans `battle.json > gags`)

- **Bowling** (permanent) : une unité qui retombe repousse et étourdit ceux sur qui elle tombe.
- **Choc de têtes** : deux chargeurs qui se percutent restent assommés (« BONK ! »).
- **Victoire prématurée** : une unité à l'écart danse après un K.O., jusqu'au prochain coup.
- **Arme perdue** : l'arme s'envole, l'unité court la ramasser.
- **Le public lance** des tomates, des chaussures et des bombes (incidents d'arène, effet `stun`).

## Unités spéciales et déploiement (0 par défaut)

- Rôle **lanceur de sorts** symétrique (mage gnome, sorcier gobelin) : le sort est une liste d'effets en JSON.
- `battle.json > deployment` : réserve qui entre en seconde vague, troupes qui contournent par les flancs.
  Option de test : activées ensemble (30 %), elles déséquilibrent (65/35), parce que la réserve retient d'abord les tireurs.
- `src/data/biomes.json` : décor, ambiance (feuilles, neige, braises), glisse, poids des incidents.

## Mise en scène (rendu uniquement, réglable dans `manifest.staging`)

- **Même seed = même vidéo** : le hasard du rendu (débris, objets perdus, gags visuels) est tiré de la seed (`render/random.ts`).
- **Intro** : fanfare, titre qui tombe en rebondissant, « Épisode N », héros, prono « Qui va gagner ? », 3-2-1 COMBAT.
- **Empereur** dans sa loge : lance le combat, porte les annonces du commentateur (premier sang, triple K.O.,
  héros en feu, retournement), pouce levé vers le vainqueur, présente la roulette des upgrades.
- **Juice** : arrêt sur image aux gros impacts, étirement au décollage, étoiles au-dessus des étourdis, sueur des fuyards,
  débris (dents, mottes), bonnets et casques perdus, flèches plantées, flaques qui sèchent et virent au brun.
- **Barre de rapport de force** en haut de l'écran (PV restants de chaque camp).
- **Fin** : ralenti sur le dernier K.O., l'arène continue de vivre, bannières, confettis, spectateur récurrent au chapeau jaune
  qui finit toujours touché ; carte de vote avec portrait, rouleaux façon machine à sous, K.O. cumulés de l'arc, raté de l'épisode.
- **Son** synthétisé (WebAudio) par défaut : jingle, compte à rebours, boucle musicale, coups, explosions, laser, public, signatures des héros. Chaque son a un emplacement dans `src/render/audio.manifest.json` où un fichier de `public/audio/` remplace le synthé : voir [docs/audio.md](docs/audio.md).

- **Présentation des héros** avant « COMBAT ! » : nom, surnom, upgrades portées.
- **Caméra** : zoom bref sur un héros qui tombe, un duel de héros gagné, un tir raté, et suivi continu d'un héros seul contre trois ennemis ou plus. L'interface reste fixe (seconde caméra). Les charges de héros sont désactivées par défaut (`triggers.heroCharge`).
- **Public touché** : flèches ratées, explosions au bord et rayons qui finissent dans le muret atteignent les spectateurs.
- **Gaz** : bouffées vertes crachées par 8 conduits dans les murets (`staging.gas`).
- **Morts trash** : gouttes de sang aux coups, petite flaque sous chaque corps (`staging.gore`, désactivable).
