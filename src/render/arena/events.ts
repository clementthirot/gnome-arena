// Aiguillage des événements du combat vers le rendu : la table des bruitages, et le type des tables de
// réactions visuelles (une fonction par type d'événement). Mode d'emploi : docs/rendu.md.
import type { Battle } from '../../sim/battle';
import type { BattleEvent } from '../../sim/types';
import { sound, type SoundKind } from '../audio';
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
  hit: (e) => (e.knockback > 100 || e.damage > 8 ? 'heavy' : 'hit'),
  attack: (e) => (e.kind === 'ranged' ? 'arrow' : undefined),
  effect: (e) => {
    if (e.radius >= manifest.staging.camera.bigImpactRadius) return 'explosion';
    if (e.radius >= 12) return 'heavy';
    return e.visual === 'tomato_splat' ? 'splat' : undefined;
  },
  beamCharge: 'laserCharge',
  beam: (e) => (e.width ? 'laser' : undefined),
  launch: 'whoosh',
  land: 'land',
  bounce: 'land',
  gag: (e) => (e.kind === 'headClash' ? 'bonk' : undefined),
  swallow: 'swallow',
  spit: 'spit',
  roll: (e) => (e.phase === 'start' ? 'roll' : e.phase === 'bounce' ? 'land' : undefined),
  buff: 'giga',
  transform: 'transform',
  incident: 'ooh',
  death: (e, battle) => (battle.units[e.unit].hero ? ['ooh', 'cheer'] : undefined),
};

/** Joue le bruitage d'un événement du combat (table EVENT_SOUNDS). */
export function playEventSound(e: BattleEvent, battle: Battle): void {
  const rule = EVENT_SOUNDS[e.type] as SoundRule<EventType> | undefined;
  if (!rule) return;
  const kinds = typeof rule === 'string' ? rule : rule(e, battle);
  if (typeof kinds === 'string') sound.play(kinds);
  else if (kinds) for (const k of kinds) sound.play(k);
}
