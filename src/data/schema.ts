// Schémas Zod des données de jeu. Tout ce qui décrit une unité, un héros, un rôle,
// une personnalité ou un combat passe par ici : le moteur ne lit jamais un JSON brut.
import { z } from 'zod';

export const TeamId = z.enum(['gnomes', 'goblins']);
export type TeamId = z.infer<typeof TeamId>;

const id = z.string().regex(/^[a-z0-9_]+$/, 'identifiant en snake_case attendu');
const positive = z.number().positive();
const fraction = z.number().min(0).max(1);

/** Une attaque utilisable par un rôle. Le moteur choisit la première dont la portée couvre la distance. */
export const AttackSchema = z.object({
  kind: z.enum(['melee', 'ranged']),
  /** Portée minimale (bord à bord, en px monde). Sous ce seuil, l'attaque n'est pas utilisée. */
  minRange: z.number().min(0).default(0),
  /** Portée maximale (bord à bord, en px monde). */
  maxRange: positive,
  /** Multiplicateur appliqué aux dégâts de l'unité. */
  damage: positive,
  /** Secondes entre deux attaques. */
  cooldown: positive,
  /** Impulsion de recul appliquée à la cible (px/s, divisée par la masse de la cible). */
  knockback: z.number().min(0),
  /** Vitesse du projectile (attaques à distance). */
  projectileSpeed: positive.optional(),
  /** Dispersion du tir en px monde au point d'impact. */
  spread: z.number().min(0).default(0),
  /** Image du projectile (effets du manifeste) ; défaut : la flèche du camp. */
  visual: z.string().regex(/^[a-z0-9_]+$/).optional(),
});
export type AttackDef = z.infer<typeof AttackSchema>;

export const ChargeSchema = z.object({
  /** Distance (bord à bord) à partir de laquelle la charge peut se déclencher. */
  minDistance: positive,
  maxDistance: positive,
  speedMultiplier: positive,
  /** Durée maximale de la charge, en secondes. */
  duration: positive,
  cooldown: positive,
  damage: positive,
  knockback: positive,
  /** Rayon des dégâts et du recul à l'impact (projette les voisins). */
  splashRadius: z.number().min(0),
  /** Envol de la cible principale à l'impact (px/s) : 0 = reste au sol. */
  lift: z.number().min(0).default(0),
});

export const RoleSchema = z.object({
  id,
  label: z.string(),
  attacks: z.array(AttackSchema).min(1),
  /** Distance (bord à bord) que l'unité cherche à garder avec sa cible ; elle recule en deçà. 0 = colle. */
  keepDistance: z.number().min(0).default(0),
  charge: ChargeSchema.optional(),
  /** Sort du rôle (lanceur de sorts) : mêmes briques que les attaques spéciales des upgrades. */
  spell: z.lazy(() => SpecialSchema.extend({ label: z.string() })).optional(),
});
export type RoleDef = z.infer<typeof RoleSchema>;

/** Les personnalités sont des tendances : chaque champ module une probabilité, jamais une règle fixe. */
export const PersonalitySchema = z.object({
  id,
  label: z.string(),
  /** Multiplie la distance gardée par les tireurs (peureux > 1, téméraire < 1). */
  distanceFactor: positive,
  /** Probabilité par seconde de se jeter dans la mêlée malgré sa nature. */
  recklessChance: fraction,
  /** Seuil de moral sous lequel la panique devient possible. */
  panicThreshold: fraction,
  /** Probabilité par seconde de paniquer une fois sous le seuil. */
  panicChance: fraction,
  /** Probabilité de changer de cible à chaque réévaluation. */
  fickleness: fraction,
  /** Multiplicateur de vitesse. */
  speedFactor: positive.default(1),
});
export type PersonalityDef = z.infer<typeof PersonalitySchema>;

export const UnitSchema = z.object({
  id,
  team: TeamId,
  label: z.string(),
  role: id,
  /** Clé visuelle résolue par le manifeste d'assets du rendu, jamais un fichier. */
  visual: id,
  hp: positive,
  damage: positive,
  /** Vitesse de déplacement en px monde par seconde. */
  speed: positive,
  /** Rayon de collision en px monde (une troupe ~16 px de haut => rayon ~5). */
  radius: positive,
  mass: positive.default(1),
  /** Personnalités possibles pour une troupe anonyme, tirées au sort selon leur poids. */
  personalities: z.record(id, positive),
});
export type UnitDef = z.infer<typeof UnitSchema>;

// ------------------------------------------------------------------ effets
// Briques de comportement fournies par le moteur. Les équipements et les événements
// les combinent : une boule de feu = un projectile qui déclenche des dégâts de zone.

const visualKey = z.string().regex(/^[a-z0-9_]+$/);

/** Où s'applique un effet de zone : sur la cible (défaut) ou autour du lanceur (tourbillon). */
const at = z.enum(['target', 'self']).default('target');

/** Dégâts ponctuels ou de zone. power est relatif aux dégâts du porteur, amount est absolu. */
const DamageEffect = z.object({
  type: z.literal('damage'),
  at,
  power: z.number().min(0).default(0),
  amount: z.number().min(0).default(0),
  /** 0 = la seule unité visée ; sinon tout ce qui est dans le rayon, avec atténuation vers le bord. */
  radius: z.number().min(0).default(0),
  /** Part de l'effet conservée au bord de la zone (1 = uniforme). */
  edge: fraction.default(0.5),
  knockback: z.number().min(0).default(0),
  /** Touche aussi son propre camp (grenades, catastrophes). */
  friendlyFire: z.boolean().default(false),
  visual: visualKey.optional(),
});

const KnockbackEffect = z.object({
  type: z.literal('knockback'),
  at,
  force: positive,
  radius: positive,
  edge: fraction.default(0.5),
  friendlyFire: z.boolean().default(false),
});

const SlowEffect = z.object({
  type: z.literal('slow'),
  at,
  /** Multiplicateur de vitesse pendant l'effet (0.5 = moitié moins vite). */
  factor: z.number().min(0.05).max(1),
  duration: positive,
  radius: z.number().min(0).default(0),
  friendlyFire: z.boolean().default(false),
  visual: visualKey.optional(),
});

/** Rebonds d'une unité touchée à la suivante (laser qui ricoche, éclair en chaîne). */
const RicochetEffect = z.object({
  type: z.literal('ricochet'),
  bounces: z.number().int().positive(),
  range: positive,
  power: z.number().min(0).default(0),
  amount: z.number().min(0).default(0),
  /** Part des dégâts conservée à chaque rebond. */
  falloff: fraction.default(0.7),
  knockback: z.number().min(0).default(0),
  /** Un rebond peut repartir vers un allié : c'est le défaut des upgrades loufoques. */
  friendlyFire: z.boolean().default(false),
  visual: visualKey.default('beam'),
});

/** Propulsion dans les airs : recul horizontal et envol. Les unités lourdes volent moins haut. */
const LaunchEffect = z.object({
  type: z.literal('launch'),
  at,
  /** Vitesse horizontale donnée au centre (px/s, divisée par la masse). */
  force: positive,
  /** Vitesse d'envol au centre (px/s, divisée par la racine de la masse). */
  lift: positive,
  radius: positive,
  edge: fraction.default(0.5),
  friendlyFire: z.boolean().default(false),
  /** false : les héros ne décollent pas (coup de batte qui n'envoie valser que la troupe). */
  heroes: z.boolean().default(true),
});

