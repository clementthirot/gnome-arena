/**
 * Conversion ffmpeg partagée par les scripts audio (sfxr.ts, build.ts).
 *
 * Réglages communs : mono, 44,1 kHz, coupe le silence de tête et de queue, limite la durée
 * (fondu de sortie court pour éviter le clic), normalise le niveau (moyenne visée, pic plafonné),
 * encode en MP3 CBR sans métadonnées (sortie reproductible bit à bit pour une même version de ffmpeg).
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';
export const SAMPLE_RATE = 44100;

export interface ConvertOptions {
  /** Durée maximale en secondes (après coupe du silence). Infinity = pas de limite. */
  maxDuration: number;
  /** Correction de niveau propre au son, en dB (appliquée à la moyenne visée, jamais au-delà du pic). */
  gainDb?: number;
  /** Filtres ffmpeg supplémentaires (syntaxe -af), insérés avant la coupe du silence. */
  filter?: string;
  /** Transposition fixe en demi-tons, en varispeed (rééchantillonnage : hauteur et durée changent ensemble,
   *  +12 = une octave plus haut et deux fois plus court). Appliquée avant filter et la limite de durée. */
  semitones?: number;
  /** Pic maximal en dBFS. Défaut -3. */
  peakDb?: number;
  /** Niveau moyen visé en dBFS, mesuré avec une pondération proche de la courbe K (EBU R128) :
   *  les graves comptent moins, les 2-6 kHz un peu plus. Défaut -20. */
  meanDb?: number;
  /** Seuil de silence en dBFS. Défaut -50. */
  silenceDb?: number;
  /** Débit MP3. Défaut 96k. */
  bitrate?: string;
}

export interface ConvertResult {
  duration: number;
  /** Niveaux mesurés avant gain. */
  inMeanDb: number;
  inPeakDb: number;
  /** Gain appliqué en dB. */
  appliedDb: number;
}

function run(args: string[]): string {
  const r = spawnSync(FFMPEG, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) {
    throw new Error(`ffmpeg introuvable ou impossible à lancer (${FFMPEG}) : ${r.error.message}`);
  }
  if (r.status !== 0) {
    throw new Error(`ffmpeg a échoué (code ${r.status}) : ffmpeg ${args.join(' ')}\n${r.stderr.slice(-2000)}`);
  }
  return r.stderr;
}

/** Chaîne commune : mono 44,1 kHz, filtres libres, coupe du silence aux deux bouts, limite de durée. */
function baseChain(opts: ConvertOptions): string[] {
  const thr = `${opts.silenceDb ?? -50}dB`;
  const chain = [
    `aresample=${SAMPLE_RATE}`,
  ];
  if (opts.semitones) {
    chain.push(`asetrate=${Math.round(SAMPLE_RATE * 2 ** (opts.semitones / 12))}`, `aresample=${SAMPLE_RATE}`);
  }
  chain.push('aformat=sample_fmts=fltp:channel_layouts=mono', 'highpass=f=30');
  if (opts.filter) chain.push(opts.filter);
  chain.push(
    `silenceremove=start_periods=1:start_threshold=${thr}:start_silence=0.004`,
    'areverse',
    `silenceremove=start_periods=1:start_threshold=${thr}:start_silence=0.02`,
    'areverse',
  );
  if (Number.isFinite(opts.maxDuration)) chain.push(`atrim=0:${opts.maxDuration}`);
  return chain;
}

/** Approximation de la pondération K (R128) : passe-haut + plateau aigu, pour comparer des sons
 *  très courts que loudnorm/ebur128 (fenêtres de 400 ms) mesurent mal. */
const K_WEIGHTING = 'highpass=f=100,treble=g=4:f=1500';

