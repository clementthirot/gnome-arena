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
| `?arc=arc1&ep=8` | manche 8 de l'arc (jour 2, manche 3) : sa seed, ses héros, leurs talents, les événements maître du jeu, le compteur de la série et la carte de vote en fin |
| `?round=5&day=2&score=2-2` | compteur de manche sans arc (« MANCHE 5 · LUTINS 2 – 2 VILAINS », ici match décisif) ; `?close=23:00` heure de clôture du vote affichée |
| `?talents=carl:t_onde+t_colere` | donne des talents cachés à la main (essais) ; liste par héros dans `src/data/talents.json` |
| `?record=1` | un clic lance l'enregistrement (vidéo 1080 × 1920 avec le son, webm), téléchargé à la fin de l'écran de vote |
| `?render=1` | rendu hors écran image par image, piloté par `npm run render` (la page attend ses ordres) |
| `?biome=neige` | biome de l'arène : `sable`, `foret`, `neige` (glissante), `volcan` |
| `?up=bob:magic_sword+grenades,snik:laser_goggles` | équipe des héros à la main (essais) |
| `?speed=4` | affichage accéléré |
| `?theme=noel` | thème visuel (mêmes règles, autres assets) : voir docs/sprites.md, « Thèmes ». Noël par défaut ; `?theme=base` pour Gnomes vs Gobelins |
| `?scene=piles` | scénette d'ouverture (hook) : id dans `src/data/scenettes.json` ; dans un arc, choisie dans la régie (réglages, « Scénette d'ouverture »), sinon elle tourne avec l'épisode |
| `?intro=slow` | intro (titre, face-à-face, révélation) au ralenti ×0,4 pour l'inspecter ; `?intro=0` la passe |
| `?prev=kevin:t_etoile:2-3` | simule le vote de la veille (héros, talent débloqué, score de la série) pour voir la révélation de la manche 1 sans arc |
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

`http://localhost:5173/regie.html` (serveur de dev lancé) prépare une journée de 5 manches sans ligne de commande,
avec l'arène toujours visible à droite (séparation à glisser, ou boutons 2/3, 3/4, 4/5). L'aperçu suit le formulaire.

1. **Vote du jour** (quand une journée a ses 5 manches) : coller les exports de commentaires des 5 vidéos, un champ
   par plateforme, puis « Compter » : voix par héros et par plateforme (une voix par personne et par plateforme sur la
   journée, noms et surnoms reconnus sans majuscules ni accents), totaux corrigeables à la main, aperçu du héros
   récompensé. Rien n'est écrit avant « Valider le vote ».
2. **Prochaine journée** : « Composer la journée » lance le scout (Web Worker) et choisit les 5 combats : suspense de
   la série (idéalement 2–2 avant la manche 5, jamais 3–0 après trois), pas deux fins semblables d'affilée, combats
   sans temps mort de plus de 12 s favorisés, et jamais une vidéo de moins d'une minute (scénette + manche + crédits
   de fin ≥ 61 s : combat d'au moins `MIN_FIGHT` s, voir `src/tools/metrics.ts`). Une série à 3–0 se joue comme les autres. Aperçu de chaque manche, puis « Figer la journée » (tout ou rien).
3. **Publication du jour** : pour chaque manche, son heure, son lien d'enregistrement (fichier `arc-jDD-mR-seedX`),
   sa légende prête à copier ou à télécharger (jamais le vainqueur). À programmer ensuite dans Buffer.
4. **Maître du jeu** : un héros et un événement (`src/data/gmEvents.json`), sur toute la prochaine journée, annoncé
   dans le bandeau et enregistré dans l'arc. La régie ne déclenche jamais rien seule.
5. **Réglages de l'arc** : biome, effectifs, incidents, gags, et « Horaires et légendes » (heures des 5 manches,
   espacées d'au moins 2 h, clôture du vote, plateformes, hashtags). Les réglages s'appliquent à la prochaine journée ;
   chaque manche figée garde sa copie, donc rejouable à l'identique.
6. **Fin d'arc** : clore l'arc, en créer un nouveau (héros, biome).

Les fichiers d'arc sont lus et écrits par un petit relais du serveur Vite (`vite.config.ts`), qui les valide avant d'écrire.

## Boucle d'une journée en ligne de commande