/** Rayon instantané qui traverse tout ce qui est sur sa ligne jusqu'au mur, puis rebondit. */
const BeamEffect = z.object({
  type: z.literal('beam'),
  /** Largeur du rayon (px monde). */
  width: positive,
  power: z.number().min(0).default(0),
  amount: z.number().min(0).default(0),
  knockback: z.number().min(0).default(0),
  /** Rebonds sur les murs du terrain avant de disparaître. */
  bounces: z.number().int().min(0).default(1),
  /** Temps de charge (s) : le rayon se dessine sur sa trajectoire avant de frapper. On peut l'esquiver. */
  delay: z.number().min(0).default(0),
  /** Part des dégâts conservée après chaque rebond. */
  falloff: fraction.default(0.8),
  friendlyFire: z.boolean().default(false),
  visual: visualKey,
});

/** Étourdissement : l'unité titube (étoiles au-dessus de la tête) puis reprend le combat. */
const StunEffect = z.object({
  type: z.literal('stun'),
  at,
  duration: positive,
  /** 0 = la seule unité visée. */
  radius: z.number().min(0).default(0),
  friendlyFire: z.boolean().default(true),
  visual: visualKey.optional(),
});

/** Renforts : des unités entrent dans l'arène en sautant le muret (supporters du public). */
const SpawnEffect = z.object({
  type: z.literal('spawn'),
  /** Unité créée pour chaque camp. */
  units: z.record(TeamId, id),
  /** Nombre d'unités par camp concerné. */
  count: z.number().int().positive(),
  /** Camps qui reçoivent des renforts : l'un, l'autre, les deux, celui qui est mené, ou celui du lanceur (upgrade). */
  team: z.enum(['gnomes', 'goblins', 'both', 'losing', 'self']),
  /** Hauteur du saut par-dessus le muret (px/s). */
  jump: z.number().min(0).default(140),
  /** Effet visuel joué sur le lanceur (coup de sifflet…) ; aucun par défaut. */
  visual: visualKey.optional(),
  /**
   * D'où viennent les renforts : des gradins (supporters, défaut) ou de la position du lanceur
   * (invocations d'un héros : soldats de bois, cadeaux sortis de la hotte), avec un petit saut.
   */
  from: z.enum(['stands', 'source', 'sky']).default('stands'),
  /** from: 'sky' : les unités tombent du ciel en pluie, éparpillées autour du point visé (rayon en px de terrain). */
  spread: z.number().positive().default(60),
  /** from: 'sky' : 'field' = partout sur le terrain (Clément, 03/12/2026), 'around' = autour du lanceur (spread). */
  area: z.enum(['around', 'field']).default('around'),
  /** from: 'sky' : hauteur de chute (px) ; à l'atterrissage elles rebondissent et bousculent (effet bowling). */
  height: z.number().positive().default(170),
  /** from: 'sky' : écart entre deux chutes (s), pour une vraie averse plutôt qu'un bloc. */
  stagger: z.number().min(0).default(0.12),
});

/**
 * Transformation : quelques ennemis deviennent inoffensifs pendant un moment (bonshommes en pain
 * d'épices, morceaux de charbon). Ils ne bougent plus ni n'attaquent, mais restent vulnérables.
 * Le rendu change leur apparence (clé `skin`, section overlays du manifeste).
 */
const TransformEffect = z.object({
  type: z.literal('transform'),
  at,
  radius: positive,
  /** Nombre maximal d'unités transformées (les plus proches du centre d'abord). */
  maxTargets: z.number().int().positive(),
  duration: positive,
  /** Apparence pendant la transformation (rendu). */
  skin: visualKey,
  /** Les héros sont épargnés : la transformation vise la troupe. */
  heroes: z.boolean().default(false),
  friendlyFire: z.boolean().default(false),
  visual: visualKey.optional(),
  /**
   * Nombre minimal de cibles : en dessous, le sort n'est pas lancé (pas de recharge consommée).
   * Une unité déjà transformée ou avalée n'est jamais une cible.
   */
  minTargets: z.number().int().positive().default(1),
});

/**
 * Mise hors jeu (boule disco, nuage de déprime) : quelques ennemis s'arrêtent de bouger et d'attaquer pendant
 * `duration` et jouent l'animation `anim` (danse ou bouderie), mais restent vulnérables et aux couleurs de leur camp.
 * Mêmes règles de cibles que la transformation : les plus proches du centre, entre minTargets et maxTargets ;
 * une unité déjà hors jeu, transformée ou avalée n'est jamais reprise.
 */
const DisableEffect = z.object({
  type: z.literal('disable'),
  at,
  radius: positive,
  maxTargets: z.number().int().positive(),
  minTargets: z.number().int().positive().default(1),
  duration: positive,
  /** Animation jouée pendant l'effet (rendu) : danse (boule disco) ou bouderie assise sous un petit nuage. */
  anim: z.enum(['dance', 'sulk']),
  heroes: z.boolean().default(false),
  friendlyFire: z.boolean().default(false),
  visual: visualKey.optional(),
});

/**
 * Roulade : le lanceur se déplace comme un projectile pendant `duration` (vers sa cible au départ), rebondit sur
 * les murs du terrain comme une boule de billard et renverse chaque ennemi touché (une fois par roulade).
 * Il finit étourdi `stun` secondes ; après au moins `dance` victimes, il fait une petite danse de victoire.
 */
const RollEffect = z.object({
  type: z.literal('roll'),
  /** Vitesse de la roulade (px/s). */
  speed: positive,
  duration: positive,
  power: z.number().min(0).default(0),
  amount: z.number().min(0).default(0),
  knockback: z.number().min(0).default(0),
  /** Envol des victimes (px/s, divisé par la racine de la masse) ; 0 = elles restent au sol. */
  lift: z.number().min(0).default(0),
  /** false : les héros touchés encaissent mais ne décollent pas. */
  heroes: z.boolean().default(true),
  /** Distance de contact en plus des rayons (px monde). */
  reach: z.number().min(0).default(2),
  /** Étourdissement du lanceur à la fin de la roulade (s). */
  stun: z.number().min(0).default(0),
  /** Victimes nécessaires pour la danse de victoire (0 = jamais) et sa durée (s). */
  dance: z.number().int().min(0).default(0),
  danceTime: positive.default(1.4),
  visual: visualKey.optional(),
});

/**
 * Avaler : la cible (ou l'ennemi le plus proche à portée) disparaît du combat pendant `duration`, puis le lanceur la
 * recrache devant lui (launch). Une unité transformée ou déjà avalée ne peut pas l'être.
 */
const SwallowEffect = z.object({
  type: z.literal('swallow'),
  duration: positive,
  /** Portée (bord à bord, px monde). */
  reach: z.number().min(0).default(6),
  /** Recrachée : vitesse horizontale (px/s, divisée par la masse) et envol (px/s, divisé par la racine de la masse). */
  force: z.number().min(0).default(0),
  lift: z.number().min(0).default(0),
  /** Dégâts à la sortie. */
  power: z.number().min(0).default(0),
  amount: z.number().min(0).default(0),
  /** Les héros sont épargnés par défaut. */
  heroes: z.boolean().default(false),
  visual: visualKey.optional(),
});