function volumedetect(input: string, chain: string[]): { meanDb: number; peakDb: number; samples: number } {
  const log = run(['-hide_banner', '-nostats', '-i', input, '-af', [...chain, 'volumedetect'].join(','), '-f', 'null', '-']);
  // ffmpeg peut initialiser le graphe deux fois : on garde le dernier rapport.
  const last = (re: RegExp) => [...log.matchAll(re)].at(-1);
  const mean = last(/mean_volume:\s*(-?[\d.]+|-inf) dB/g);
  const peak = last(/max_volume:\s*(-?[\d.]+|-inf) dB/g);
  const n = last(/n_samples:\s*(\d+)/g);
  if (!mean || !peak || !n) throw new Error(`Analyse impossible (fichier vide ou entièrement silencieux ?) : ${input}`);
  if (mean[1] === '-inf' || peak[1] === '-inf') throw new Error(`Fichier silencieux : ${input}`);
  let peakDb = Number(peak[1]);
  // volumedetect passe par du 16 bits : un pic au-delà de 0 dBFS (fréquent dans les .ogg flottants des packs,
  // jusqu'à +3 dB après mixage mono) y est écrêté à 0. On relit alors le vrai pic en flottant avec astats, sinon
  // le plafond de pic serait dépassé (écrêtage du MP3). Les sources sous 0 dBFS (jsfxr) gardent la mesure d'avant.
  if (peakDb >= 0) {
    const stats = run(['-hide_banner', '-nostats', '-i', input, '-af', [...chain, 'astats=measure_perchannel=none:measure_overall=Peak_level'].join(','), '-f', 'null', '-']);
    const p = [...stats.matchAll(/Peak level dB:\s*(-?[\d.]+)/g)].at(-1);
    if (p) peakDb = Math.max(peakDb, Number(p[1]));
  }
  return { meanDb: Number(mean[1]), peakDb, samples: Number(n[1]) };
}

/** Mesure niveau moyen pondéré, pic et nombre d'échantillons après la chaîne commune. */
export function analyze(input: string, opts: ConvertOptions): { meanDb: number; peakDb: number; samples: number } {
  const chain = baseChain(opts);
  const plain = volumedetect(input, chain);
  const weighted = volumedetect(input, [...chain, K_WEIGHTING]);
  return { meanDb: weighted.meanDb, peakDb: plain.peakDb, samples: plain.samples };
}

/** Convertit un fichier audio quelconque vers un MP3 mono normalisé. */
export function convertToMp3(input: string, output: string, opts: ConvertOptions): ConvertResult {
  const a = analyze(input, opts);
  const duration = a.samples / SAMPLE_RATE;
  if (duration <= 0) throw new Error(`Rien à garder après coupe du silence : ${input}`);
  const peakTarget = opts.peakDb ?? -3;
  const meanTarget = (opts.meanDb ?? -20) + (opts.gainDb ?? 0);
  const applied = Math.min(meanTarget - a.meanDb, peakTarget - a.peakDb);
  const fadeOut = Math.min(0.03, duration / 4);
  const chain = [
    ...baseChain(opts),
    'afade=t=in:d=0.002',
    `afade=t=out:st=${(duration - fadeOut).toFixed(5)}:d=${fadeOut.toFixed(5)}`,
    `volume=${applied.toFixed(2)}dB`,
  ];
  mkdirSync(dirname(output), { recursive: true });
  run([
    '-hide_banner', '-nostats', '-loglevel', 'error', '-y',
    '-i', input,
    '-af', chain.join(','),
    '-ac', '1', '-ar', String(SAMPLE_RATE),
    '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact',
    '-c:a', 'libmp3lame', '-b:a', opts.bitrate ?? '96k', '-id3v2_version', '0', '-write_id3v1', '0',
    output,
  ]);
  return { duration, inMeanDb: a.meanDb, inPeakDb: a.peakDb, appliedDb: applied };
}

/** Écrit un WAV PCM 16 bits mono à partir d'échantillons flottants [-1, 1]. */
export function encodeWav16(samples: Float32Array | number[], sampleRate = SAMPLE_RATE): Buffer {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]!));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}
