// Manifeste d'assets : associe chaque clé visuelle à un placeholder généré ou à une sprite sheet.
// Le moteur ne connaît que les clés ; seul le rendu sait à quoi elles ressemblent.
import { z } from 'zod';
import raw from './assets.manifest.json';
import { overlay, theme } from './themes';

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const BRICKS = {
  attack: ['lunge', 'none'],
  shoot: ['recoil', 'none'],
  hurt: ['flash', 'none'],
  // stay : le corps reste tel que l'a laissé l'animation de mort de la sheet (juste grisé).
  death: ['topple', 'fade', 'stay'],
  impact: ['explode', 'none'],
  panic: ['exclaim', 'none'],
} as const;

const BricksSchema = z.object({
  attack: z.enum(BRICKS.attack),
  shoot: z.enum(BRICKS.shoot),
  hurt: z.enum(BRICKS.hurt),
  death: z.enum(BRICKS.death),
  impact: z.enum(BRICKS.impact),
  panic: z.enum(BRICKS.panic),
});
export type Bricks = z.infer<typeof BricksSchema>;

const PlaceholderShapeSchema = z.object({
  /** Silhouette : gnome = rond à bonnet, gobelin = triangle à oreilles. Les camps ne se distinguent pas que par la couleur. */
  body: z.enum(['gnome', 'goblin']),
  size: z.number().int().min(6).max(48),
  color,
  accent: color,
  mark: z.enum(['none', 'bow', 'helmet', 'staff']),
  outline: color.optional(),
});

const PlaceholderSchema = PlaceholderShapeSchema.extend({
  type: z.literal('placeholder'),
  bricks: BricksSchema.partial().optional(),
});

/** Ordre des lignes d'une sheet en 8 directions (sens horaire depuis le bas de l'écran). */
export const DIRECTIONS = ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west'] as const;

const AnimationSchema = z.object({
  frames: z.array(z.number().int().min(0)).min(1),
  fps: z.number().positive(),
  /** Attaques : rang (dans frames) de l'image où le coup touche, calée sur l'instant de l'impact. Défaut : milieu. */
  hit: z.number().int().min(0).optional(),
});

const SpriteSheetSchema = z.object({
  type: z.literal('spritesheet'),
  /** Chemin relatif au dossier public/. */
  url: z.string(),
  frameWidth: z.number().int().positive(),
  frameHeight: z.number().int().positive(),
  /** Taille d'affichage en px monde (hauteur). */
  size: z.number().positive(),
  /** 8 : une ligne par direction (ordre DIRECTIONS), les indices d'animation comptent dans la ligne. Sinon une seule ligne, retournée en miroir. */
  directions: z.literal(8).optional(),
  animations: z.object({
    idle: AnimationSchema,
    /** Garde de combat en boucle, à l'arrêt face à un adversaire ; à défaut, la pose fixe (idle). */
    guard: AnimationSchema.optional(),
    /** Marche (au contact, déplacements lents) ; à défaut, la course (walk) ralentie. */
    stroll: AnimationSchema.optional(),
    /** Course. */
    walk: AnimationSchema.optional(),
    attack: AnimationSchema.optional(),
    /** Lancer (tir à distance) ; hit = image où l'objet quitte la main. À défaut, aucun geste au tir. */
    throw: AnimationSchema.optional(),
    /** Attaque secondaire (coup de pied) ; à défaut, l'attaque principale est rejouée. */
    kick: AnimationSchema.optional(),
    /** Réaction à un coup encaissé. */
    hurt: AnimationSchema.optional(),
    /** Relevé après une projection. */
    getup: AnimationSchema.optional(),
    death: AnimationSchema.optional(),
    /** Fin de combat, vue de face : le vainqueur saute les bras levés. */
    cheer: AnimationSchema.optional(),
    /** Fin de combat, vue de face : le vainqueur lève sa chope. */
    toast: AnimationSchema.optional(),
    /** Fin de combat, vue de face : le perdant à genoux tape le sol. */
    sulk: AnimationSchema.optional(),
  }),
  bricks: BricksSchema.partial().optional(),
  /** Rapetisse visiblement avec les PV : part de la taille gardée à 0 PV (rendu seulement). */
  shrinkWithHp: z.number().min(0.2).max(1).optional(),
  /** Roule sur lui-même pendant ses charges (rendu seulement). */
  rollOnCharge: z.boolean().optional(),
  /** Gag joué après chacun de ses sorts : « aura » = pose ultra satisfaite face caméra (rendu seulement). */
  afterCast: z.enum(['aura']).optional(),
  /** Danse en permanence (DJ Grelot) : balancement et petits sauts quand il ne fait rien d'autre (rendu seulement). */
  groove: z.boolean().optional(),
  /** Accessoire qui tombe du ciel sur son nez pendant l'anticipation de sa signature : « shades » = lunettes de soleil (rendu seulement). */
  windupProp: z.enum(['shades']).optional(),
  /**
   * Gag rare de la tête qui se détache (Mr Fridge) : part de la hauteur de l'image, depuis le haut, qui forme la tête.
   * Au plus une fois par combat, après un gros coup encaissé (rendu seulement).
   */
  headCut: z.number().min(0.1).max(0.9).optional(),
  /**
   * Recoloration au chargement (src/render/recolor.ts) : une même image sert un autre personnage sans régénération
   * (DJ Grelot tiré du mage, le Grunch tiré du faux Père Noël, Chad en peau grise).
   */
  recolor: z
    .array(
      z.object({
        hue: z.tuple([z.number().min(0).max(360), z.number().min(0).max(360)]),
        to: z.number().min(0).max(360).optional(),
        shift: z.number().optional(),
        sat: z.number().min(0).optional(),
        light: z.number().min(0).optional(),
        minSat: z.number().min(0).max(1).optional(),
        /** Plage de luminosité visée (0-1) : sépare une barbe sombre d'une peau de même teinte. */
        minLight: z.number().min(0).max(1).optional(),
        maxLight: z.number().min(0).max(1).optional(),
      }),
    )
    .optional(),
  /** Silhouette de secours si l'image ne charge pas ; sert aussi à générer une sheet de remplacement. */
  placeholder: PlaceholderShapeSchema.optional(),
});

/** Accessoire d'upgrade superposé au héros, sans régénérer le personnage. */
const AccessoryShapeSchema = z.object({
  kind: z.enum(['goggles', 'sword', 'grenades', 'jar', 'chicken', 'pot', 'pie', 'umbrella', 'whistle', 'bighat', 'mittens', 'satchel', 'garland', 'mug', 'sled', 'holly', 'snowcrown']),
  color,
  accent: color,
});