```bash
npm run episode -- scout                 # 1. compose les manches restantes de la journée (suspense de la série)
npm run episode -- plan                  # 2. les fige (ou --seeds 2001,2004,...) ; légendes dans publication/<arc>/jour-DD/
npm run render -- --day 3                # 3. rend les 5 vidéos avec le son + publication.json, descriptions.txt, zip
                                         #    (out/<arc>-jourDD/ ; --manche 2 pour n'en refaire qu'une)
npm run episode -- vote --comments tiktok=tt.txt,youtube=yt.txt   # 4. compte (rien n'est écrit)
npm run episode -- vote --comments tiktok=tt.txt,youtube=yt.txt --yes   # puis valide ; --set grunge=12 corrige un total
npm run episode -- unvote               # annule le dernier vote validé (tant que la journée suivante n'a pas commencé)
npm run episode -- gm --event malediction --hero kevin   # événement maître du jeu sur la prochaine journée
npm run episode -- status                # journées, séries, talents, rapport de force
npm run episode -- close                 # fin d'arc ; new-arc --id arc2 pour la suite
```

**Journée en 5 manches** (brief du 30/11/2026). Chaque vidéo est une manche qui compte ; le camp qui gagne le plus de
manches gagne la journée (ex. 3–2). Les talents ne changent qu'entre deux journées. Le vote porte sur toute la
journée : « Quel héros mérite son talent caché ? Écris son nom ! ». Le héros le plus cité, tous camps confondus,
reçoit le talent (égalité : le plus de K.O. sur la journée ; règle du 03/12/2026). Seul un héros qui a tout débloqué
passe son tour. Le menu « Héros récompensé » de la régie (ou `--hero`) permet d'en imposer un autre en cas d'égalité. La révélation se fait en manche 1 du lendemain,
pendant le dézoom de la scénette (« Hier, les vilains ont perdu 2–3. Vous avez choisi le Grunge ! »).

Chaque héros a une liste ordonnée de 4 talents et 1 ou 2 en réserve (`src/data/talents.json`), débloqués dans
l'ordre ; un talent est un équipement ordinaire fait de briques d'effets existantes. Surnoms reconnus dans les
commentaires : `aliases` dans `src/data/heroes.json`. Une manche doit avoir un vainqueur : un match nul est refusé.

À l'écran, un talent se prépare au moins 1 s (`tuning.talentWindup`, déterministe) : zoom sur le héros, aura
scintillante pendant la préparation et toute la durée du talent, barre d'énergie sous la barre de vie s'il dure.