/**
 * Bonus sur le lanceur pendant `duration` : dégâts, cadence, vitesse, dégâts subis (armor < 1 = encaisse moins) ;
 * `heal` rend une part des PV max au déclenchement.
 */
const BuffEffect = z.object({
  type: z.literal('buff'),
  duration: positive,
  damage: positive.default(1),
  rate: positive.default(1),
  speed: positive.default(1),
  armor: positive.default(1),
  heal: fraction.default(0),
  visual: visualKey.optional(),
  /**
   * Coups en cône tant que dure le bonus (pouvoir de Chad) : chaque coup au contact frappe tous les ennemis dans un
   * cône devant lui (angle en degrés, portée en px depuis son bord) et les projette (force, lift) vers le fond de l'arène.
   */
  cleave: z
    .object({
      angle: z.number().min(10).max(360).default(110),
      range: positive,
      power: z.number().min(0).default(1),
      force: positive,
      lift: positive,
      heroes: z.boolean().default(true),
    })
    .optional(),
  /** Rendu seul : apparence (clé du manifeste, ex. hero_carl_giga) et taille affichée pendant le bonus. */
  skin: visualKey.optional(),
  scale: positive.optional(),
  /** Rendu seul : « mono » = noir et blanc (géant de Chad, mode Giga, par défaut), « plain » = couleurs d'origine. */
  look: z.enum(['mono', 'plain']).default('mono'),
});

/**
 * Hypnose (pouvoir de Triple T) : pendant `duration`, l'arène tourne au ralenti (`slowdown` fois plus lentement :
 * déplacements, vols, décisions, recharges, projectiles), sauf le lanceur et, avec `allies`, les héros de son camp,
 * qui prennent son apparence et reçoivent `buff` (ses coups de batte en cône, cleave). Le pouvoir s'arrête aussi si le
 * lanceur tombe.
 */
const HypnosisEffect = z.object({
  type: z.literal('hypnosis'),
  duration: positive,
  slowdown: z.number().int().min(2).max(6).default(3),
  allies: z.boolean().default(true),
  buff: BuffEffect.omit({ type: true, duration: true, visual: true }),
  visual: visualKey.optional(),
});

/**
 * Briques « feuilles » (sans effets imbriqués). Ajouter un type d'effet : son schéma ci-dessus, une entrée ici,
 * et son gestionnaire dans src/sim/effects/ (voir docs/extending.md). L'ordre est sans effet sur la lecture.
 */
/**
 * Obstacle : un décor qui sort de terre (sapin de Noël) et occupe le terrain `duration` s ; les unités au sol en sont
 * repoussées et le contournent. Les projectiles passent. Au plus `max` obstacles à la fois : le plus ancien tombe.
 */
const ObstacleEffect = z.object({
  type: z.literal('obstacle'),
  radius: positive,
  duration: positive,
  max: z.number().int().positive().default(2),
  /**
   * Plusieurs obstacles à la fois (positions fixes, sans tirage) : `ring` en cercle de rayon `spread` autour du point,
   * `row` en haie horizontale espacée de `spread` (en travers de la route entre les deux camps), `wall` en mur serré
   * collé à un bord du terrain (côté du point visé), qui ne laisse qu'un passage de l'autre côté.
   */
  count: z.number().int().positive().default(1),
  spread: z.number().min(0).default(0),
  layout: z.enum(['ring', 'row', 'wall']).default('ring'),
  visual: visualKey,
});

/**
 * Rouleau (bûche qui dévale) : un objet part des gradins (point de lancement de l'incident) vers la cible et traverse
 * tout le terrain à `speed`, en renversant chaque unité au sol qu'il touche (une fois). `delay` : sa trace se dessine
 * avant le départ (on peut l'esquiver).
 */
const RollerEffect = z.object({
  type: z.literal('roller'),
  speed: positive,
  /** Demi-largeur de l'objet (px monde). */
  radius: positive,
  amount: z.number().min(0).default(0),
  knockback: z.number().min(0).default(0),
  /** Envol des victimes (px/s, divisé par la racine de la masse). */
  lift: z.number().min(0).default(0),
  delay: z.number().min(0).default(0),
  friendlyFire: z.boolean().default(true),
  visual: visualKey,
});

const EFFECT_SCHEMAS = [
  DamageEffect,
  KnockbackEffect,
  SlowEffect,
  RicochetEffect,
  LaunchEffect,
  BeamEffect,
  SpawnEffect,
  StunEffect,
  TransformEffect,
  DisableEffect,
  RollEffect,
  SwallowEffect,
  BuffEffect,
  HypnosisEffect,
  ObstacleEffect,
  RollerEffect,
] as const;

export type EffectDef = z.infer<(typeof EFFECT_SCHEMAS)[number]> | ProjectileEffectDef | FuseEffectDef;

/** Mèche : l'objet reste posé au sol `delay` secondes, puis ses effets se déclenchent (cadeau explosif). */
export interface FuseEffectDef {
  type: 'fuse';
  delay: number;
  /** Image de l'objet posé (effets visuels du manifeste). */
  visual: string;
  effects: EffectDef[];
}

export interface ProjectileEffectDef {
  type: 'projectile';
  speed: number;
  spread: number;
  /** Hauteur de la cloche (visuel uniquement ; le moteur reste en 2D). */
  arc: number;
  visual: string;
  /** Durée de vol imposée (s) ; sinon distance / vitesse. */
  duration?: number;
  /** Tombe du ciel sur le point visé au lieu de partir du tireur ou des gradins. */
  fromSky: boolean;
  /** Effets déclenchés au point d'impact. */
  effects: EffectDef[];
}

export const EffectSchema: z.ZodType<EffectDef, z.ZodTypeDef, unknown> = z.lazy(() =>
  z.discriminatedUnion('type', [
    ...EFFECT_SCHEMAS,
    z.object({
      type: z.literal('projectile'),
      speed: positive,
      spread: z.number().min(0).default(0),
      arc: z.number().min(0).default(0),
      visual: visualKey,
      duration: positive.optional(),
      fromSky: z.boolean().default(false),
      effects: z.array(EffectSchema).min(1),
    }),
    z.object({
      type: z.literal('fuse'),
      delay: positive,
      visual: visualKey,
      effects: z.array(EffectSchema).min(1),
    }),
  ]),
) as z.ZodType<EffectDef, z.ZodTypeDef, unknown>;

// ------------------------------------------------------------------ capacités

/** Attaque spéciale (upgrade) ou sort (rôle) : une portée, une recharge, des effets. */
const SpecialSchema = z.object({
  minRange: z.number().min(0).default(0),
  maxRange: positive,
  cooldown: positive,
  effects: z.array(EffectSchema).min(1),
  /** Défaut de l'upgrade : le tir part vers un allié, sur soi ou au hasard. */
  misfire: z.object({ chance: fraction, mode: z.enum(['ally', 'self', 'random']) }).optional(),
  /** Plafond d'utilisations par combat (absent = illimité). */
  maxUses: z.number().int().positive().optional(),
  /**
   * Anticipation (s) : le lanceur s'arrête et arme son coup (le rendu le montre), puis les effets partent.
   * Étourdi, projeté, transformé ou avalé pendant ce temps : le coup est annulé (l'utilisation est rendue).
   */
  windup: z.number().min(0).default(0),
  /** Pendant l'anticipation, recule de cette part de sa vitesse (prise d'élan). */
  windupBack: z.number().min(0).default(0),
  /** Déclenchement automatique, sans cible ni portée : quand les PV du lanceur passent sous ce seuil (part des PV max). */
  trigger: z.object({ hpBelow: fraction }).optional(),
});
export type SpecialDef = z.infer<typeof SpecialSchema>;

