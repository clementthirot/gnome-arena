/**
 * Cris des créatures à partir des enregistrements de Clément (scripts/audio/sources/), décrits dans
 * scripts/audio/voices.json : chaque cri est découpé dans la source, transposé (varispeed ou rubberband),
 * puis converti comme les autres bruitages (convert.ts) vers public/audio/voice/<clé>_<n>.mp3.
 * La clé quitte alors jsfxr (npm run audio:sfxr la saute, sa source ne commence plus par « jsfxr »)
 * et ses anciens MP3 jsfxr sont supprimés.
 *
 *   npm run audio:voices              # toutes les clés de voices.json
 *   npm run audio:voices -- cry_elf   # seulement ces clés
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { FFMPEG, SAMPLE_RATE, convertToMp3 } from './convert';
import { PUBLIC_AUDIO, ROOT, pruneUnreferenced, readLibrary, writeLibrary } from './library';

const VOICES_PATH = join(ROOT, 'scripts/audio/voices.json');

interface VoiceSource {
  file: string;
  credit: string;
  segments: Array<[number, number]>;
}
interface VoiceKey {
  source: string;
  use: number[];
  /** Une liste : chaque cri est décliné à chaque hauteur (variantes). */
  semitones: number | number[];
  method?: 'varispeed' | 'rubberband';
  maxDuration?: number;
  gainDb?: number;
}
interface VoicesFile {
  sources: Record<string, VoiceSource>;
  keys: Record<string, VoiceKey>;
}

/** Les sources de Clément sont enregistrées très bas (crêtes -26 à -34 dB) : on les remonte avant la coupe du
 *  silence (seuil absolu), pour ne rogner ni attaque ni queue. convert.ts renormalise ensuite. */
const PRE_GAIN_DB = 24;
const SILENCE_DB = -70;

function hasRubberband(): boolean {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-filters'], { encoding: 'utf8' });
  return /\brubberband\b/.test(r.stdout ?? '');
}

/** Filtre ffmpeg de transposition. varispeed : hauteur et durée ensemble (rapport 2^(st/12)). */
function pitchFilter(semitones: number, method: 'varispeed' | 'rubberband'): string {
  if (!semitones) return 'anull';
  const ratio = 2 ** (semitones / 12);
  if (method === 'rubberband') return `rubberband=pitch=${ratio.toFixed(6)}:transients=crisp:window=short`;
  return `asetrate=${Math.round(SAMPLE_RATE * ratio)},aresample=${SAMPLE_RATE}`;
}

function main(): void {
  const cfg = JSON.parse(readFileSync(VOICES_PATH, 'utf8')) as VoicesFile;
  const only = new Set(process.argv.slice(2));
  const keys = Object.keys(cfg.keys).filter((k) => !k.startsWith('$') && (!only.size || only.has(k)));
  const library = readLibrary();
  let rubberband: boolean | undefined;
  for (const key of keys) {
    const spec = cfg.keys[key]!;
    const src = cfg.sources[spec.source];
    if (!src) throw new Error(`voices.json : source inconnue « ${spec.source} » pour « ${key} ».`);
    const input = join(ROOT, 'scripts/audio', src.file);
    if (!existsSync(input)) throw new Error(`Source introuvable : ${relative(ROOT, input)}`);
    let method = spec.method ?? 'varispeed';
    if (method === 'rubberband' && !(rubberband ??= hasRubberband())) {
      console.warn(`- ${key} : ffmpeg sans rubberband, varispeed à la place.`);
      method = 'varispeed';
    }
    const pitches = Array.isArray(spec.semitones) ? spec.semitones : [spec.semitones];
    const jobs = pitches.flatMap((st) => spec.use.map((n) => ({ n, st })));
    const files = jobs.map(({ n, st }, i) => {
      const seg = src.segments[n - 1];
      if (!seg) throw new Error(`voices.json : « ${key} » demande le cri ${n}, la source n'en a que ${src.segments.length}.`);
      const [a, b] = seg;
      const rel = `voice/${key}_${i + 1}.mp3`;
      const res = convertToMp3(input, join(PUBLIC_AUDIO, rel), {
        maxDuration: spec.maxDuration ?? 0.95,
        gainDb: spec.gainDb,
        silenceDb: SILENCE_DB,
        filter: [`atrim=${a}:${b}`, 'asetpts=PTS-STARTPTS', `volume=${PRE_GAIN_DB}dB`, pitchFilter(st, method)].join(','),
      });
      console.log(`${rel.padEnd(26)} ← cri ${n} (${a}–${b} s), ${st > 0 ? '+' : ''}${st} dt ${method}  (${res.duration.toFixed(2)} s, gain ${(res.appliedDb + PRE_GAIN_DB).toFixed(1)} dB)`);
      return rel;
    });
    const tones = pitches.map((st) => `${st > 0 ? '+' : ''}${st}`).join(' et ');
    library[key] = {
      files,
      source: `${src.credit} : scripts/audio/${src.file}, cris ${spec.use.join(', ')} transposés de ${tones} demi-tons (${method}, npm run audio:voices)`,
    };
  }
  writeLibrary(library);
  const removed = pruneUnreferenced(library);
  if (removed.length) console.log(`Supprimés (remplacés) : ${removed.join(', ')}`);
}

main();