const AccessorySchema = z.discriminatedUnion('type', [
  AccessoryShapeSchema.extend({
    type: z.literal('placeholder'),
    /** Position relative au centre du sprite, en fraction de sa taille (x vers l'avant du regard). */
    anchor: z.tuple([z.number(), z.number()]),
  }),
  z.object({
    type: z.literal('image'),
    url: z.string(),
    /** Hauteur d'affichage en px monde. */
    size: z.number().positive(),
    anchor: z.tuple([z.number(), z.number()]),
    /** Dessin de secours si l'image ne charge pas. */
    placeholder: AccessoryShapeSchema.optional(),
  }),
]);

/**
 * Visuels de mise en scène du lot réalisation (aura du mini-boss, couronne, confettis du public,
 * accessoires du spectateur récurrent) : placeholder dessiné par code (eggs.ts), ou image.
 */
export const OVERLAY_KINDS = ['aura', 'crown', 'confetti', 'tophat', 'helmet', 'umbrella', 'flower', 'viking', 'propeller', 'duck', 'gingerbread', 'coal'] as const;
const OverlayShapeSchema = z.object({ kind: z.enum(OVERLAY_KINDS), color, accent: color });
const OverlaySchema = z.discriminatedUnion('type', [
  OverlayShapeSchema.extend({ type: z.literal('placeholder') }),
  z.object({
    type: z.literal('image'),
    url: z.string(),
    /** Hauteur d'affichage en px monde. */
    size: z.number().positive(),
    placeholder: OverlayShapeSchema.optional(),
  }),
]);
export type OverlayEntry = z.infer<typeof OverlaySchema>;

/** Un moment de cinéma : ralenti, zoom et bandes noires (qui tombent dans les zones d'overlay). */
const CinemaMomentSchema = z.object({
  enabled: z.boolean().default(true),
  /** Facteur appliqué au temps du combat pendant le ralenti. */
  slowmo: z.number().min(0.05).max(1).default(0.3),
  /** Durée du ralenti (ms, temps réel à vitesse 1). */
  ms: z.number().min(0).default(900),
  zoom: z.number().min(1).max(3).default(2),
  letterbox: z.boolean().default(true),
});

/** Easter egg rare : éligibilité tirée de la seed (chance), puis au plus `cap` fois par épisode. */
const EggSchema = z.object({ chance: z.number().min(0).max(1), cap: z.number().int().min(0).default(1) });

/** Rendu d'un effet, d'un projectile ou d'un incident, désigné par la clé "visual" des données. */
const EffectVisualSchema = z.object({
  kind: z.enum(['arrow', 'line', 'ball', 'ring', 'puddle', 'bolt', 'spark', 'swirl']),
  /** Le lanceur tournoie sur lui-même pendant l'effet (tourbillon). */
  spinSource: z.boolean().default(false),
  color,
  accent: color.optional(),
  /** Taille en px monde (épaisseur, diamètre). */
  size: z.number().positive().default(2),
  /** Durée d'affichage (s) pour les effets qui persistent (flaques, anneaux). */
  duration: z.number().positive().default(0.35),
  /** Mot affiché sur l'effet (« POUF ! » du nuage) : le seul texte gardé dans l'arène pour les signatures. */
  word: z.object({ text: z.string(), color }).optional(),
  /** Trace laissée au sol après l'effet (clé d'un autre effet, en général une flaque) : cratère… */
  decal: z.string().optional(),
  /** Petits impacts qui fusionnent (pluie de patates) : deux impacts proches en peu de temps font apparaître une plus grosse forme. */
  merge: z.boolean().default(false),
  /** Image facultative (PixelLab) jouée par-dessus le dessin par code : grossit puis s'efface. */
  sprite: z
    .object({
      url: z.string(),
      /** Taille minimale en px monde (plus grand côté) ; un gros rayon d'effet l'agrandit. */
      size: z.number().positive().default(16),
      /**
       * center : centrée sur l'impact ; bottom : posée sur l'impact (éclair qui tombe) ; roll : roule le long d'un rayon (rouleau, boule de neige) ;
       * fly : remplace le dessin d'un projectile en vol (objet lancé qui tourne sur lui-même et éclate à l'arrivée).
       */
      anchor: z.enum(['center', 'bottom', 'roll', 'fly']).default('center'),
      /** fly : tours par seconde en vol (0 : ne tourne pas). */
      spin: z.number().min(0).default(0),
      /** fly : l'objet se pose à l'arrivée sans éclater (cadeau explosif qui attend au sol, mèche allumée). */
      land: z.boolean().default(false),
    })
    .optional(),
});

