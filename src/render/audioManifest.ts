// Manifeste audio : à chaque son du jeu, ses fichiers éventuels (sinon le son synthétisé de audio.ts).
// Le thème choisi peut le surcharger (clé audio de src/render/themes/<id>.json), comme le manifeste visuel.
import { z } from 'zod';
import raw from './audio.manifest.json';
import { overlay, theme } from './themes';

const Slot = z.object({
  /** Chemins relatifs à base (public/audio/) ; plusieurs = variantes jouées à tour de rôle. */
  files: z.array(z.string()).default([]),
  volume: z.number().min(0).max(4).default(1),
  note: z.string().default(''),
});

const AudioManifestSchema = z.object({
  base: z.string().default('audio/'),
  mix: z.object({ master: z.number().min(0).max(1).default(0.5), music: z.number().min(0).max(1).default(0.18), sfx: z.number().min(0).max(2).default(1) }).default({}),
  music: z.record(z.string(), Slot.extend({ loop: z.boolean().default(true) })).default({}),
  sfx: z.record(z.string(), Slot).default({}),
});

export type AudioManifest = z.infer<typeof AudioManifestSchema>;

export function parseAudioManifest(json: unknown, over?: unknown): AudioManifest {
  return AudioManifestSchema.parse(overlay(json, over));
}

export const audioManifest: AudioManifest = parseAudioManifest(raw, theme.audio);

/** Emplacements audio, pour la régie et les tests : clé « music:… » ou « sfx:… », fichier ou synthé. */
export function audioSlots(m: AudioManifest = audioManifest): { key: string; files: string[]; note: string }[] {
  return [
    ...Object.entries(m.music).map(([k, s]) => ({ key: `music:${k}`, files: s.files, note: s.note })),
    ...Object.entries(m.sfx).map(([k, s]) => ({ key: `sfx:${k}`, files: s.files, note: s.note })),
  ];
}
