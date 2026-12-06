// Types publics du moteur : ce que le rendu et les outils ont le droit de lire.
import type { AttackDef, EffectDef, EquipmentDef, PersonalityDef, RoleDef, SpecialDef, TeamId } from '../data/schema';
import type { GearBonuses } from './gear';

/** Capacité utilisable : attaque spéciale d'une upgrade ou sort du rôle. */
export interface Ability {
  readonly id: string;
  /** Nom court affiché au lancement (« LASER ! »). */
  readonly short: string;
  readonly special?: SpecialDef;
  /** Signature d'un héros (capacité innée) : soumise à l'écart minimal entre deux signatures du combat. */
  readonly signature?: boolean;
  /** Talent caché débloqué par le vote : préparation d'au moins tuning.talentWindup, que le rendu met en scène. */
  readonly talent?: boolean;
}

/** Les 5 états de la machine à états d'une entité. */
export type UnitState = 'choose' | 'approach' | 'attack' | 'flee' | 'dead';

/** Unité en combat. Les bonus cumulés des équipements (onHit, lifesteal, thorns, passives…) viennent de GearBonuses. */
export interface Unit extends GearBonuses {
  readonly index: number;
  readonly team: TeamId;
  readonly defId: string;
  readonly visual: string;
  readonly role: RoleDef;
  readonly personality: PersonalityDef;
  /** Défini pour les héros uniquement. */
  readonly hero?: { id: string; name: string; label: string };
  readonly radius: number;
  readonly mass: number;
  readonly maxHp: number;
  readonly damage: number;
  readonly speed: number;
  /** Upgrades portées (héros). */
  readonly equipment: readonly EquipmentDef[];
  /** Attaques spéciales des upgrades, puis sort du rôle. */
  readonly abilities: readonly Ability[];
  /** Attaques de base : celles des upgrades d'abord, puis celles du rôle. */
  readonly attacks: readonly AttackDef[];
  /** Temps avant le prochain déclenchement de chaque aura (passives, voir GearBonuses). */
  passiveTimers: number[];

  x: number;
  y: number;
  /** Vitesse volontaire (px/s). */
  vx: number;
  vy: number;
  /** Vitesse de recul subie, amortie dans le temps. */
  kx: number;
  ky: number;
  /** Direction du regard (-1 gauche, 1 droite), pour le rendu. */
  facing: number;
  hp: number;
  morale: number;
  state: UnitState;
  target: number;
  retargetIn: number;
  attackCooldowns: number[];
  /** Temps restant de panique ou de charge. */
  stateTimer: number;
  charging: boolean;
  chargeCooldown: number;
  chargeDir: { x: number; y: number };
  /** Ruée téméraire en cours (un peureux qui se jette dans la mêlée). */
  rushTimer: number;
  /** Hauteur au-dessus du sol (0 = au sol) et vitesse verticale : unité projetée en l'air. */
  z: number;
  vz: number;
  /** Étourdissement restant après un atterrissage. */
  stunTimer: number;
  /** Gag en cours : danse de victoire ou course après son arme. */
  gag: 'none' | 'dance' | 'fetch';
  gagTimer: number;
  /** Passage par un flanc avant d'engager (contournement). */
  waypoint: { x: number; y: number } | null;
  /** Où est tombée l'arme perdue. */
  gagX: number;
  gagY: number;
  /** Temps passé à approcher sans se rapprocher (bloqué par la foule). */
  blockedTime: number;
  lastGap: number;
  /** Recharge de l'attaque spéciale de chaque équipement. */
  specialCooldowns: number[];
  /** Transformation en cours (pain d'épices, charbon) : jusqu'à ce moment du combat, et apparence. */
  transformUntil: number;
  transformSkin: string;
  /** Hors jeu (effet disable) : animation jouée tant que transformUntil n'est pas passé ; '' = transformation classique. */
  disableAnim: '' | 'dance' | 'sulk';
  /** Ralentissement en cours (glu, boue). */
  slowUntil: number;
  slowFactor: number;
  /** Utilisations de chaque capacité dans ce combat (plafond maxUses). */
  specialUses: number[];
  /** Anticipation d'une capacité en cours : jusqu'à ce moment du combat (0 = aucune). */
  castUntil: number;
  /** Roulade en cours (boule de billard). */
  roll: RollState | null;
  /** Avalée par une autre unité : hors du combat jusqu'à `until`. */
  swallowed: { by: number; until: number; effect: Extract<EffectDef, { type: 'swallow' }> } | null;
  /** Bonus en cours (mode Giga, géant de Chad) ; cleave : ses coups au contact frappent en cône. */
  buff: { until: number; damage: number; rate: number; speed: number; armor: number; cleave?: NonNullable<Extract<EffectDef, { type: 'buff' }>['cleave']> } | null;
  kills: number;
  damageDealt: number;
  deathTime: number;
}