/** Mise en scène : caméra, présentation des héros, tirs perdus dans le public. */
const StagingSchema = z.object({
  /** Talents cachés à l'écran : zoom pendant la préparation, aura scintillante, délai minimal entre deux zooms. */
  talent: z
    .object({
      zoom: z.number().min(1).max(3).default(1.6),
      /** Le zoom reste encore ce temps après le déclenchement (s de combat) avant le retour au plan large. */
      after: z.number().min(0).default(0.5),
      /** Délai minimal entre deux zooms de talent (s de combat) : la caméra ne fait pas le yo-yo. */
      minGap: z.number().min(0).default(4),
      /** Couleur de l'aura. */
      aura: color.default('#ffe14a'),
      /**
       * Talents « bouillants » (Clément, 03/12/2026, Patate Raclette) : bulles de fromage fondu qui montent et éclatent
       * autour du héros pendant tout le talent, dans la couleur donnée ; plan plus serré sur lui pendant la préparation.
       */
      boil: z.record(z.string(), color).default({ t_mini_patates: '#ffa424' }),
    })
    .default({}),
  camera: z.object({
    enabled: z.boolean().default(true),
    zoom: z.number().min(1).max(3).default(1.7),
    /** Durée d'un plan rapproché (s de combat). */
    hold: z.number().positive().default(1.8),
    /** Repos minimal entre deux plans rapprochés (s de combat). */
    cooldown: z.number().min(0).default(7),
    /** Douceur du suivi (0..1 par image). */
    follow: z.number().min(0.01).max(1).default(0.1),
    /**
     * Recadrage léger des phases calmes (audit de rythme) : sans gros plan en cours et sans temps fort depuis `calm` s,
     * la caméra glisse doucement vers le centre de la mêlée avec un zoom à peine perceptible. 1 = coupé.
     */
    drift: z
      .object({
        zoom: z.number().min(1).max(1.3).default(1.1),
        follow: z.number().min(0.001).max(1).default(0.02),
        calm: z.number().min(0).default(2),
      })
      .default({}),
    /** Rayon (px monde) à partir duquel un effet compte comme un gros impact (météore). */
    bigImpactRadius: z.number().positive().default(30),
    triggers: z
      .object({
        heroDeath: z.boolean(),
        heroDuel: z.boolean(),
        heroCharge: z.boolean(),
        misfire: z.boolean(),
        lastStand: z.boolean(),
        bigImpact: z.boolean(),
        /** Contrechamps des gags (empereur qui tombe, public touché). */
        cutaway: z.boolean(),
        /** Cadrage du héros qui reçoit l'upgrade votée (ouverture). */
        reveal: z.boolean(),
        /** Gros plan sur le MVP après le dernier K.O. (l'étiquette MVP reste sans lui). */
        winner: z.boolean(),
      })
      .partial()
      .default({}),
  }),
  heroIntro: z.object({ enabled: z.boolean().default(true), duration: z.number().positive().default(2.8) }),
  /**
   * Face-à-face d'avant-combat (ouverture « quick ») : la caméra s'ouvre zoomée sur les héros des deux camps alignés
   * au centre, ils échangent quelques répliques en bulles, puis la caméra dézoome, ils bondissent à leur poste,
   * la musique part et le combat commence. Uniquement visuel : la simulation ne bouge pas pendant ce temps.
   */
  faceoff: z
    .object({
      enabled: z.boolean().default(true),
      zoom: z.number().min(1).max(3).default(1.9),
      /** Titre (effectifs) en surimpression sur le face-à-face, avant la première réplique (ms). */
      titleMs: z.number().min(0).default(1100),
      /** Temps de lecture d'une réplique : base + par caractère (ms). */
      lineMs: z.number().positive().default(950),
      perCharMs: z.number().min(0).default(28),
      /** Blanc entre deux répliques (ms). */
      gapMs: z.number().min(0).default(120),
      /** Répliques jouées au plus (2 quand le vote de l'épisode précédent suit, pour garder l'ouverture courte). */
      maxLines: z.number().int().min(1).default(3),
      maxLinesWithVote: z.number().int().min(0).default(2),
      /** Écart entre les rangs des deux camps et entre deux héros d'un même rang (px monde). */
      rowGap: z.number().positive().default(52),
      spacing: z.number().positive().default(46),
      /** Dézoom et bond des héros vers leur poste (ms). */
      returnMs: z.number().positive().default(650),
      /**
       * Échanges possibles, un tiré par la seed. Chaque réplique : camp qui parle, et éventuellement le héros (id) ;
       * un échange qui nomme un héros absent n'est pas tiré. {foe} : nom du héros adverse qui vient de parler (ou d'en face).
       */
      exchanges: z
        .array(z.array(z.object({ team: z.enum(['gnomes', 'goblins']), hero: z.string().optional(), text: z.string() })).min(1))
        .default([]),
    })
    .default({}),
  /**
   * Scénette d'ouverture (le hook, brief du 29/11) : plan serré sur deux personnages, une ou deux répliques, un projectile
   * venu du hors-champ en met un K.O. façon cartoon, silence, puis dézoom et la bagarre éclate. Les scénettes sont des
   * données (src/data/scenettes.json) ; quand elle est active, elle remplace le face-à-face.
   */
  hook: z
    .object({
      enabled: z.boolean().default(false),
      /** Titre affiché, discret, pendant la scénette ({n} : la journée de l'Avent). */
      title: z.string().default("L'Arène de l'Avent"),
      part: z.string().default('Jour {n}'),
      /** Plan serré : les deux personnages prennent plus de la moitié de la largeur (audit de rétention). */
      zoom: z.number().min(1).max(6).default(5),
      /** Demi-écart entre les deux personnages (px monde). */
      spread: z.number().positive().default(10),
      /** Deux répliques d'environ 1,2 s, enchaînées sans pause : l'accroche dure ≈ 4 s. */
      lineMs: z.number().positive().default(1200),
      perCharMs: z.number().min(0).default(0),
      gapMs: z.number().min(0).default(0),
      /** Répliques jouées au plus (les suivantes sont ignorées). */
      maxLines: z.number().int().min(1).max(3).default(2),
      /** Après la dernière réplique, le projectile touche au bout de ce délai (ms). */
      impactMs: z.number().min(0).default(0),
      flightMs: z.number().positive().default(380),
      /** Silence après l'impact (ms), avant le dézoom et la musique de combat. */
      silenceMs: z.number().min(0).default(700),
      returnMs: z.number().positive().default(900),
      /**
       * Au dézoom, titre de la scénette (« LE PÈRE NOËL A DISPARU ») pendant `cryMs`, puis `brawl` (« BAGARRE GÉNÉRALE ! »)
       * et le combat `brawlMs` plus tard (Clément, 01/12/2026). Sans titre : « COMBAT ! » comme avant.
       */
      cry: z.string().optional(),
      brawl: z.string().default('BAGARRE GÉNÉRALE !'),
      cryMs: z.number().min(0).default(1300),
      brawlMs: z.number().min(0).default(700),
    })
    .default({}),
  /**
   * Écran concept (Clément, 03/12/2026) : à partir de la journée `fromDay`, il remplace la scénette. Écran uni, trois
   * phrases qui apparaissent d'un coup l'une après l'autre, un son à chaque apparition ; puis l'attribution du pouvoir
   * voté par le public (« LE PUBLIC T'A DONNÉ UN POUVOIR : … ») et le combat part.
   */
  concept: z
    .object({
      enabled: z.boolean().default(false),
      /** Première journée concernée (1 = toutes). */
      fromDay: z.number().int().min(1).default(3),
      lines: z.array(z.string().min(1)).min(1).max(4).default(['TOUS LES JOURS,', 'LA BAGARRE,', "JUSQU'À NOËL !"]),
      /** Écart entre deux phrases (ms) ; la dernière reste `holdMs`. */
      lineMs: z.number().positive().default(650),
      holdMs: z.number().min(0).default(900),
      /** Attribution du pouvoir ({hero} : nom du héros) ; `power` en dessous, en grand. */
      powerIntro: z.string().default("{hero},\nLE PUBLIC T'A DONNÉ UN POUVOIR :"),
      powerMs: z.number().positive().default(2300),
      /** Votes de la veille avant l'attribution (Clément, 03/12/2026) : tableau rapide, puis focus sur le gagnant. */
      votesTitle: z.string().default('VOS VOTES :'),
      /** En-tête visible dès la première image (Clément, 06/12/2026) : la journée, puis le score de la série dessous. */
      dayTitle: z.string().default('JOUR {day} · {round}'),
      votesMs: z.number().positive().default(1700),
      focusMs: z.number().positive().default(380),
      /** Fond de l'écran uni (sinon l'aplat du thème, staging.reveal.textBacking). */
      background: z.string().optional(),
      /** Couleur du texte, et de la phrase forte (dernière phrase, nom du pouvoir, gagnant du vote). */
      textColor: z.string().default('#ffffff'),
      accentColor: z.string().default('#ffe14a'),
      /** Son de chaque phrase, et de l'apparition du pouvoir. */
      lineSound: z.string().default('heavy'),
      powerSound: z.string().default('ding'),
      /**
       * Hook d'extrait (Clément, 06/12/2026) : quand il y a un pouvoir du jour, la vidéo s'ouvre sur `ms` de l'extrait
       * fort de la seed (la transformation : départ `lead` s avant le déclenchement du pouvoir), puis un flou très fort
       * (`blur`, monté en `blurMs`) sous l'écran concept posé en voile (`veil`) : pas de coupure nette. Après
       * l'attribution, le combat repart du début.
       */
      teaser: z
        .object({
          enabled: z.boolean().default(true),
          ms: z.number().positive().default(3000),
          lead: z.number().min(0).default(0.8),
          blur: z.number().min(0).default(8),
          blurMs: z.number().positive().default(600),
          veil: z.number().min(0).max(1).default(0.6),
        })
        .default({}),
    })
    .default({}),
  /** Journée en 5 manches : compteur de la série, manche décisive, révélation du vote de la veille. */
  series: z
    .object({
      round: z.string().default('MANCHE {n}'),
      /** Sous le panneau de score de l'écran de vote ({n}, {total}). */
      roundOf: z.string().default('MANCHE {n} SUR {total}'),
      decisive: z.string().default('MATCH DÉCISIF'),
      /** Carton du match décisif, au coup d'envoi de la cinquième manche à 2–2. */
      decisiveCard: z.string().default('MATCH DÉCISIF !'),
      /** Révélation du vote de la veille, pendant le dézoom de l'accroche ({team}, {lost}, {won}, {hero}). */
      /**
       * Révélation du vote de la veille en ouverture (« VOUS AVEZ CHOISI… », étiquette NOUVEAU). false : les panneaux de
       * la scénette restent, le talent voté joue quand même (première journée publiée, Clément 01/12/2026).
       */
      revealVote: z.boolean().default(true),
      revealLost: z.string().default('HIER, LES {team} ONT PERDU {lost}–{won}.'),
      revealChose: z.string().default('VOUS AVEZ CHOISI {hero} !'),
      /** Appel au pronostic dans le bandeau, dès le début du combat. */
      prono: z.string().default('QUI VA GAGNER ? COMMENTE !'),
    })
    .default({}),
  /** Musique du combat : « chip » (boucle 16 bits) ou « metal » (riff saturé façon Doom). */
  combatMusic: z.enum(['chip', 'metal']).default('chip'),
  /** Ouverture : « quick » (titre en surimpression, révélation du vote, combat en ≤ 4,5 s) ou « classic » (roster des héros, prono, 3-2-1). */
  intro: z.enum(['quick', 'classic']).default('quick'),
  /** Révélation du vote précédent, écran de fin et carte de vote (textes : {hero}, {upgrade}, {pct}, {team}, {n}…). */
  reveal: z.object({
    episode: z.string().default('ÉP. {n}'),
    /** Accroche lisible sans le son dès la première image (épisode avec vote précédent). */
    hook: z.string().default('{hero} A UN NOUVEAU JOUET. ÇA SUFFIRA ?'),
    /** Accroche propre à une upgrade (clé : id de l'équipement), à la place de `hook`. */
    hooks: z.record(z.string(), z.string()).default({}),
    /** Accroche sans vote précédent. */
    hookFirst: z.string().default('{gnomes} GNOMES vs {goblins} GOBELINS'),
    /** Phrase d'accroche au-dessus des effectifs quand il n'y a pas de vote à révéler (feuilleton d'un thème). */
    tagline: z.string().optional(),
    chose: z.string().default('LE PUBLIC A CHOISI…'),
    gets: z.string().default('POUR {hero} !'),
    share: z.string().default('{pct} % DES VOIX'),
    newTag: z.string().default('NOUVEAU'),
    /** Durée de l'étiquette « NOUVEAU » au-dessus du héros, une fois le combat lancé (s). */
    newTagSeconds: z.number().min(0).default(4),
    /** Réservé (l'empereur ne parle plus pendant la révélation : le titre le dit déjà). */
    emperor: z.boolean().default(true),
    victory: z.string().default('VICTOIRE DES {team}'),
    draw: z.string().default('MATCH NUL'),
    postponed: z.string().default('LE VOTE EST REPORTÉ'),
    mvp: z.string().default('MVP'),
    /** Carte de droite de l'écran de fin : le héros qui a le moins brillé (il reçoit le cadeau). */
    worst: z.string().default('LE PIRE'),
    voteFor: z.string().default('RECEVRA LA PROCHAINE UPGRADE'),
    voteCall: z.string().default('VOTE 1, 2 OU 3 EN COMMENTAIRE'),
    /**
     * Dévoilement des options : « slots » (rouleaux de machine à sous) ou « gifts » (un cadeau par option
     * qui s'ouvre, l'un après l'autre, sur l'option imposée ; image art.menu.gift, sinon cadeau dessiné).
     */
    style: z.enum(['slots', 'gifts']).default('slots'),
    /** Aplat (couleur) sous les textes de l'écran de fin posés sur le motif : numéro d'épisode, bloc MVP. */
    textBacking: color.optional(),
    /** Titre du rideau qui ferme l'arène et annonce le MVP et le pire. */
    curtainTitle: z.string().default('LE MEILLEUR\nET LE PIRE...'),
    /** Talents cachés (brief du 30/11/2026) : accroche d'ouverture après un déblocage, révélation, carte de vote. */
    talentHook: z.string().default('{hero} A UN TALENT CACHÉ. ÇA SUFFIRA ?'),
    talentChose: z.string().default('LE PUBLIC A CHOISI…'),
    talentGets: z.string().default('{hero} DÉBLOQUE SON TALENT CACHÉ !'),
    /** Texte incrusté dans le pan haut du rideau qui ferme le combat (épisode officiel ; {n} = nombre de héros). */
    curtainVote: z.string().default('VOTE DE 1 À {n}\nEN COMMENTAIRE'),
    /** Titre de la carte de vote de la journée. */
    talentTitle: z.string().default('QUEL HÉROS DÉBLOQUE\nDEMAIN SON TALENT CACHÉ ?'),
    /** Ligne sous chaque héros de la carte de vote ({hero}, {kills}). */
    talentLine: z.string().default('{kills} K.O.'),
    /** La seule ligne d'instruction de la carte de vote (vote par numéro, {n} = nombre de héros). */
    talentCall: z.string().default('VOTE DE 1 À {n} EN COMMENTAIRE\nPOUR PARTICIPER !'),
    /** Heure de clôture sous l'instruction ({time}) ; vide : rien (retirée à la demande de Clément, 01/12/2026). */
    voteCloses: z.string().default(''),
    /** Titre qui ouvre la partie vote, après le MVP. */
    giftsTitle: z.string().default('ROULETTE\nDES UPGRADES'),
    /**
     * Bulle du perdant (carte « LE PIRE ») : une phrase tirée au sort (seed et héros), toujours la même pour un combat.
     * Liste vide : pas de bulle.
     */
    comeback: z
      .array(z.string())
      .default(['DEMAIN JE REVIENS PLUS FORT !', 'VOUS NE PERDEZ RIEN POUR ATTENDRE !', 'LA REVANCHE, C\'EST DEMAIN !', 'RIRA BIEN QUI RIRA DEMAIN !']),
    /**
     * Rareté affichée à l'ouverture des cadeaux (clé : id de l'équipement ; absent = commun). Rendu seulement :
     * lueur, rayons et étincelles à la couleur de la rareté, étiquette sous l'objet.
     */
    rarity: z.record(z.string(), z.enum(['common', 'rare', 'epic', 'legendary'])).default({}),
    rarityLabels: z
      .object({
        common: z.string().default('COMMUN'),
        rare: z.string().default('RARE'),
        epic: z.string().default('ÉPIQUE'),
        legendary: z.string().default('LÉGENDAIRE'),
      })
      .default({}),
    /** Cadre du rouleau : placeholder dessiné ; `url` (optionnelle) le remplace par une image, clé ui_slot_frame. */
    slot: z.object({ frame: color.default('#c8902a'), window: color.default('#14101c'), light: color.default('#ffe14a'), url: z.string().optional() }).default({}),
    /** Confettis de l'accrochage de l'accessoire. */
    confetti: z.array(color).min(1).default(['#ffe14a', '#ff5a8a', '#7fb0ff', '#9be05a', '#ffffff']),
  }).default({}),
  /** Projection : le personnage se détache de son ombre et suit son arc. Purement visuel. */
  flight: z.object({
    /** Hauteur affichée = hauteur simulée × ce facteur. */
    heightScale: z.number().positive().default(1.7),
    /** Part de l'angle de la trajectoire appliquée au corps (0 = droit, 1 = tête dans le sens du vol). */
    tilt: z.number().min(0).max(1).default(0.75),
    /** Les K.O. vrillent au lieu de suivre la trajectoire. */
    koSpin: z.boolean().default(true),
    /** Opacité de l'ombre au sol, au décollage. */
    shadow: z.number().min(0).max(1).default(0.5),
    /** Traînée en pointillés derrière le personnage (ms entre deux points, 0 = aucune). */
    trailMs: z.number().min(0).default(45),
  }).default({}),
  /** Sprites des supporters dans les gradins (clés fan_* du manifeste), à la place des silhouettes dessinées. */
  crowd: z.object({
    useSprites: z.boolean().default(true),
    /** Taille par rapport au supporter qui descend dans l'arène. */
    scale: z.number().positive().default(0.8),
    /** Un spectateur touché est éjecté hors de l'écran (sinon il rougit et sursaute). */
    ejectOnHit: z.boolean().default(true),
    /**
     * Décors posés dans les gradins (maisons en pain d'épice, sucres d'orge…), à la place des supporters
     * qui seraient dessous. `stand` : gradin du haut (gobelins) ou du bas (gnomes), `row` : rangée 0 (bord
     * du terrain) à 2, `x` en px monde, `size` : hauteur en px monde. `cheer` : il sautille avec son camp
     * (et peut prendre une flèche perdue, comme un spectateur).
     */
    props: z.array(z.object({
      url: z.string(),
      size: z.number().positive(),
      x: z.number(),
      stand: z.enum(['top', 'bottom']),
      row: z.number().int().min(0).max(2).default(1),
      cheer: z.boolean().default(false),
      flip: z.boolean().default(false),
    })).default([]),
  }).default({}),
  /** Onomatopées (src/render/comic.ts) : petites, pour ponctuer sans distraire. */
  /**
   * Retournements de situation (src/sim/twists.ts) : annonce dans le bandeau ({team} = camp mené, qui en profite ;
   * {foe} = camp en tête ; {event} = nom de l'incident), cri du public dans les gradins du camp mené, halo de rage.
   */
  twists: z
    .object({
      warn: z
        .object({
          reinforcement: z.string().default('LES SUPPORTERS DES {team} S\'AGITENT…'),
          rage: z.string().default('LES {team} PERDENT PATIENCE…'),
        })
        .default({}),
      go: z
        .object({
          incident: z.string().default('{event} SUR LES {foe} !'),
          reinforcement: z.string().default('RENFORT DES {team} !'),
          rage: z.string().default('LES {team} ENRAGENT !'),
        })
        .default({}),
      shout: z.object({ reinforcement: z.string().default('ON ARRIVE !'), rage: z.string().default('OH NON !') }).default({}),
      /** Halo rouge sous les unités du camp mené dès que sa rage dépasse ce bonus (rage passive comprise). */
      haloAt: z.number().min(0).default(0.8),
      haloColor: color.default('#ff3030'),
    })
    .default({}),
  comic: z
    .object({
      /** Taille du texte (px canvas) de toutes les onomatopées ; multiple de 8 pour la police pixel. */
      size: z.number().int().min(8).default(24),
      /** Mots d'un coup qui fait reculer (recul au-dessus de hurtKnockback). */
      hurtWords: z.array(z.string()).min(1).default(['AÏE !', 'OUILLE !', 'OUCH !']),
      hurtColor: color.default('#ffffff'),
      hurtKnockback: z.number().min(0).default(100),
      /** Écart minimal (ms de combat) entre deux onomatopées de coup ou de chute. */
      gapMs: z.number().min(0).default(900),
    })
    .default({}),
  /** Onomatopée de bande dessinée quand un K.O. retombe au sol. */
  koSplash: z.object({
    words: z.array(z.string()).min(1),
    color: color,
    /** Vitesse de chute minimale (px/s) pour mériter une onomatopée. */
    minImpact: z.number().min(0).default(110),
    /** Écart minimal entre deux onomatopées (ms). */
    gapMs: z.number().min(0).default(800),
  }),
  /** Gaz toxique de la zone qui se resserre, craché par des conduits. */
  gas: z.object({
    color: color,
    accent: color,
    /** Bouffées par seconde et par conduit au début du resserrement. */
    ventRate: z.number().min(0).default(3),
    /** Durée de vie d'une bouffée (s). */
    puffLife: z.number().positive().default(3),
    /** Images de bouffée (PixelLab) ; sans elles, des disques de couleur. */
    sprites: z.array(z.string()).default([]),
    banner: z.string().default('GAZ TOXIQUE !'),
    /** gas : nuage craché par des conduits ; blizzard : tempête de neige et de grêle qui cingle la bande extérieure. */
    style: z.enum(['gas', 'blizzard']).default('gas'),
    /** Blizzard : teinte du ciel bouché hors zone (sombre, pour que la neige blanche ressorte même sur un sol enneigé). */
    shade: color.default('#26344f'),
    /**
     * Blizzard : un mort resté `after` secondes dans la tempête gèle et finit pris dans un bloc de glace
     * (`sprite`, PixelLab ; sans image, le corps bleuit seulement). Rendu seulement.
     */
    freeze: z
      .object({
        enabled: z.boolean().default(true),
        after: z.number().positive().default(4),
        sprite: z.string().optional(),
      })
      .default({}),
  }),
  /**
   * Événements finaux autres que le blizzard (celui-ci reprend `gas`, son carton compris) : carton,
   * couleurs de la limite de zone et, pour l'invasion, nombre de spectateurs qui encerclent la zone.
   */
  finale: z
    .object({
      gifts: z
        .object({
          banner: z.string().default('QUELQUE CHOSE TOMBE DU CIEL...'),
          color: color.default('#ffd23a'),
          accent: color.default('#ff5a3a'),
        })
        .default({}),
      invasion: z
        .object({
          banner: z.string().default('LE PUBLIC EN A MARRE, BAGARRE GÉNÉRALE !'),
          color: color.default('#ff8a3a'),
          accent: color.default('#ffe14a'),
          /** Colère des spectateurs : teinte des gradins et des supporters descendus. */
          angerColor: color.default('#ff5a4a'),
          /** Halo rouge (filtre WebGL) autour des supporters descendus. */
          glow: z.boolean().default(true),
          /** Une bouffée de fumée tous les N ticks (par supporter, et dans les gradins). */
          smokeEvery: z.number().int().positive().default(6),
        })
        .default({}),
    })
    .default({}),
  /** Morts plus trash : gouttes et flaque sous les corps, qui sèche et vire au brun. */
  gore: z.object({
    enabled: z.boolean().default(true),
    color: color,
    dark: color,
    /** Couleur de la flaque une fois sèche. */
    dryColor: color.default('#6a4a2a'),
    /** Durée du séchage (s). */
    dryAfter: z.number().positive().default(8),
    /** Taille de la flaque, en multiple du rayon de l'unité. */
    puddle: z.number().positive().default(2.6),
    /** Gouttes projetées à chaque coup reçu. */
    dropsPerHit: z.number().int().min(0).default(2),
  }),
  /** Spectacle : empereur, commentateur, répliques, prono, compte à rebours, célébration. */
  show: z.object({
    /** Commentaires du DJ dans le bandeau (premier sang, triplé, en feu…) ; coupés par défaut (Clément, 01/12/2026). */
    commentary: z.boolean().default(false),
    lines: z.object({
      start: z.string(),
      firstBlood: z.string(),
      triple: z.string(),
      tripleHero: z.string(),
      onFire: z.string(),
      heroDown: z.string(),
      meteor: z.string(),
      headClash: z.string(),
      comeback: z.string(),
      victory: z.string(),
      draw: z.string(),
    }),
    /** Fenêtre (s de combat) pour compter un triple K.O. */
    streakWindow: z.number().positive().default(5),
    /** K.O. d'un héros pour « EN FEU ». */
    onFireKills: z.number().int().positive().default(5),
    prono: z.object({ title: z.string(), subtitle: z.string(), duration: z.number().positive().default(1.5) }),
    countdown: z.boolean().default(true),
    /** Durée de la fin (ralenti, annonce, célébration) avant l'écran de vote (s). */
    finale: z.number().positive().default(5),
    /** Fermeture du rideau de la roulette (s). */
    curtain: z.number().positive().default(0.7),
    /** Facteur de ralenti sur le dernier K.O. */
    slowmo: z.number().min(0.05).max(1).default(0.35),
    runningGag: z.boolean().default(true),
  }),
  /** Effets cartoon : arrêt sur image aux gros impacts, étoiles, sueur, débris et objets perdus. */
  juice: z.object({
    /** Arrêt sur image (ms) sur les gros impacts : météore, charge de héros. */
    hitStopMs: z.number().min(0).default(100),
    /**
     * Impact des coups au corps à corps et à distance (Clément, 03/12/2026 : « un peu plus d'impact, un combat plus
     * éclaté ») : étoile d'impact au point de contact, gerbe d'étincelles dans le sens du coup, recul visuel de la
     * victime (px monde, la simulation ne bouge pas), fente de l'attaquant, et sur les gros coups un micro arrêt sur
     * image et une secousse légère, espacés pour ne pas hacher le combat. Aucun zoom.
     */
    impact: z
      .object({
        /** Étoile d'impact au contact : retirée à la demande de Clément (03/12/2026), le code reste. */
        spark: z.boolean().default(false),
        sparkMs: z.number().min(0).default(140),
        sparks: z.number().int().min(0).default(5),
        recoil: z.number().min(0).default(2.5),
        heavyRecoil: z.number().min(0).default(5),
        lunge: z.number().min(0).default(4.5),
        heavyStopMs: z.number().min(0).default(45),
        heavyShakeMs: z.number().min(0).default(70),
        heavyShake: z.number().min(0).default(0.0025),
        /** Écart minimal (ms) entre deux arrêts sur image / secousses de gros coups. */
        heavyGapMs: z.number().min(0).default(350),
      })
      .default({}),
    /** Plafond de particules à l'écran (débris compris). */
    maxParticles: z.number().int().positive().default(400),
    /** Plafond d'objets perdus et de flèches plantées qui restent au sol. */
    maxLitter: z.number().int().min(0).default(60),
    /**
     * Débris des tirs ratés : « arrow » (flèche plantée, thème de base) ou « shards » (éclats de boule de Noël pour les
     * lutins, miettes de charbon pour les vilains, bouffée de neige à l'impact) ou « trinkets » (petits objets de Noël :
     * mini bonnets, houx, étoile, sucre d'orge, nœud ; Clément 01/12/2026).
     */
    shotLitter: z.enum(['arrow', 'shards', 'trinkets']).default('arrow'),
    /**
     * Cratère laissé au sol par les gros impacts (météore ; Clément, 01/12/2026) : image, effets visuels qui le
     * déclenchent, diamètre au sol (px monde) et durée avant qu'il s'efface (s).
     */
    crater: z
      .object({ url: z.string(), on: z.array(z.string()).default(['meteor_blast']), size: z.number().positive().default(46), seconds: z.number().positive().default(10) })
      .optional(),
    /** Opacité des débris de tir et des bonnets perdus une fois au sol (1 : opaques). */
    litterAlpha: z.number().min(0).max(1).default(1),
    /** Plafond des débris de tir au sol (tampon circulaire : le plus ancien s'enfonce dans la neige). */
    maxShotLitter: z.number().int().min(0).default(40),
    /** Probabilité qu'une unité vaincue perde son bonnet ou son casque. */
    itemChance: z.number().min(0).max(1).default(0.35),
    stars: z.boolean().default(true),
    sweat: z.boolean().default(true),
  }),
  /** Ralentis « bullet time » et plan du vainqueur. */
  cinema: z
    .object({
      heroDeath: CinemaMomentSchema.default({ slowmo: 0.35, ms: 700, zoom: 1.9 }),
      /**
       * Si réglé : ralenti de chute de héros réservé au premier K.O. de héros, et seulement s'il précède
       * la fin du combat d'au moins ce temps (s de combat) — sinon il se confondrait avec le dernier K.O.
       */
      heroDeathMinLead: z.number().min(0).optional(),
      lastKO: CinemaMomentSchema.default({ slowmo: 0.25, ms: 1300, zoom: 2.1 }),
      /** Hauteur des bandes noires (px écran) : haut, et bas à partir du bas de la zone d'action. */
      letterboxTop: z.number().min(0).default(170),
      /** Plafond de durée d'un gros plan (s de combat). */
      maxShot: z.number().positive().default(1.5),
      /** Plan du vainqueur (MVP) après le dernier K.O. */
      winner: z.object({ enabled: z.boolean().default(true), zoom: z.number().min(1).max(3).default(1.8), hold: z.number().positive().default(1.5), label: z.string().default('MVP') }).default({}),
      /** Le dernier K.O. s'écrit à l'écran (lecture sans le son). */
      lastKOText: z.string().default('DERNIER K.O. !'),
    })
    .default({}),
  /** Easter eggs rares et déterministes (tirés de la seed). */
  easterEggs: z
    .object({
      /** Une explosion touche les gradins : un bloc de spectateurs part en confettis, puis revient sonné. */
      crowdBurst: EggSchema.extend({ visual: z.string().default('fx_crowd_burst'), respawnMs: z.number().min(0).default(2600), line: z.string().default('OUPS...') }).default({ chance: 0.35, cap: 1 }),
      /** Ola des gradins lors d'un retournement. */
      wave: EggSchema.default({ chance: 1, cap: 1 }),
      /** L'empereur tombe de son trône sur un énorme coup (rayon d'effet minimal, px monde). */
      emperorFall: EggSchema.extend({ minRadius: z.number().positive().default(30), line: z.string().default('MON TRÔNE !') }).default({ chance: 0.4, cap: 1 }),
      /** Le spectateur récurrent porte un accessoire différent à chaque épisode (clés de `overlays`). */
      gagAccessories: z.array(z.string()).default([]),
    })
    .default({}),
  /** Mini-boss à l'image : le héros grossit avec ses upgrades (rendu seulement). */
  miniBoss: z
    .object({
      perUpgrade: z.number().min(0).default(0.08),
      max: z.number().min(1).default(1.3),
      /** Nombre d'upgrades à partir duquel il reçoit l'aura et la couronne. */
      auraFrom: z.number().int().min(1).default(3),
      aura: z.string().default('boss_aura'),
      crown: z.string().default('boss_crown'),
    })
    .default({}),
  /**
   * Barre de rapport de force : aplats aux couleurs des camps (défaut), ou rayures façon sucre d'orge
   * (deux couleurs par camp) qui défilent dans le sens où la jonction se déplace.
   */
  balance: z
    .object({
      stripes: z.object({ gnomes: z.tuple([color, color]), goblins: z.tuple([color, color]) }).optional(),
      /** Période des rayures (px écran). */
      period: z.number().int().min(4).default(28),
      /** Défilement au repos (px écran par seconde) et gain selon la vitesse de la jonction. */
      idle: z.number().min(0).default(12),
      push: z.number().min(0).default(2400),
    })
    .default({}),
  strayShots: z.object({
    /** Probabilité qu'une flèche ratée près du bord file dans les gradins. */
    chance: z.number().min(0).max(1).default(0.35),
    /** Distance au bord du terrain (px monde) en dessous de laquelle un raté peut partir dans le public. */
    edgeDistance: z.number().min(0).default(30),
  }),
});
export type Staging = z.infer<typeof StagingSchema>;