// ------------------------------------------------------------------ équipements

export const EquipmentSchema = z.object({
  id,
  label: z.string(),
  /** Numéro court affiché lors du vote. */
  short: z.string().max(14),
  /** Accessoire superposé au héros par le rendu (clé du manifeste, section accessories). */
  visual: visualKey,
  /** Rôles (roles.json) auxquels l'upgrade peut être proposée au vote ; absent = tous. */
  roles: z.array(id).min(1).optional(),
  /**
   * Capacité propre d'un héros (donnée dans heroes[].upgrades) : jamais proposée au vote, ni affichée
   * comme accessoire, ni comptée dans les upgrades du héros.
   */
  innate: z.boolean().default(false),
  /**
   * Pack de thème qui propose cette upgrade (ex. « noel ») ; absent = upgrade de base. Les arcs de base ne
   * la proposent jamais : un arc la propose s'il la cite dans son pool (`upgrades` de l'arc).
   */
  pack: id.optional(),
  stats: z
    .object({
      hp: positive.default(1),
      damage: positive.default(1),
      speed: positive.default(1),
      mass: positive.default(1),
      /** Taille (rayon de collision et sprite) : un héros qui grandit. */
      size: positive.default(1),
    })
    .default({}),
  /** Attaque spéciale utilisée quand la cible est à portée et la recharge prête. */
  special: z.lazy(() => SpecialSchema).optional(),
  /**
   * Nouvelle attaque de base, essayée avant celles du rôle (un fantassin qui lance aussi des boules de neige,
   * une portée de mêlée plus longue…).
   */
  attack: AttackSchema.optional(),
  /** Effets ajoutés à chaque coup de base qui touche (étourdit, ralentit, enflamme…), avec une probabilité. */
  onHit: z.object({ chance: fraction.default(1), effects: z.array(z.lazy(() => EffectSchema)).min(1) }).optional(),
  /** Part des dégâts infligés rendue en PV au porteur. */
  lifesteal: fraction.default(0),
  /** Part des dégâts de mêlée reçus renvoyée à l'attaquant (épines). */
  thorns: fraction.default(0),
  /** Effets déclenchés toutes les `every` secondes autour du porteur (aura). */
  passive: z.object({ every: positive, effects: z.array(z.lazy(() => EffectSchema)).min(1) }).optional(),
  /**
   * Upgrade de fin de partie (vote du public) qui se greffe au skin du héros : elle attend ses assets
   * (docs/upgrades-fin-de-partie.md). Purement informatif.
   */
  graft: z.string().optional(),
  /**
   * Talent caché (src/data/talents.json) : débloqué par le vote, jamais proposé comme upgrade ni dessiné en accessoire.
   * Posé par le chargeur sur les entrées du catalogue des talents.
   */
  talent: z.boolean().default(false),
});
export type EquipmentDef = z.infer<typeof EquipmentSchema>;

// ------------------------------------------------------------------ événements d'arène

export const ArenaEventSchema = z.object({
  id,
  label: z.string(),
  /** Poids relatif dans le tirage. */
  weight: positive,
  /** Pas avant ce moment du combat (s). */
  from: z.number().min(0).default(0),
  /** Plus après ce moment (s) : par exemple, pas de renforts juste avant la fin. */
  until: z.number().positive().optional(),
  /** Incident désactivé : il ne compte pas dans le tirage (les seeds existantes restent identiques). */
  enabled: z.boolean().default(true),
  /** Réserve du planning (battle.events.schedule) : petit gag, grand moment, ou seulement quand un créneau l'impose. */
  pool: z.enum(['small', 'big', 'scheduled']).default('small'),
  /** Seulement dans ces biomes (incidents de thème : dinde, bûche, sapin… en biome noel) ; absent : partout. */
  biomes: z.array(id).optional(),
  /** Où l'incident tombe. */
  target: z.enum(['random_point', 'densest', 'random_unit', 'hero', 'straggler', 'leading']),
  /** Avertissement visible avant l'impact (s) : ombre au sol, zone qui clignote. */
  telegraph: z.number().min(0).default(0),
  telegraphRadius: z.number().min(0).default(10),
  visual: visualKey,
  /** Les projectiles d'événement partent des gradins. */
  effects: z.array(EffectSchema).min(1),
});
export type ArenaEventDef = z.infer<typeof ArenaEventSchema>;

export const HeroSchema = z.object({
  id,
  name: z.string(),
  /** Surnom affiché sous le nom ("le vaillant"). */
  label: z.string(),
  /** Autres façons de l'écrire en commentaire, comptées dans le vote (majuscules, accents et article ignorés). */
  aliases: z.array(z.string()).default([]),
  /** Unité de base dont le héros hérite les règles. */
  base: id,
  visual: id,
  /** Personnalité fixe d'un combat à l'autre : c'est l'archétype du héros. */
  personality: id,
  stats: z
    .object({
      hp: positive.default(1),
      damage: positive.default(1),
      speed: positive.default(1),
      size: positive.default(1),
      mass: positive.default(1),
    })
    .default({}),
  /** Équipements de départ ; un arc y ajoute les upgrades gagnées au fil des épisodes. */
  upgrades: z.array(id).default([]),
  /** Garde le sort du rôle de base (lanceur de sorts) ; false pour un héros dont les capacités le remplacent. */
  roleSpell: z.boolean().default(true),
  active: z.boolean().default(true),
});
export type HeroDef = z.infer<typeof HeroSchema>;

const range = z.tuple([z.number(), z.number()]);

/**
 * Réglages fins du comportement. Chaque valeur a un défaut : battle.json peut n'en citer qu'une partie.
 * Facteurs de vitesse relatifs à la vitesse de l'unité, distances en px monde, temps en secondes.
 */