export interface RollState {
  until: number;
  dx: number;
  dy: number;
  effect: Extract<EffectDef, { type: 'roll' }>;
  /** Unités déjà renversées par cette roulade. */
  hit: number[];
}

export interface Projectile {
  readonly id: number;
  /** Camp épargné ; null = touche tout le monde. */
  readonly team: TeamId | null;
  /** Tireur, ou -1 pour un incident d'arène. */
  readonly owner: number;
  /** Flèche ordinaire : attaque du rôle et dégâts déjà tirés. */
  readonly attack?: AttackDef;
  readonly damage: number;
  /** Projectile d'effet : effets déclenchés à l'impact. */
  readonly effects?: readonly EffectDef[];
  readonly visual: string;
  readonly arc: number;
  /** Tombe du ciel (météore) : le rendu le fait chuter en accélérant au lieu de suivre une cloche. */
  readonly fall?: boolean;
  readonly fromX: number;
  readonly fromY: number;
  readonly toX: number;
  readonly toY: number;
  readonly flightTime: number;
  age: number;
  x: number;
  y: number;
  done: boolean;
}

/** Événements émis pendant un tick, consommés par le rendu (animations) et les mesures. */
export type BattleEvent =
  /** Début d'une attaque ; au corps à corps, le coup touche windup secondes plus tard (événement hit). */
  | { type: 'attack'; unit: number; target: number; kind: 'melee' | 'ranged'; move?: 'punch' | 'kick'; windup?: number }
  | { type: 'hit'; unit: number; source: number; damage: number; knockback: number }
  | { type: 'miss'; x: number; y: number; source: number }
  | { type: 'charge'; unit: number }
  | { type: 'impact'; unit: number; x: number; y: number }
  | { type: 'panic'; unit: number }
  | { type: 'rush'; unit: number }
  | { type: 'death'; unit: number; killer: number }
  | { type: 'zone'; scale: number }
  /** Objet posé au sol, mèche allumée, qui explosera dans `duration` s (cadeau explosif). */
  | { type: 'fuse'; visual: string; x: number; y: number; duration: number }
  /** Début de l'événement final (blizzard, pluie de cadeaux, invasion du public). */
  | { type: 'finale'; finale: 'blizzard' | 'gifts' | 'invasion' }
  /** Capacité déclenchée ; avec windup, ses effets partent windup s plus tard (événement cast), sauf interruption. */
  | { type: 'special'; unit: number; ability: string; misfire: boolean; windup?: number; talent?: boolean }
  | { type: 'cast'; unit: number; ability: string }
  | { type: 'roll'; unit: number; phase: 'start' | 'bounce' | 'end'; hits: number }
  | { type: 'swallow'; unit: number; by: number; duration: number }
  | { type: 'spit'; unit: number; by: number }
  /** skin / scale : apparence et taille affichées pendant le bonus (rendu seul). */
  | { type: 'buff'; unit: number; duration: number; skin?: string; scale?: number; look?: 'mono' | 'plain' }
  /** Hypnose (pouvoir de Triple T) : début (lanceur, camp, héros transformés, ralenti) ou fin. */
  | { type: 'hypnosis'; phase: 'start'; unit: number; team: TeamId; casters: number[]; duration: number; slowdown: number }
  | { type: 'hypnosis'; phase: 'end'; unit: number }
  /** Coup en cône du géant : direction (unitaire), portée depuis le centre, angle total (degrés), unités touchées. */
  | { type: 'cleave'; unit: number; x: number; y: number; dirX: number; dirY: number; range: number; angle: number; hits: number }
  | { type: 'effect'; visual: string; x: number; y: number; radius: number; source: number }
  | { type: 'beam'; visual: string; fromX: number; fromY: number; toX: number; toY: number; width?: number }
  | { type: 'launch'; unit: number }
  | { type: 'bounce'; unit: number; x: number; y: number; impact: number }
  /** Le rayon se charge : sa trajectoire complète, dessinée avant le tir. */
  | { type: 'beamCharge'; visual: string; width: number; duration: number; source: number; segments: BeamSegment[] }
  | { type: 'spawn'; unit: number }
  | { type: 'gag'; unit: number; kind: 'dance' | 'danceInterrupted' | 'weaponLost' | 'weaponFound' | 'headClash' | 'bowled'; x: number; y: number }
  | { type: 'stun'; unit: number; duration: number }
  | { type: 'transform'; unit: number; skin: string; duration: number }
  /** Unité mise hors jeu (danse ou bouderie). */
  | { type: 'disable'; unit: number; anim: 'dance' | 'sulk'; duration: number }
  /** Sort de mise hors jeu lancé : boule disco ou nuage gris au-dessus de la zone, le temps de l'effet. */
  | { type: 'disableZone'; anim: 'dance' | 'sulk'; x: number; y: number; radius: number; duration: number; source: number }
  | { type: 'land'; unit: number; x: number; y: number; impact: number; dead: boolean }
  | { type: 'telegraph'; event: string; visual: string; x: number; y: number; radius: number; duration: number }
  /** Annonce d'un incident (au moment où son télégraphe apparaît). */
  | { type: 'roller'; id: number; phase: 'start' | 'end'; visual: string; radius: number }
  | { type: 'obstacle'; id: number; phase: 'grow' | 'fall'; visual: string; x: number; y: number; radius: number }
  /** twist : lancé par un retournement de situation (le rendu l'annonce avec le camp visé). */
  | { type: 'incident'; event: string; label: string; visual: string; x: number; y: number; twist?: boolean }
  /**
   * Retournement de situation : `warn` l'annonce (bulle du public, bandeau), `go` le déclenche. `team` : le camp mené,
   * qui en profite. Pour le levier « incident », l'annonce est l'ombre au sol de l'incident (événement incident).
   */
  | { type: 'twist'; phase: 'warn' | 'go'; lever: TwistLever; team: TeamId; index: number; event?: string }
  | { type: 'end'; winner: TeamId | 'draw'; reason: 'elimination' | 'timeout' };

export type TwistLever = 'incident' | 'reinforcement' | 'rage';

/** Retournement joué (pour le scout et le fichier d'arc). */
export interface TwistRecord {
  t: number;
  lever: TwistLever;
  /** Camp mené, qui en profite. */
  team: TeamId;
}

export interface BeamSegment {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export interface FieldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BattleResult {
  winner: TeamId | 'draw';
  reason: 'elimination' | 'timeout';
  duration: number;
  survivors: Record<TeamId, number>;
}

/** Décor qui occupe le terrain pour un temps (sapin qui pousse) : les unités au sol le contournent. */
export interface Obstacle {
  id: number;
  x: number;
  y: number;
  radius: number;
  until: number;
  visual: string;
}

/** Objet qui roule à travers le terrain (bûche) : position suivie par le rendu. */
export interface Roller {
  id: number;
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** Distance parcourue (px monde) : le rendu en tire la rotation. */
  travelled: number;
  effect: Extract<EffectDef, { type: 'roller' }>;
  hit: number[];
}
