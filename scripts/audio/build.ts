/**
 * Convertit les sons choisis dans scripts/audio/selection.json (fichiers de assets-src/audio/<pack>/…,
 * voir npm run audio:fetch) vers public/audio/<categorie>/<cle>_<n>.mp3, avec les mêmes réglages
 * ffmpeg que les bruitages jsfxr, et met à jour scripts/audio/library.json.
 *
 *   npm run audio:build            # toutes les clés de selection.json
 *   npm run audio:build -- hit     # seulement ces clés
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { convertToMp3 } from './convert';
import { PUBLIC_AUDIO, ROOT, pruneUnreferenced, readLibrary, writeLibrary } from './library';

const SELECTION_PATH = join(ROOT, 'scripts/audio/selection.json');
const SRC = join(ROOT, 'assets-src/audio');

type Category = 'sfx' | 'music';
interface SelectionItem {
  category?: Category;
  files: string[];
  maxDuration?: number;
  gainDb?: number;
  filter?: string;
  /** Transposition fixe en demi-tons (varispeed, voir convert.ts). */
  semitones?: number;
  /** Pourquoi ce choix (texte libre, non utilisé par le script). */
  why?: string;
}

/** Réglages par catégorie : bruitages < 1 s (2 s pour foule/vent, à préciser par maxDuration), musiques sans limite. */
const CATEGORY_DEFAULTS: Record<Category, { maxDuration: number; meanDb: number }> = {
  sfx: { maxDuration: 0.95, meanDb: -20 },
  music: { maxDuration: Infinity, meanDb: -18 },
};

function normalize(key: string, raw: unknown): SelectionItem {
  const item: SelectionItem = Array.isArray(raw) ? { files: raw as string[] } : (raw as SelectionItem);
  if (!item || !Array.isArray(item.files) || item.files.some((f) => typeof f !== 'string')) {
    throw new Error(`selection.json : « ${key} » doit être une liste de chemins ou un objet { files: [...] }.`);
  }
  const category = item.category ?? 'sfx';
  if (!(category in CATEGORY_DEFAULTS)) throw new Error(`selection.json : catégorie inconnue « ${category} » pour « ${key} ».`);
  return { ...item, category };
}

/** Sources qui ont fourni un fichier, pour la mention dans library.json (« Kenney impact-sounds (CC0) »). */
function describeSources(files: string[]): string {
  const packs = [...new Set(files.map((f) => f.split('/')[0]!))];
  return packs.map((p) => `Kenney ${p} (CC0, https://kenney.nl/assets/${p})`).join(' + ');
}

function main(): void {
  if (!existsSync(SELECTION_PATH)) throw new Error(`Fichier manquant : ${relative(ROOT, SELECTION_PATH)}`);
  const selection = JSON.parse(readFileSync(SELECTION_PATH, 'utf8')) as Record<string, unknown>;
  const only = new Set(process.argv.slice(2));
  const keys = Object.keys(selection).filter((k) => !k.startsWith('$') && (!only.size || only.has(k)));
  if (!keys.length) {
    console.log('selection.json ne contient aucune clé : rien à convertir (voir l\'exemple dans $comment).');
    return;
  }
  const library = readLibrary();
  const missing: string[] = [];
  const items = keys.map((key) => {
    const item = normalize(key, selection[key]);
    for (const f of item.files) if (!existsSync(join(SRC, f))) missing.push(`${key} : assets-src/audio/${f}`);
    return [key, item] as const;
  });
  if (missing.length) {
    console.error(`Fichiers sources introuvables (lancer npm run audio:fetch ?) :\n  ${missing.join('\n  ')}`);
    process.exit(1);
  }
  for (const [key, item] of items) {
    const cat = item.category!;
    const defaults = CATEGORY_DEFAULTS[cat];
    const files = item.files.map((src, i) => {
      const rel = `${cat}/${key}_${i + 1}.mp3`;
      const res = convertToMp3(join(SRC, src), join(PUBLIC_AUDIO, rel), {
        maxDuration: item.maxDuration ?? defaults.maxDuration,
        meanDb: defaults.meanDb,
        gainDb: item.gainDb,
        filter: item.filter,
        semitones: item.semitones,
      });
      console.log(`${rel.padEnd(30)} ← ${src}  (${res.duration.toFixed(2)} s, ${res.appliedDb.toFixed(1)} dB)`);
      return rel;
    });
    const tweaks = [item.semitones ? `${item.semitones > 0 ? '+' : ''}${item.semitones} demi-tons` : '', item.filter ? `filtre ${item.filter}` : '']
      .filter(Boolean)
      .join(', ');
    library[key] = { files, source: `${describeSources(item.files)} : ${item.files.join(', ')}${tweaks ? ` (${tweaks})` : ''}` };
  }
  writeLibrary(library);
  const removed = pruneUnreferenced(library);
  if (removed.length) console.log(`Supprimés (remplacés) : ${removed.join(', ')}`);
}

main();