const TuningSchema = z
  .object({
    /** Variation aléatoire des dégâts (multiplicateur tiré dans l'intervalle). */
    damageSpread: range.default([0.75, 1.25]),
    /** Variation des dégâts absolus des effets (incidents d'arène). */
    effectSpread: range.default([0.85, 1.15]),
    /** Variation aléatoire des recharges d'attaque et de spéciale. */
    cooldownJitter: range.default([0.85, 1.15]),
    /** Recharge initiale des attaques spéciales. */
    specialStartCooldown: range.default([1, 3]),
    /** Écart entre deux signatures de héros (capacités innées), tous héros confondus : une à la fois. */
    signatureGap: range.default([6, 8]),
    /**
     * Préparation minimale d'un talent caché (s) : le héros s'arrête et brille avant le déclenchement, le temps que la
     * caméra zoome sur lui (brief du 30/11/2026). Déterministe comme le reste.
     */
    talentWindup: z.number().min(0).default(1),
    /**
     * Pouvoir du jour (talent que le public vient de donner) : son héros le déclenche à ce moment du combat (s), quelle
     * que soit la distance de sa cible (Clément, 05/12/2026 : on doit le voir dès le début, barre d'énergie comprise).
     */
    powerAt: z.number().min(0).default(3),
    /** Les autres talents attendent au moins ce moment (s) quand un pouvoir du jour est joué : il passe en premier. */
    otherTalentsFrom: z.number().min(0).default(15),
    /** Talent interrompu pendant sa préparation (projeté, sonné) : il retente après ce délai (s), pas après toute sa recharge. */
    talentRetry: z.number().min(0).default(1.5),
    /** Quand le créneau s'ouvre, le camp qui n'a pas joué la dernière signature a la main pendant ce temps (s). */
    signatureTurn: z.number().min(0).default(3),
    /** Durée d'une ruée téméraire. */
    rushDuration: range.default([2, 4]),
    /** Moral rendu au-dessus du seuil de panique quand la fuite se termine. */
    panicRecovery: z.number().min(0).default(0.3),
    /** Poids de la mort d'un héros sur le moral de ses voisins. */
    heroDeathWeight: z.number().min(0).default(2.5),
    /** Moral regagné par l'ennemi quand une unité tombe près de lui. */
    moraleGainOnEnemyDeath: z.number().min(0).default(0.05),
    fleeSpeed: positive.default(1.1),
    /** Rayon dans lequel un fuyard évite les ennemis. */
    fleeRadius: positive.default(70),
    /** Probabilité par seconde de quitter une cible surchargée. */
    crowdedRetargetChance: z.number().min(0).default(2),
    /** Temps sans progresser derrière la foule avant de changer de cible. */
    blockedRetargetAfter: positive.default(1.5),
    targeting: z
      .object({
        /** Pénalité de score d'une cible déjà entourée. */
        saturatedPenalty: positive.default(4),
        /** Bonus de score d'un fuyard (moins = plus attirant). */
        fleeingFactor: positive.default(0.8),
        /** Pénalité de la cible qu'on vient d'abandonner. */
        avoidPenalty: positive.default(3),
        /**
         * Rayon de proximité (px, depuis le bord) : s'il y a des ennemis dedans, l'unité choisit parmi eux seulement, et
         * lâche une cible partie plus loin que nearRadius × dropFactor pour un ennemi proche. Personne autour : elle va
         * chercher plus loin. Les tireurs y ajoutent leur portée. (Clément, 05/12/2026 : qu'ils ne courent pas sans cesse.)
         */
        nearRadius: z.number().min(0).default(40),
        dropFactor: z.number().min(1).default(1.6),
        /** Vitesse d'approche (part de la vitesse) quand la cible est à moins de nearRadius : il marche au lieu de courir. */
        closeSpeed: fraction.default(0.6),
      })
      .default({}),
    /** Les tireurs qui gardent leurs distances. */
    ranged: z
      .object({
        /** Recule quand la cible est plus près que cette part de la distance voulue. */
        retreatBelow: fraction.default(0.75),
        retreatSpeed: positive.default(0.85),
        /** Vitesse du pas de côté quand il tient sa position. */
        holdSpeed: z.number().min(0).default(0.35),
        holdMargin: z.number().min(0).default(12),
        /** Part de la portée de tir au-delà de laquelle il se rapproche. */
        holdRangeShare: fraction.default(0.85),
        /** Distance au mur en dessous de laquelle il se sent acculé. */
        wallDistance: positive.default(24),
        /** Acculé au-delà de ce niveau (0..1), il se retourne et se bat. */
        corneredAt: fraction.default(0.7),
        corneredRush: positive.default(1.5),
      })
      .default({}),
    /** Un fantassin s'arrête à cette part de sa portée de mêlée. */
    meleeApproach: fraction.default(0.7),
    charge: z
      .object({
        /** Probabilité par seconde de lancer une charge quand elle est possible. */
        chancePerSecond: z.number().min(0).default(1.5),
        splashDamage: fraction.default(0.5),
        splashKnockback: fraction.default(0.7),
        /** Part de la direction de charge dans la projection (le reste : éloignement du point d'impact). */
        pushAlong: fraction.default(0.6),
        /** Rebond du chargeur à l'impact. */
        recoil: z.number().min(0).default(40),
        cooldownJitter: range.default([0.8, 1.3]),
        /** Part de la recharge appliquée quand la charge ne touche personne. */
        missCooldown: fraction.default(0.5),
        /** Délai minimal avant de frapper après un impact. */
        attackLock: z.number().min(0).default(0.4),
      })
      .default({}),
    separation: z
      .object({
        allyGap: z.number().min(0).default(2.5),
        enemyGap: z.number().min(0).default(0.5),
        /** Distance au-delà de l'écart minimal où la répulsion commence. */
        reach: positive.default(3),
        /** Force de répulsion entre ennemis, relative à celle entre alliés. */
        enemyFactor: z.number().min(0).default(0.6),
      })
      .default({}),
    /** Vitesse à laquelle tourne la direction d'errance (rad/s). */
    wanderTurn: z.number().min(0).default(4),
    walls: z.object({ margin: positive.default(16), push: z.number().min(0).default(1.2) }).default({}),
    /** Attraction vers le centre pour une unité hors de la zone. */
    zonePull: z.number().min(0).default(0.8),
    /** Tolérance (px) pour qu'un tir ou un effet ponctuel touche une unité. */
    hitTolerance: z.number().min(0).default(2.5),
    /** Portée initiale d'un ricochet quand il ne part pas d'une unité visée. */
    ricochetStartReach: z.number().min(0).default(6),
    /** Un gros recul fait sauter l'unité ; à l'atterrissage, elle rebondit tant que la chute est assez rapide. */
    bounce: z
      .object({
        /** Recul (après division par la masse) au-delà duquel l'unité décolle. */
        threshold: z.number().min(0).default(90),
        /** Vitesse d'envol par unité de recul au-delà du seuil. */
        lift: z.number().min(0).default(1),
        /** Part de la vitesse de chute rendue au rebond. */
        restitution: fraction.default(0.45),
        /** Vitesse de chute minimale (px/s) pour rebondir au lieu de se poser. */
        minImpact: z.number().min(0).default(60),
      })
      .default({}),
    /** Corps à corps : le coup part, puis touche après un temps d'armé (calé sur l'image d'impact du sprite). */
    melee: z
      .object({
        /** Délai entre le début du coup de poing et l'impact (s). */
        windup: z.number().min(0).default(0.2),
        /** Marge ajoutée à la portée au moment de l'impact : au-delà, la cible a esquivé. */
        reach: z.number().min(0).default(3),
        /** Coup de pied, de temps en temps à la place du coup de poing : plus lent, recul plus fort. */
        kick: z
          .object({
            chance: fraction.default(0.2),
            windup: z.number().min(0).default(0.3),
            damage: positive.default(1.2),
            knockback: positive.default(2.2),
          })
          .default({}),
      })
      .default({}),
    /** Unités projetées en l'air : elles ne combattent plus jusqu'à l'atterrissage. */
    airborne: z
      .object({
        /** Gravité (px/s²). */
        gravity: positive.default(520),
        /** Part de la vitesse horizontale conservée par seconde en vol (peu de frottement : on vole loin). */
        airDecay: fraction.default(0.55),
        /** Étourdissement après l'atterrissage (s). */
        stun: z.number().min(0).default(0.4),
        /** Dégâts à l'atterrissage, en part des PV max par 100 px/s de vitesse de chute. */
        landingDamage: z.number().min(0).default(0.03),
      })
      .default({}),
    /** K.O. aériens : une unité vaincue est parfois projetée en l'air avant de retomber. */
    koLaunch: z
      .object({
        /** Probabilité de base. */
        chance: fraction.default(0.12),
        /** Probabilité ajoutée par 100 de recul du coup fatal. */
        perKnockback: z.number().min(0).default(0.12),
        maxChance: fraction.default(0.7),
        /** Probabilité pour un héros. */
        heroChance: fraction.default(1),
        lift: range.default([130, 210]),
        /** Multiplicateur du recul horizontal du coup fatal. */
        push: z.number().min(0).default(1.6),
      })
      .default({}),
  })
  .default({});