/** Un DJ et sa cabine (voir art.dj). */
const DjSchema = z.object({
  booth: z.string(),
  dance: z.string(),
  hype: z.string(),
  frame: z.number().int().positive().default(64),
  scale: z.number().positive().default(0.6),
  records: z.array(z.tuple([z.number(), z.number()])).default([]),
});
export type DjArt = z.infer<typeof DjSchema>;

export const ManifestSchema = z.object({
  defaults: z.object({ bricks: BricksSchema }),
  assets: z.record(z.string(), z.discriminatedUnion('type', [PlaceholderSchema, SpriteSheetSchema])),
  accessories: z.record(z.string(), AccessorySchema),
  effects: z.record(z.string(), EffectVisualSchema),
  staging: StagingSchema,
  overlays: z.record(z.string(), OverlaySchema).default({}),
  /**
   * Variantes de troupe à l'image (rendu seulement) : une unité sur `every` de ce visuel prend l'apparence `visual`,
   * à la taille `size` (px monde). Le Mimique, devenu une troupe des vilains, se glisse parmi les Charbonneux.
   */
  troopLooks: z.record(z.string(), z.object({ visual: z.string(), every: z.number().int().min(2), size: z.number().positive() })).default({}),
  /** Illustrations PixelLab facultatives ; sans elles, titre en texte et sol dessiné par code. */
  art: z
    .object({
      /** Logo du titre d'ouverture (remplace « GNOMES vs GOBELINS » en texte). */
      title: z.string().optional(),
      /** Tuile de sol répétée sur le terrain, par id de biome. */
      grounds: z.record(z.string(), z.string()).default({}),
      /**
       * Neige piétinée (purement visuel, la simulation n'en sait rien) : neige propre au départ (`base`, sinon le sol du
       * thème art.grounds.noel), tassée par toutes les unités qui passent, quel que soit leur camp (`rate` par px parcouru,
       * cercle de `radius` × la hitbox). Neige tassée gris bleuté (`packed`, multiplicateur RVB), plus sombre à chaque palier
       * creusé (`deepen`), bourrelet clair au bord (`rim`). Terrain de foot : `stripes` bandes de tonte, ligne médiane et
       * rond central. Voir src/render/trample.ts.
       */
      trample: z
        .object({
          base: z.string().optional(),
          rate: z.number().min(0).default(0.07),
          radius: z.number().min(0.5).default(1.5),
          packed: z.tuple([z.number(), z.number(), z.number()]).default([0.88, 0.92, 0.99]),
          deepen: z.number().min(0).max(0.3).default(0.06),
          rim: z.number().min(0).max(1).default(0.55),
          /** Rond central (px monde de rayon), tracé par-dessus ; 0 = aucun. */
          circle: z.number().min(0).default(22),
          /** Bandes de tonte alternées sur la longueur du terrain (0 = aucune). */
          stripes: z.number().int().min(0).default(14),
        })
        .optional(),
      /** Texture des gradins, répétée et teintée aux couleurs du biome (sinon rangées dessinées). */
      stands: z.string().optional(),
      /**
       * Gradins en marches calées sur les rangées de supporters (pain d'épice du thème Noël) : art.stands posée sans
       * teinte sur le dessus des marches, nez glacé à gouttes, contremarche, bonbons. Absent : texture teintée.
       */
      steps: z.object({ icing: z.string(), riser: z.string(), candies: z.array(z.string()).default([]) }).optional(),
      /** Muret du terrain rayé en diagonale (deux couleurs, sucre d'orge) au lieu de la pierre. */
      wallStripes: z.tuple([z.string(), z.string()]).optional(),
      /** Roi et son trône dans la loge (sinon l'empereur en pixel art ASCII). */
      king: z.string().optional(),
      throne: z.string().optional(),
      /**
       * DJ (thème Noël) à la place du roi : cabine à platines posée sur le muret du haut, DJ animé derrière (dance en
       * boucle, hype pour les gestes). records : centres des disques dans la cabine (px de l'image), un reflet y tourne.
       * scale : taille dans le monde (1 = pixels de l'image). djBottom : son rival sur le muret du bas, vu de dos
       * (face-à-face), devant sa cabine.
       */
      dj: DjSchema.optional(),
      djBottom: DjSchema.optional(),
      /**
       * Nuages du Grunch (PixelLab, animés en boucle) : small au-dessus de chaque cible qui boude, big au-dessus de la
       * zone du sort. frame : côté d'une image de la sheet (px). Absent : nuages dessinés par code.
       */
      /** Boule disco de DJ Grelot (PixelLab, sheet d'images carrées qui tourne en boucle). Absent : boule dessinée. */
      discoBall: z
        .object({ url: z.string(), frame: z.number().int().positive().default(48), fps: z.number().positive().default(10) })
        .optional(),
      gloom: z
        .object({
          small: z.string(),
          big: z.string(),
          smallFrame: z.number().int().positive().default(48),
          bigFrame: z.number().int().positive().default(64),
          fps: z.number().positive().default(8),
        })
        .optional(),
      /**
       * Écran de fin : motif de fond qui défile en diagonale, cadre des cartes de vote et plaque du titre
       * (agrandis en 9-slice), couronne posée sur la plaque. Sans fichier, fond rayé et rectangles.
       */
      menu: z
        .object({
          pattern: z.string().optional(),
          card: z.string().optional(),
          plaque: z.string().optional(),
          crown: z.string().optional(),
          /** Cadeau du dévoilement des options (staging.reveal.style « gifts »). */
          gift: z.string().optional(),
          /** Nuage boudeur au-dessus du pire joueur (carte « LE PIRE »), sinon nuage dessiné. */
          cloud: z.string().optional(),
          /** Brins de houx aux coins du portrait du bénéficiaire, sur la carte de vote. */
          holly: z.string().optional(),
          /** Bulle de commentaire à côté de l'appel au vote. */
          bubble: z.string().optional(),
          /** Cadre de portrait posé au milieu du bord bas du pan haut du rideau (croquis de Clément), sinon rien. */
          curtainPortrait: z.string().optional(),
          /** Guirlande répétée dans la bande à double liseré du pan bas du rideau, sinon bande unie. */
          curtainGarland: z.string().optional(),
          /**
           * Panneaux de fin de scénette (Clément, 01/12/2026) : images qui remplacent les étiquettes de texte, avec leur
           * texte peint dedans. signCry ne sert que si le titre est celui du thème (staging.hook.cry) ; signBrawl
           * remplace « BAGARRE GÉNÉRALE ! ».
           */
          signCry: z.string().optional(),
          signBrawl: z.string().optional(),
          /**
           * Matière du rideau : « pattern » (fond sombre, motif du thème qui défile, liserés dorés) ou « gingerbread »
           * (pâte de pain d'épice dessinée en pixels, bordures en glaçage blanc, demande de Clément du 30/11/2026).
           */
          curtainStyle: z.enum(['pattern', 'gingerbread']).default('pattern'),
          /** Ce qui tombe du nuage du pire : pluie (gouttes bleues) ou neige (flocons blancs). */
          cloudFall: z.enum(['rain', 'snow']).default('rain'),
          /** Bords non étirés du cadre (px de l'image) : gauche, droite, haut, bas. */
          slice: z.tuple([z.number().int().min(1), z.number().int().min(1), z.number().int().min(1), z.number().int().min(1)]).default([20, 20, 22, 22]),
          /** Défilement du motif, en px écran par seconde (vers le bas à droite). */
          scroll: z.number().default(40),
          patternAlpha: z.number().min(0).max(1).default(0.6),
        })
        .default({}),
    })
    .default({}),
});

