/**
 * Génère les bruitages du jeu avec jsfxr, de façon reproductible.
 *
 *   npm run audio:sfxr            # toutes les clés de presets.json
 *   npm run audio:sfxr -- hit ding  # seulement ces clés
 *
 * presets.json décrit, pour chaque clé, une pile de couches jsfxr (paramètres explicites et/ou
 * générateur de base jsfxr + mutations) et 0 à 4 variantes (réglages, gigue, transposition).
 * Tout l'aléatoire passe par un PRNG seedé : jsfxr appelle Math.random dans ses générateurs et
 * pour son bruit, on le remplace donc le temps du rendu.
 *
 * Sorties : WAV bruts dans assets-src/audio/sfxr/ (gitignoré), MP3 dans public/audio/sfx/,
 * et la liste dans scripts/audio/library.json.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sfxr, type SfxrParams } from 'jsfxr';
import { SAMPLE_RATE, convertToMp3, encodeWav16 } from './convert';
import { LIBRARY_PATH, PUBLIC_AUDIO, ROOT, pruneUnreferenced, readLibrary, writeLibrary } from './library';

const PRESETS_PATH = join(ROOT, 'scripts/audio/presets.json');
const WAV_DIR = join(ROOT, 'assets-src/audio/sfxr');
const OUT_DIR = join(PUBLIC_AUDIO, 'sfx');

type Num = Record<string, number>;
interface Layer extends Num {}
interface Variant {
  /** Valeurs imposées. « p_x » vise la couche 0, « 2:p_x » la couche 2, « *:p_x » toutes. « gain »/« delay » aussi. */
  set?: Num;
  /** Gigue aléatoire ± (même syntaxe de clés ; sans préfixe = toutes les couches). */
  jitter?: Num;
  /** Transposition de toutes les couches, en demi-tons. */
  semitones?: number;
  /** Appels supplémentaires à Params.mutate() sur toutes les couches. */
  mutate?: number;
}
interface SoundSpec {
  desc: string;
  maxDuration?: number;
  gainDb?: number;
  filter?: string;
  /** Raison si la clé n'a pas de rendu satisfaisant (variants vide). */
  reason?: string;
  layers: Array<Layer & { preset?: string }>;
  variants: Variant[];
}
interface PresetFile {
  seed: number;
  /** filter : filtres ffmpeg appliqués à toutes les clés (avant le filtre propre à la clé). */
  defaults: { maxDuration: number; filter?: string };
  sounds: Record<string, SoundSpec>;
}

const SIGNED = new Set(['p_freq_ramp', 'p_freq_dramp', 'p_arp_mod', 'p_duty_ramp', 'p_pha_offset', 'p_pha_ramp', 'p_lpf_ramp', 'p_hpf_ramp']);
const LAYER_FIELDS = new Set(['gain', 'delay', 'mutate']);