export type Tuning = z.infer<typeof TuningSchema>;

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** Biome de l'arène : décor, ambiance, et quelques règles physiques (neige glissante…). */
export const BiomeSchema = z.object({
  id,
  label: z.string(),
  palette: z.object({
    ground: hexColor,
    speckles: z.array(hexColor).min(1),
    pebble: hexColor,
    pebbleLight: hexColor,
    line: hexColor,
    wall: hexColor,
    wallDark: hexColor,
    stands: z.tuple([hexColor, hexColor]),
    standsLine: hexColor,
    backdrop: hexColor,
  }),
  /** Particules d'ambiance (rendu uniquement). */
  ambient: z.enum(['none', 'leaves', 'snow', 'embers']).default('none'),
  physics: z
    .object({
      /** Remplace rules.knockbackDecay : plus haut = plus glissant. */
      knockbackDecay: fraction.optional(),
      /** Multiplicateur de vitesse de toutes les unités. */
      speedFactor: positive.default(1),
      /** Multiplicateurs de poids des incidents (par identifiant). */
      eventWeights: z.record(id, z.number().min(0)).default({}),
    })
    .default({}),
});
export type BiomeDef = z.infer<typeof BiomeSchema>;

export const BattleConfigSchema = z.object({
  tickRate: z.number().int().positive(),
  arena: z.object({
    width: positive,
    height: positive,
    /** Terrain de combat (le reste est occupé par le public). */
    field: z.object({ x: z.number(), y: z.number(), width: positive, height: positive }),
  }),
  /** Biome par défaut (un arc ou la régie peuvent en choisir un autre). */
  biome: id.default('sable'),
  /** Déploiement : renforts en seconde vague, troupes qui contournent par les flancs (0 = désactivé). */
  deployment: z
    .object({
      /** Part des troupes gardées en réserve, qui entrent par l'arrière à reserveAt. */
      reserveShare: fraction.default(0),
      reserveAt: positive.default(20),
      /** Part des fantassins du premier rang qui passent par un flanc avant d'engager. */
      flankShare: fraction.default(0),
    })
    .default({}),
  /** Composition de chaque armée : identifiant d'unité -> nombre. Les héros actifs s'y ajoutent. */
  armies: z.record(TeamId, z.record(id, z.number().int().min(0))),
  rules: z.object({
    maxAttackersPerTarget: z.number().int().positive(),
    /** Aléatoire dans le choix de cible (0 = toujours le plus proche). */
    targetRandomness: z.number().min(0),
    /** Intervalle (s) entre deux réévaluations de cible. */
    retargetInterval: z.tuple([positive, positive]),
    /** Multiplicateur global des dégâts : principal levier de la durée des combats. */
    damageScale: positive,
    /** Amortissement du recul par seconde (0..1, part conservée). */
    knockbackDecay: fraction,
    separationStrength: z.number().min(0),
    /** Petite errance permanente pour que la mêlée reste vivante. */
    wander: z.number().min(0),
    moraleRegen: z.number().min(0),
    moraleLossOnHit: z.number().min(0),
    moraleLossOnAllyDeath: z.number().min(0),
    allyDeathRadius: positive,
    /** Rage du camp mené, pour garder des retournements possibles malgré l'écart. */
    underdog: z.object({
      /** Écart de force (0..1) à partir duquel la rage commence. */
      threshold: z.number().min(0),
      /** Écart auquel le bonus est maximal. */
      fullAt: positive,
      /** Bonus de dégâts maximal (0.5 = +50 %). */
      maxBonus: z.number().min(0),
      /** Multiplicateur du bonus pour les héros. */
      heroFactor: z.number().min(0),
    }),
    /** Durée de panique (s). */
    panicDuration: z.tuple([positive, positive]),
    tuning: TuningSchema,
  }),
  /** Gags slapstick : rares, chacun avec une probabilité et un plafond par combat. */
  gags: z
    .object({
      /** Deux chargeurs qui se percutent restent tous deux assommés. */
      headClash: z.object({ chance: fraction.default(1), cap: z.number().int().min(0).default(3), stun: positive.default(1.5) }).default({}),
      /** Danse après un K.O., interrompue par un coup ; seulement à l'écart de la mêlée. */
      victoryDance: z
        .object({
          chance: fraction.default(0.12),
          cap: z.number().int().min(0).default(2),
          duration: positive.default(1.6),
          /** Aucun ennemi à moins de cette distance pour oser danser. */
          isolation: positive.default(28),
        })
        .default({}),
      /** L'arme s'envole sur un gros coup ; l'unité court la ramasser. */
      lostWeapon: z
        .object({
          chance: fraction.default(0.06),
          cap: z.number().int().min(0).default(2),
          /** Distance à laquelle l'arme retombe (px monde). */
          distance: positive.default(16),
          /** Abandon de la recherche après ce délai (s). */
          timeout: positive.default(1.8),
        })
        .default({}),
      /** Effet bowling : une unité qui retombe repousse et étourdit ses voisins (règle permanente). */
      bowling: z
        .object({
          minImpact: z.number().min(0).default(80),
          reach: z.number().min(0).default(3),
          push: z.number().min(0).default(90),
          stun: z.number().min(0).default(0.5),
        })
        .default({}),
    })
    .default({}),
  /** Fréquence des incidents d'arène. */
  events: z.object({
    /** Incidents par minute en début de combat. */
    perMinute: z.number().min(0),
    /** Multiplicateur atteint quand l'arène a fini de rétrécir : les catastrophes s'intensifient. */
    endRamp: z.number().min(1),
    /** Pas d'incident avant (s). */
    firstAt: z.number().min(0),
    /** Variation aléatoire de l'intervalle entre deux incidents. */
    intervalJitter: range.default([0.6, 1.4]),
    /** Les projectiles d'incident partent des gradins : décalage latéral max et recul derrière le muret. */
    launchSpread: z.number().min(0).default(30),
    launchDepth: z.number().min(0).default(20),
    /** Cible "densest" : nombre de candidats tirés et rayon de comptage des voisins. */
    densestCandidates: z.number().int().positive().default(6),
    densestRadius: positive.default(20),
    /** Cible "random_point" : marge par rapport au bord de la zone (0..0.5). */
    pointMargin: z.number().min(0).max(0.45).default(0.1),
    /**
     * Rythme (audit de rétention) : sans temps fort (signature, talent, incident, retournement de jauge) depuis ce délai
     * (s), un incident est lancé tout de suite. 0 : désactivé.
     */
    highlightGap: z.number().min(0).default(0),
    /** Fin lisible : plus d'incident ni de cadeau quand il reste moins d'unités que ce seuil (les héros finissent). 0 : désactivé. */
    quietBelow: z.number().int().min(0).default(0),
    /** Explosions d'incident en attente (ombre au sol) au plus en même temps : au-delà, la suivante attend. 0 : sans limite. */
    maxPending: z.number().int().min(0).default(0),
    /**
     * Planning des incidents (game design du 01/12/2026) : des créneaux fixes à ± jitter s, chacun tire dans une réserve
     * (« small » ou « big », champ pool des incidents) ou impose un incident (event). `finale` : créneau joué seulement
     * avec cet événement final ; quand la finale a ses propres chutes (cadeaux, public), les créneaux restants sautent.
     * Vide : ancien mode (perMinute). perMinute 0 coupe les incidents dans les deux modes.
     */
    schedule: z
      .array(
        z.object({
          at: z.number().min(0),
          jitter: z.number().min(0).default(0),
          pool: z.enum(['small', 'big']).optional(),
          event: id.optional(),
          finale: z.enum(['blizzard', 'gifts', 'invasion']).optional(),
        }),
      )
      .default([]),
    /** Un créneau attend qu'une signature de héros date d'au moins ce délai (s) : pas d'incident par-dessus. */
    signatureGuard: z.number().min(0).default(0),
  }),
  /**
   * Retournements de situation (brief de Clément du 01/12/2026) : 0 à 3 par combat, nombre et leviers tirés de la seed
   * (tirage à part, comme la finale : il ne décale pas le reste du combat avant le premier retournement). Chacun profite
   * au camp mené, s'annonce `warn` s avant son effet et passe dans le bandeau. Leviers : incident sur le camp en tête,
   * renfort de supporters pour le camp mené, rage du camp mené (halo rouge).
   */
  twists: z
    .object({
      /** Poids du nombre de retournements : 0, 1, 2, 3. */
      count: z.tuple([z.number().min(0), z.number().min(0), z.number().min(0), z.number().min(0)]).default([1, 2, 2, 1]),
      /** Poids de chaque levier ; 0 le coupe. */
      levers: z
        .object({ incident: z.number().min(0).default(1), reinforcement: z.number().min(0).default(1), rage: z.number().min(0).default(1) })
        .default({}),
      /** Fenêtre des retournements (s de combat), partagée en tranches égales : un retournement par tranche. */
      window: range.default([12, 32]),
      /** Annonce avant l'effet (s) : bulle du public, bandeau. L'incident annonce par son ombre au sol. */
      warn: z.number().min(0).default(2),
      /** Plus de retournement quand il reste moins de combattants (fin lisible). */
      minAlive: z.number().int().min(0).default(8),
      /** Incidents du levier « événement » (ids d'events.json), lancés sur le camp en tête, même désactivés du tirage normal. */
      incidents: z.array(id).default(['rock_fall', 'meteor']),
      reinforcement: z
        .object({
          count: z.number().int().positive().default(4),
          units: z.record(TeamId, id).default({ gnomes: 'gnome_fan', goblins: 'goblin_fan' }),
          jump: z.number().min(0).default(140),
        })
        .default({}),
      rage: z.object({ bonus: z.number().min(0).default(0.7), duration: positive.default(6) }).default({}),
    })
    .default({}),
  /** Fin de combat maîtrisée : l'arène rétrécit, puis on tranche aux points. */
  ending: z.object({
    shrinkStart: positive,
    shrinkEnd: positive,
    /** Taille finale du terrain, en fraction de sa taille initiale. */
    minScale: z.number().min(0.05).lt(1),
    /** Dégâts par seconde (fraction des PV max) hors de la zone. */
    zoneDamage: z.number().min(0),
    /** Au-delà, victoire aux PV restants. */
    hardCap: positive,
    /**
     * Événement final, tiré au sort (déterministe par seed) et lancé à shrinkStart, quand la zone commence
     * à se resserrer : blizzard, pluie de cadeaux explosifs ou invasion du public. Les incidents listés (events.json,
     * en général enabled: false pour rester hors du tirage normal) tombent toutes les `interval` s.
     */
    finales: z
      .array(
        z.object({
          id: z.enum(['blizzard', 'gifts', 'invasion']),
          weight: positive,
          /** La zone se resserre (blizzard, cadeaux) ; false : le terrain reste entier (invasion du public). */
          shrink: z.boolean().default(true),
          /** Bagarre générale : plus de fuite ni de tir à distance, tout le monde fonce dans la mêlée. */
          brawl: z.boolean().default(false),
          /** Bagarre générale seulement quand il reste au plus ce nombre de combattants (0 : jamais) : finit les poursuites. */
          brawlBelow: z.number().int().min(0).default(0),
          /** Dégâts hors zone (fraction des PV max par seconde) ; par défaut ending.zoneDamage. 0 : la zone rapproche seulement les combattants. */
          zoneDamage: z.number().min(0).optional(),
          interval: positive.default(1),
          /** Accélération de la cadence : intervalle / (1 + accel × secondes depuis le début de l'événement). */
          accel: z.number().min(0).default(0),
          /** Nombre maximal d'incidents (0 : sans limite). */
          drops: z.number().int().min(0).default(0),
          events: z.array(id).default([]),
        }),
      )
      .min(1)
      .default([{ id: 'blizzard', weight: 1, shrink: true, brawl: false, brawlBelow: 0, interval: 1, accel: 0, drops: 0, events: [] }]),
    /**
     * Choix de la fin quand rien ne la force : « rotate » fait tourner les fins dans l'ordre de la liste d'une seed à
     * la suivante (seed 1 la première, seed 2 la deuxième…) ; « weighted » les tire au sort selon weight.
     */
    finalePick: z.enum(['rotate', 'weighted']).default('rotate'),
    /** Pendant l'événement final, les coups des unités font `damageMult` fois plus mal (atteint en `damageRamp` s). */
    damageMult: z.number().min(1).default(1),
    damageRamp: z.number().min(0).default(0),
    /** Même chose pour les tirs (flèches, projectiles d'attaque), qui sinon raflent tout à distance. */
    rangedMult: z.number().min(1).default(1),
  }),
});
export type FinaleId = BattleConfig['ending']['finales'][number]['id'];
export type BattleConfig = z.infer<typeof BattleConfigSchema>;