export type EffectVisual = z.infer<typeof EffectVisualSchema>;

export type PlaceholderAsset = z.infer<typeof PlaceholderSchema>;
export type SpriteSheetAsset = z.infer<typeof SpriteSheetSchema>;
export type AssetEntry = PlaceholderAsset | SpriteSheetAsset;
export type Manifest = z.infer<typeof ManifestSchema>;

/** Manifeste de base, avec le thème choisi (?theme=…) superposé. */
export const manifest: Manifest = ManifestSchema.parse(overlay(raw, theme.manifest));

/** Une sheet qui n'a pas chargé retombe sur sa silhouette de secours. */
export function asPlaceholder(entry: SpriteSheetAsset): PlaceholderAsset | undefined {
  return entry.placeholder && { type: 'placeholder', ...entry.placeholder, bricks: entry.bricks?.death === 'stay' ? { ...entry.bricks, death: 'topple' } : entry.bricks };
}

/** Placeholder de secours pour une clé absente du manifeste : l'unité s'affiche quand même. */
export function resolveAsset(key: string, team: 'gnomes' | 'goblins'): AssetEntry {
  const entry = manifest.assets[key];
  if (entry) return entry;
  console.warn(`[manifest] clé visuelle inconnue « ${key} », placeholder générique utilisé`);
  return team === 'gnomes'
    ? { type: 'placeholder', body: 'gnome', size: 12, color: '#9aa7b8', accent: '#d83b3b', mark: 'none' }
    : { type: 'placeholder', body: 'goblin', size: 12, color: '#9ab88a', accent: '#7a4a26', mark: 'none' };
}

const FALLBACK_EFFECT: EffectVisual = { kind: 'spark', color: '#ffffff', size: 2, duration: 0.35, spinSource: false, merge: false };

export function hasEffect(key: string): boolean {
  return key in manifest.effects;
}

export function effectVisual(key: string): EffectVisual {
  return manifest.effects[key] ?? FALLBACK_EFFECT;
}

export function bricksFor(entry: AssetEntry): Bricks {
  return { ...manifest.defaults.bricks, ...entry.bricks };
}