// ---------- PRNG ----------
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Exécute fn avec Math.random remplacé par un PRNG seedé. */
function withSeed<T>(seed: number, fn: () => T): T {
  const original = Math.random;
  Math.random = mulberry32(seed);
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

// ---------- Paramètres ----------
const ParamsCtor = Object.getPrototypeOf(sfxr.generate('tone')).constructor as new () => SfxrParams;

function clampParam(name: string, v: number): number {
  if (name === 'wave_type') return Math.round(Math.max(0, Math.min(3, v)));
  if (SIGNED.has(name)) return Math.max(-1, Math.min(1, v));
  if (name.startsWith('p_')) return Math.max(0, Math.min(1, v));
  return v;
}
function transpose(f: number, semitones: number): number {
  return Math.sqrt(Math.max(0, (f * f + 0.001) * 2 ** (semitones / 12) - 0.001));
}
/** Répartit les clés « i:nom » d'un dictionnaire de variante sur les couches. */
function targets(key: string, nLayers: number, defaultAll: boolean): { layers: number[]; name: string } {
  const m = /^(\*|\d+):(.+)$/.exec(key);
  if (!m) return { layers: defaultAll ? [...Array(nLayers).keys()] : [0], name: key };
  if (m[1] === '*') return { layers: [...Array(nLayers).keys()], name: m[2]! };
  const i = Number(m[1]);
  if (i >= nLayers) throw new Error(`Couche ${i} inexistante (clé « ${key} »)`);
  return { layers: [i], name: m[2]! };
}

interface BuiltLayer { params: SfxrParams; gain: number; delay: number }

function buildVariant(key: string, spec: SoundSpec, variant: Variant, seed: number): BuiltLayer[] {
  const rand = mulberry32(seed ^ 0x9e3779b9);
  const layers: BuiltLayer[] = spec.layers.map((def, li) => {
    const p = new ParamsCtor();
    p.sample_rate = SAMPLE_RATE;
    p.sample_size = 16;
    p.sound_vol = 0.5;
    const layerSeed = (seed + Math.imul(li + 1, 0x85ebca6b)) >>> 0;
    withSeed(layerSeed, () => {
      if (def.preset) {
        const gen = (p as unknown as Record<string, unknown>)[def.preset];
        if (typeof gen !== 'function') throw new Error(`${key} : générateur jsfxr inconnu « ${def.preset} »`);
        (gen as () => void).call(p);
      }
      for (const [k, v] of Object.entries(def)) {
        if (k === 'preset' || LAYER_FIELDS.has(k)) continue;
        if (typeof v !== 'number') throw new Error(`${key} : valeur non numérique pour ${k}`);
        p[k] = v;
      }
      for (let i = 0; i < (def.mutate ?? 0); i++) p.mutate();
    });
    return { params: p, gain: def.gain ?? 1, delay: def.delay ?? 0 };
  });
  const apply = (li: number, name: string, fn: (old: number) => number) => {
    const L = layers[li]!;
    if (name === 'gain') L.gain = fn(L.gain);
    else if (name === 'delay') L.delay = Math.max(0, fn(L.delay));
    else L.params[name] = clampParam(name, fn(Number(L.params[name] ?? 0)));
  };
  for (const [k, v] of Object.entries(variant.set ?? {})) {
    const t = targets(k, layers.length, false);
    for (const li of t.layers) apply(li, t.name, () => v);
  }
  for (const [k, amount] of Object.entries(variant.jitter ?? {})) {
    const t = targets(k, layers.length, true);
    for (const li of t.layers) apply(li, t.name, (old) => old + (rand() * 2 - 1) * amount);
  }
  if (variant.semitones) {
    for (const L of layers) {
      L.params.p_base_freq = transpose(Number(L.params.p_base_freq), variant.semitones);
      const lim = Number(L.params.p_freq_limit);
      if (lim > 0) L.params.p_freq_limit = transpose(lim, variant.semitones);
    }
  }
  if (variant.mutate) {
    layers.forEach((L, li) => withSeed((seed ^ (li * 7919 + 17)) >>> 0, () => {
      for (let i = 0; i < variant.mutate!; i++) L.params.mutate();
    }));
  }
  return layers;
}

/** Rend et mixe les couches ; renvoie des échantillons normalisés à -1 dBFS. */
function render(layers: BuiltLayer[], seed: number): Float32Array {
  const rendered = layers.map((L, li) => {
    const wave = withSeed((seed * 31 + li * 104729) >>> 0, () => sfxr.toWave(L.params));
    return { data: wave.buffer, offset: Math.round(L.delay * SAMPLE_RATE), gain: L.gain };
  });
  const length = Math.max(1, ...rendered.map((r) => r.offset + r.data.length));
  const mix = new Float32Array(length);
  for (const r of rendered) {
    for (let i = 0; i < r.data.length; i++) mix[r.offset + i]! += r.data[i]! * r.gain;
  }
  let peak = 0;
  for (const v of mix) peak = Math.max(peak, Math.abs(v));
  if (peak > 0) {
    const k = 0.89 / peak;
    for (let i = 0; i < length; i++) mix[i]! *= k;
  }
  return mix;
}

// ---------- Programme ----------
function main(): void {
  const file = JSON.parse(readFileSync(PRESETS_PATH, 'utf8')) as PresetFile;
  const only = new Set(process.argv.slice(2));
  const library = readLibrary();
  mkdirSync(WAV_DIR, { recursive: true });
  mkdirSync(OUT_DIR, { recursive: true });
  const rows: string[] = [];
  for (const [key, spec] of Object.entries(file.sounds)) {
    if (key.startsWith('$')) continue;
    if (only.size && !only.has(key)) continue;
    const existing = library[key];
    if (existing && !existing.source.startsWith('jsfxr') && existing.files.length) {
      console.log(`- ${key} : déjà fourni par « ${existing.source} », ignoré.`);
      continue;
    }
    const files: string[] = [];
    spec.variants.forEach((variant, vi) => {
      const n = vi + 1;
      const seed = fnv1a(`${file.seed}:${key}:${n}`);
      const layers = buildVariant(key, spec, variant, seed);
      const samples = render(layers, seed);
      const wavPath = join(WAV_DIR, `${key}_${n}.wav`);
      writeFileSync(wavPath, encodeWav16(samples));
      const rel = `sfx/${key}_${n}.mp3`;
      const res = convertToMp3(wavPath, join(PUBLIC_AUDIO, rel), {
        maxDuration: spec.maxDuration ?? file.defaults.maxDuration,
        gainDb: spec.gainDb,
        filter: [file.defaults.filter, spec.filter].filter(Boolean).join(',') || undefined,
      });
      files.push(rel);
      rows.push(`${rel.padEnd(28)} ${res.duration.toFixed(3)} s  gain ${res.appliedDb.toFixed(1).padStart(5)} dB`);
    });
    library[key] = files.length
      ? { files, source: `jsfxr (généré, seed ${file.seed}, preset scripts/audio/presets.json#${key})` }
      : { files: [], source: 'jsfxr', reason: spec.reason ?? 'Pas de rendu satisfaisant en jsfxr.' };
  }
  writeLibrary(library);
  const removed = pruneUnreferenced(library);
  console.log(rows.join('\n'));
  if (removed.length) console.log(`Supprimés (plus référencés) : ${removed.join(', ')}`);
  console.log(`\n${rows.length} fichiers → ${resolve(OUT_DIR)}\nBibliothèque : ${LIBRARY_PATH}`);
}

main();
