// Manifeste audio : à chaque son du jeu, ses fichiers éventuels (sinon le son synthétisé de audio.ts), sa catégorie
// (bus de mixage), sa variété (hauteur), son plafond et l'origine de ses fichiers. Le thème choisi peut le surcharger
// (clé audio de src/render/themes/<id>.json), comme le manifeste visuel. Mode d'emploi : docs/audio.md.
import { z } from 'zod';
import raw from './audio.manifest.json';
import { DEFAULT_MAX, SOUND_CATEGORIES, type SoundCategory } from './audioMix';
import { overlay, theme } from './themes';

const Category = z.enum(SOUND_CATEGORIES);

const slot = (category: SoundCategory, pitch: number) =>
  z.object({
    /** Chemins relatifs à base (public/audio/) ; plusieurs = variantes, tirées au hasard du son à chaque lecture. */
    files: z.array(z.string()).default([]),
    volume: z.number().min(0).max(4).default(1),
    note: z.string().default(''),
    /** Bus de mixage : music, sfx, voice ou ui (volume réglable par catégorie). */
    category: Category.default(category),
    /** Variation de hauteur à chaque lecture : vitesse tirée dans [1 - pitch, 1 + pitch]. */
    pitch: z.number().min(0).max(0.5).default(pitch),
    /** Au plus tant de lectures simultanées de ce son (en plus du plafond global de 8 bruitages). */
    max: z.number().int().min(1).max(8).default(DEFAULT_MAX),
    /** Origine et licence des fichiers (texte libre), affichées dans la page d'écoute (?mode=sound). */
    source: z.string().default(''),
  });

const AudioManifestSchema = z.object({
  base: z.string().default('audio/'),
  mix: z
    .object({
      master: z.number().min(0).max(1).default(0.5),
      music: z.number().min(0).max(1).default(0.18),
      sfx: z.number().min(0).max(2).default(1),
      voice: z.number().min(0).max(2).default(1),
      ui: z.number().min(0).max(2).default(1),
      /** Baisse de la musique pendant les grosses annonces (dB, négatif). */
      duck: z.number().min(-40).max(0).default(-6),
    })
    .default({}),
  music: z.record(z.string(), slot('music', 0).extend({ loop: z.boolean().default(true) })).default({}),
  sfx: z.record(z.string(), slot('sfx', 0.05)).default({}),
});

export type AudioManifest = z.infer<typeof AudioManifestSchema>;
export type AudioSlot = AudioManifest['sfx'][string];

export function parseAudioManifest(json: unknown, over?: unknown): AudioManifest {
  return AudioManifestSchema.parse(overlay(json, over));
}

export const audioManifest: AudioManifest = parseAudioManifest(raw, theme.audio);

export interface AudioSlotInfo {
  /** « music:… » ou « sfx:… ». */
  key: string;
  files: string[];
  note: string;
  category: SoundCategory;
  source: string;
}

/** Emplacements audio, pour la régie, la page d'écoute et les tests : clé « music:… » ou « sfx:… », fichier ou synthé. */
export function audioSlots(m: AudioManifest = audioManifest): AudioSlotInfo[] {
  const info = (key: string, s: AudioSlot) => ({ key, files: s.files, note: s.note, category: s.category, source: s.source });
  return [...Object.entries(m.music).map(([k, s]) => info(`music:${k}`, s)), ...Object.entries(m.sfx).map(([k, s]) => info(`sfx:${k}`, s))];
}
