// Aiguillage des événements du combat vers le rendu : la table des bruitages, et le type des tables de
// réactions visuelles (une fonction par type d'événement). Mode d'emploi : docs/rendu.md.
import type { Battle } from '../../sim/battle';
import type { BattleEvent } from '../../sim/types';
import { sound, type SoundKind } from '../audio';
import type { Unit } from '../../sim/types';
import { manifest } from '../manifest';

export type EventType = BattleEvent['type'];
export type EventOf<K extends EventType> = Extract<BattleEvent, { type: K }>;

/** Une réaction (optionnelle) par type d'événement, typée par l'événement qu'elle reçoit. */
export type EventHandlers = { [K in EventType]?: (e: EventOf<K>) => void };

/** Appelle la réaction prévue pour cet événement, s'il y en a une. */
export function dispatch(handlers: EventHandlers, e: BattleEvent): void {
  (handlers[e.type] as ((e: BattleEvent) => void) | undefined)?.(e);
}

type SoundRule<K extends EventType> = SoundKind | ((e: EventOf<K>, battle: Battle) => SoundKind | readonly SoundKind[] | undefined);

/**
 * Bruitage de chaque événement : un son fixe, ou une fonction qui choisit (rien, un son, ou plusieurs joués dans l'ordre).
 * Les sons eux-mêmes (fichier ou synthé, écart minimal entre deux sons identiques) sont dans audio.ts / audio.manifest.json.
 */
export const EVENT_SOUNDS: { [K in EventType]?: SoundRule<K> } = {
  hit: (e, battle) => (e.knockback > 100 || e.damage > 8 ? 'heavy' : rangedHit(battle.units[e.source], battle.units[e.unit]) ? 'arrow_hit' : 'hit'),
  attack: (e) => (e.kind === 'ranged' ? 'arrow' : undefined),
  effect: (e) => {
    // Coup de batte (signature de Triple T) : l'élan, puis le gros coup.
    if (e.visual === 'bat_bonk') return ['bat_swing', 'heavy'];
    // Boule disco et nuage de déprime : leur son vient du sort lui-même (disableZone).
    if (e.visual === 'disco_flash' || e.visual === 'gloom_puff') return undefined;
    if (e.radius >= manifest.staging.camera.bigImpactRadius) return 'explosion';
    if (e.radius >= 12) return 'heavy';
    if (e.visual === 'potato_splat') return 'potato_plop';
    return e.visual === 'tomato_splat' ? 'splat' : undefined;
  },
  beamCharge: 'laserCharge',
  beam: (e) => (e.width ? 'laser' : undefined),
  // Mini Patate Raclette qui tombe du ciel : la voix de Clément (8 variantes) à la place du whoosh.
  spawn: (e, battle) => (battle.units[e.unit]?.defId === 'mini_patate' ? 'mini_patate_drop' : undefined),
  launch: (e, battle) => (battle.units[e.unit]?.defId === 'mini_patate' ? undefined : 'whoosh'),
  land: 'land',
  bounce: 'land',
  gag: (e) => (e.kind === 'headClash' ? 'bonk' : undefined),
  swallow: 'swallow',
  spit: 'spit',
  roll: (e) => (e.phase === 'start' ? 'roll' : e.phase === 'bounce' ? 'land' : undefined),
  // Géant (skin) : le thème de Chad en plus du « giga ».
  buff: (e) => (e.skin ? ['giga', 'giga_chad_theme'] : 'giga'),
  // Coup en cône du géant : l'élan de la batte puis le gros coup.
  cleave: () => ['bat_swing', 'heavy'],
  transform: 'transform',
  disableZone: (e) => (e.anim === 'dance' ? 'disco' : 'gloom'),
  incident: 'ooh',
  // Retournement de situation : rumeur du public à l'annonce, cri à l'effet (l'incident a déjà le sien).
  twist: (e) => (e.lever === 'incident' ? undefined : e.phase === 'warn' ? 'ooh' : 'cheer'),
  // Préparation d'un talent caché (aura et zoom, voir talents.ts).
  special: (e) => (e.talent ? 'talent_charge' : undefined),
  // Déclenchement d'un talent (pouvoir voté) : le power-up, pendant le focus sur le héros (Clément, 03/12/2026).
  cast: (e, battle) => (battle.units[e.unit]?.abilities.find((a) => a.id === e.ability)?.talent ? 'powerup' : undefined),
  // Héros K.O. : le son du K.O. et la foule ; une troupe : le cri de son camp (lutins aigus, vilains graves),
  // au plus un toutes les 0,5 s (groupe « cry » de audio.ts).
  death: (e, battle) => {
    const u = battle.units[e.unit];
    if (u.hero) return ['ko_hero', 'cheer'];
    return u.team === 'gnomes' ? 'cry_elf' : 'cry_villain';
  },
};

/**
 * Coup reçu d'un tireur, de loin : la flèche (ou le caillou) qui touche. Les événements hit ne disent pas d'où vient
 * le coup ; un tireur dont la cible est hors de portée de ses attaques au contact l'a forcément touchée à distance.
 */
export function rangedHit(source: Unit | undefined, target: Unit | undefined): boolean {
  if (!source || !target || !source.attacks.some((a) => a.kind === 'ranged')) return false;
  const reach = Math.max(0, ...source.attacks.filter((a) => a.kind === 'melee').map((a) => a.maxRange));
  const gap = Math.hypot(source.x - target.x, source.y - target.y) - source.radius - target.radius;
  return gap > reach + 4;
}

/** Joue le bruitage d'un événement du combat (table EVENT_SOUNDS). */
export function playEventSound(e: BattleEvent, battle: Battle): void {
  const rule = EVENT_SOUNDS[e.type] as SoundRule<EventType> | undefined;
  if (!rule) return;
  const kinds = typeof rule === 'string' ? rule : rule(e, battle);
  if (typeof kinds === 'string') sound.play(kinds);
  else if (kinds) for (const k of kinds) sound.play(k);
}