/** Talents cachés d'un héros : liste ordonnée (débloquée dans l'ordre), puis réserve pour les héros chouchoutés. */
export const HeroTalentsSchema = z.object({
  talents: z.array(id).min(1),
  reserve: z.array(id).default([]),
});
export type HeroTalents = z.infer<typeof HeroTalentsSchema>;

export const GameDataSchema = z
  .object({
    /** Listes de talents par héros (src/data/talents.json) ; les talents eux-mêmes sont dans equipment (talent: true). */
    talents: z.record(id, HeroTalentsSchema).default({}),
    roles: z.array(RoleSchema),
    equipment: z.array(EquipmentSchema),
    biomes: z.array(BiomeSchema).min(1),
    events: z.array(ArenaEventSchema),
    personalities: z.array(PersonalitySchema),
    units: z.array(UnitSchema),
    heroes: z.array(HeroSchema),
    battle: BattleConfigSchema,
  })
  .superRefine((data, ctx) => {
    const roles = new Set(data.roles.map((r) => r.id));
    const personalities = new Set(data.personalities.map((p) => p.id));
    const units = new Set(data.units.map((u) => u.id));
    const issue = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path, message });

    for (const [name, list] of [
      ['roles', data.roles],
      ['personalities', data.personalities],
      ['units', data.units],
      ['heroes', data.heroes],
      ['equipment', data.equipment],
      ['events', data.events],
    ] as const) {
      const seen = new Set<string>();
      list.forEach((item, i) => {
        if (seen.has(item.id)) issue([name, i, 'id'], `identifiant en double : ${item.id}`);
        seen.add(item.id);
      });
    }
    data.units.forEach((u, i) => {
      if (!roles.has(u.role)) issue(['units', i, 'role'], `rôle inconnu : ${u.role}`);
      for (const p of Object.keys(u.personalities)) {
        if (!personalities.has(p)) issue(['units', i, 'personalities'], `personnalité inconnue : ${p}`);
      }
    });
    if (!data.biomes.some((b) => b.id === data.battle.biome)) issue(['battle', 'biome'], `biome inconnu : ${data.battle.biome}`);
    const equipment = new Set(data.equipment.map((e) => e.id));
    data.equipment.forEach((e, i) => e.roles?.forEach((r, j) => roles.has(r) || issue(['equipment', i, 'roles', j], `rôle inconnu : ${r}`)));
    data.heroes.forEach((h, i) => {
      h.upgrades.forEach((up, j) => {
        if (!equipment.has(up)) issue(['heroes', i, 'upgrades', j], `équipement inconnu : ${up}`);
      });
    });
    for (const [hero, list] of Object.entries(data.talents)) {
      if (!data.heroes.some((h) => h.id === hero)) issue(['talents', hero], `héros inconnu : ${hero}`);
      [...list.talents, ...list.reserve].forEach((t, j) => {
        const eq = data.equipment.find((e) => e.id === t);
        if (!eq?.talent) issue(['talents', hero, j], `talent inconnu : ${t}`);
      });
      if (new Set([...list.talents, ...list.reserve]).size !== list.talents.length + list.reserve.length) issue(['talents', hero], 'talent en double');
    }
    data.heroes.forEach((h, i) => {
      if (!units.has(h.base)) issue(['heroes', i, 'base'], `unité de base inconnue : ${h.base}`);
      if (!personalities.has(h.personality)) issue(['heroes', i, 'personality'], `personnalité inconnue : ${h.personality}`);
    });
    const { ending, rules } = data.battle;
    if (!(ending.shrinkStart < ending.shrinkEnd && ending.shrinkEnd <= ending.hardCap))
      issue(['battle', 'ending'], 'attendu : shrinkStart < shrinkEnd <= hardCap');
    for (const f of ending.finales)
      for (const e of f.events)
        if (!data.events.some((x) => x.id === e)) issue(['battle', 'ending', 'finales'], `incident inconnu : ${e}`);
    const t = rules.tuning;
    for (const [name, r] of [['damageSpread', t.damageSpread], ['effectSpread', t.effectSpread], ['cooldownJitter', t.cooldownJitter], ['specialStartCooldown', t.specialStartCooldown], ['signatureGap', t.signatureGap], ['rushDuration', t.rushDuration], ['charge.cooldownJitter', t.charge.cooldownJitter], ['events.intervalJitter', data.battle.events.intervalJitter]] as const) {
      if (r[0] > r[1] || r[0] < 0) issue(['battle', 'rules', 'tuning', name], 'attendu : [min, max] positifs avec min <= max');
    }
    if (rules.underdog.threshold >= rules.underdog.fullAt) issue(['battle', 'rules', 'underdog'], 'attendu : threshold < fullAt');
    for (const key of ['retargetInterval', 'panicDuration'] as const) {
      if (rules[key][0] > rules[key][1]) issue(['battle', 'rules', key], 'attendu : [min, max] avec min <= max');
    }
    data.roles.forEach((r, i) => {
      r.attacks.forEach((a, j) => {
        if (a.minRange >= a.maxRange) issue(['roles', i, 'attacks', j], 'attendu : minRange < maxRange');
        if (a.kind === 'ranged' && !a.projectileSpeed) issue(['roles', i, 'attacks', j], 'projectileSpeed requis pour une attaque à distance');
      });
      if (r.charge && r.charge.minDistance >= r.charge.maxDistance) issue(['roles', i, 'charge'], 'attendu : minDistance < maxDistance');
    });
    // Les renforts doivent désigner des unités du bon camp, où qu'ils soient dans l'arbre des effets.
    forEachEffect(data, (e, path) => {
      if (e.type !== 'spawn') return;
      for (const [team, unitId] of Object.entries(e.units)) {
        const unit = data.units.find((u) => u.id === unitId);
        if (!unit) issue([...path, 'units', team], `unité inconnue : ${unitId}`);
        else if (unit.team !== team) issue([...path, 'units', team], `${unitId} appartient au camp ${unit.team}`);
      }
    });
    for (const [team, army] of Object.entries(data.battle.armies)) {
      for (const unitId of Object.keys(army)) {
        const unit = data.units.find((u) => u.id === unitId);
        if (!unit) issue(['battle', 'armies', team, unitId], `unité inconnue : ${unitId}`);
        else if (unit.team !== team) issue(['battle', 'armies', team, unitId], `${unitId} appartient au camp ${unit.team}`);
      }
    }
  });