Déroulé de la vidéo (≈ 4 s d'accroche) : compteur de la série dans le décor dès la première image, scénette en plan
serré (deux répliques enchaînées, ombre du projectile qui grandit, BONK, silence, dézoom), « Qui va gagner ?
Commente ! », combat (un temps fort toutes les 8 à 10 s, `battle.events.highlightGap`), point ajouté au compteur,
puis la carte de vote (six héros, portrait et grand nom, score de la série, heure de clôture). Un rideau se ferme et
se rouvre sur la première image : la vidéo boucle. Manche 5 à 2–2 : carton « MATCH DÉCISIF ! ».

Les arcs sont des fichiers JSON dans `src/data/arcs/` (manches, et bilan de chaque journée : score, votes par
plateforme, héros récompensé). Les arcs à l'ancien format (un vote par épisode) sont refusés : repartir d'un arc sans
manche.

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

## Procédure de publication (une journée de 5 manches)

Pas d'extrait à découper : chaque vidéo est un combat complet d'environ une minute (scénette, manche, crédits de
fin), et le scout choisit les meilleurs combats avant l'enregistrement.

1. **Lancer le serveur** sur le Mac : `npm run dev`, puis ouvrir la régie (`http://localhost:5173/regie.html`). Tout se
   passe dans l'onglet **Publication**, qui reprend ces étapes numérotées et montre l'étape en cours. Les autres onglets :
   Réglages (arène, effectifs, incidents, gags, horaires et légendes), Arc (état, journées passées, maître du jeu, fin
   d'arc et nouvel arc), Son, Mécaniques, et Données (export/import, version en ligne seulement).
2. **Valider le vote de la veille** (étape 1, « Vote du jour ») s'il y en a un : coller les commentaires des 5 vidéos,
   un champ par plateforme, « Compter », vérifier le tableau, « Valider le vote ». Le talent gagné joue dès la manche 1.
3. **« Composer la journée »** : le scout simule une soixantaine de combats en quelques secondes et garde les 5
   meilleurs (suspense de la série, fins variées, pas de temps mort, au moins une minute de vidéo). Aperçu de chacun.
4. **« Figer la journée »** : les 5 manches sont écrites dans l'arc, rejouables à l'identique.
5. **Rendre les vidéos** : dans « Publication du jour », « ▶ Rendre les vidéos du jour N » fabrique les 5 manches avec
   le son, sans onglet à garder ouvert, puis le navigateur télécharge le zip (voir « Rendu automatique » plus bas).
   Secours : chaque manche garde son lien « ● Enregistrer » (enregistrement en temps réel, `.webm`).
6. **Publier** : chaque manche a sa légende (bouton « Copier » ou fichier `.txt`) et son heure de publication
   (onglet Réglages, « Horaires et légendes », par défaut 9 h, 12 h, 15 h, 18 h, 21 h ; vote clos à 23 h). Programmer les 5
   vidéos dans Buffer.

En ligne de commande, `npm run episode -- plan` fige la journée et écrit les légendes et les liens d'enregistrement
dans `publication/<arc>/jour-DD/`.

### Rendu automatique (`npm run render`)

```bash
npx playwright install chromium            # une seule fois (ffmpeg est fourni par la dépendance ffmpeg-static)
npm run render -- --arc arc1 --day 3       # toutes les manches figées de la journée 3
npm run render -- --day 3 --manche 2       # ne refait que la manche 2 (le manifeste reprend les autres)
npm run render -- --day 3 --figer          # fige d'abord la journée si besoin (= episode plan), puis rend
```

Le moteur est déterministe : rien ne tourne en temps réel. Un Chromium sans fenêtre ouvre chaque manche avec
`?render=1` ; la page n'avance que sur ordre du script, d'un pas fixe de 1/30 s par image (horloges de la page
remplacées : `src/capture/virtualTime.ts`), et chaque image part directement à ffmpeg. Une machine lente donne la même
vidéo, plus lentement (≈ 2 à 5 min par manche). Le son est calculé hors ligne au même rythme (contexte audio hors ligne,
même moteur et même mixage que dans le navigateur), puis collé à la vidéo : rien ne passe par la carte son.
Les volumes de la régie gardés dans le navigateur ne s'appliquent pas : c'est le mix de `audio.manifest.json`.

Sorties, dans `out/<arc>-jourDD/` : `jourDD-mancheN.mp4` (1080 × 1920, 30 i/s, H.264 yuv420p, AAC 48 kHz, faststart ;
débit plafonné à 8 Mbit/s, `--maxrate` et `--crf` pour régler), `publication.json` (une entrée par vidéo : fichier,
durée, héros du pouvoir du jour, question du vote, heure de sortie, textes YouTube/TikTok/Instagram, `url` vide à
remplir au dépôt), `descriptions.txt` (les mêmes textes, prêts à copier) et `<arc>-jourDD.zip`. Les textes viennent
du gabarit `src/data/publication.json` (champs `{entete}`, `{score_lutins}`, `{question}`, `{cloture}`… listés en tête du
fichier) : le modifier suffit, sans toucher au code. Le script vérifie que chaque vidéo compte exactement ses images
(durée × 30) et prévient si un épisode ne se rejoue plus comme figé.

Chaque vidéo reçoit aussi son affiche de couverture, `jourDD-mancheN-affiche.png` (champ `cover` de
`publication.json`, incluse dans le zip ; `--sans-affiche` pour s'en passer).

### Affiche de couverture (`affiche.html`)

`affiche.html` (lien « 🎬 Affiche de couverture » dans l'onglet Publication de la régie, et en ligne sur GitHub Pages)
compose une image 1080 × 1920 comme une affiche de cinéma : le héros du pouvoir du jour en vedette (sheet giga de
`boss_tailles`), ses deux coéquipiers de chaque côté, le camp adverse qui plane en ombre au-dessus, l'accroche en grosse
légende sous une rangée « JOUR N » en grand + panneau de score de la série en grand (avant la manche, jamais le
résultat ; 0–0 pour la journée entière ; « MANCHE k/5 » sous le panneau), l'étiquette « NOM · POUVOIR » et « LUTINS VS VILAINS ». Vedette, pouvoir et voix viennent du dernier vote
validé avant la journée ; tout se change dans le panneau, puis « Télécharger (PNG) ». Les textes viennent de
`src/data/affiche.json` (une accroche par talent, `*texte*` en jaune, `\n` pour couper). Tout ce qui informe tient
dans le recadrage 3:4 des grilles de profil (case « Repères »). Paramètres : `?arc=&day=&manche=`,
`?star=carl&talent=t_geant&votes=1`, `?score=1-2` (lutins-vilains), `?hook=`, `?tagline=`, `?guides=1`, `?export=1` (utilisé par `npm run render`).

Les 5 vidéos peuvent être préparées d'un coup, le matin ou la veille. Limites de l'enregistrement de secours (`?record=1`) :

- **Temps réel** : une vidéo met sa durée à s'enregistrer (≈ 5 min pour la journée), onglet visible. « Tout ouvrir
  pour enregistrer » ouvre les 5 onglets, mais un onglet caché n'enregistre pas correctement : le plus sûr est de les
  faire l'une après l'autre.
- **Format `.webm`** : accepté par TikTok et YouTube ; pour Instagram, convertir en `.mp4` si besoin
  (`ffmpeg -i video.webm video.mp4`).

Le prochain chantier, le rendu hors écran, lèvera ces deux limites : une commande, 5 vidéos `.mp4` dans un dossier.