export type GameData = z.infer<typeof GameDataSchema>;

type EffectSources = Pick<GameData, 'events' | 'equipment' | 'roles'>;

/**
 * Visite tous les effets des données, où qu'ils soient : incidents, équipements (special, onHit, passive),
 * sorts de rôle, et effets imbriqués (projectile, fuse, ou tout futur effet porteur d'une liste `effects`).
 * Sert aux vérifications croisées ; un nouvel emplacement d'effets s'ajoute ici une seule fois.
 */
export function forEachEffect(data: EffectSources, visit: (effect: EffectDef, path: (string | number)[]) => void): void {
  const walk = (effects: readonly EffectDef[], path: (string | number)[]) =>
    effects.forEach((e, i) => {
      visit(e, [...path, i]);
      if ('effects' in e) walk(e.effects, [...path, i, 'effects']);
    });
  data.events.forEach((ev, i) => walk(ev.effects, ['events', i, 'effects']));
  data.equipment.forEach((eq, i) => {
    if (eq.special) walk(eq.special.effects, ['equipment', i, 'special', 'effects']);
    if (eq.onHit) walk(eq.onHit.effects, ['equipment', i, 'onHit', 'effects']);
    if (eq.passive) walk(eq.passive.effects, ['equipment', i, 'passive', 'effects']);
  });
  data.roles.forEach((r, i) => r.spell && walk(r.spell.effects, ['roles', i, 'spell', 'effects']));
}
