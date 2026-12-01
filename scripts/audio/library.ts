/** Lecture/écriture de scripts/audio/library.json et ménage dans public/audio/. */
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const LIBRARY_PATH = join(ROOT, 'scripts/audio/library.json');
export const PUBLIC_AUDIO = join(ROOT, 'public/audio');

export interface LibraryEntry {
  /** Chemins relatifs à public/audio/. */
  files: string[];
  source: string;
  reason?: string;
}
export type Library = Record<string, LibraryEntry>;

export function readLibrary(): Library {
  if (!existsSync(LIBRARY_PATH)) return {};
  return JSON.parse(readFileSync(LIBRARY_PATH, 'utf8')) as Library;
}

export function writeLibrary(lib: Library): void {
  const sorted: Library = {};
  for (const k of Object.keys(lib).sort()) sorted[k] = lib[k]!;
  writeFileSync(LIBRARY_PATH, JSON.stringify(sorted, null, 2) + '\n');
  syncManifest(sorted);
}

export const MANIFEST_PATH = join(ROOT, 'src/render/audio.manifest.json');

/** Reporte files et source de chaque clé dans src/render/audio.manifest.json (section sfx ou music). */
export function syncManifest(lib: Library): void {
  const m = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Record<string, Record<string, { files?: string[]; source?: string }>>;
  for (const [key, e] of Object.entries(lib)) {
    const slot = m.sfx?.[key] ?? m.music?.[key];
    if (!slot) {
      console.warn(`[audio] ${key} : aucun emplacement dans le manifeste, ignoré`);
      continue;
    }
    slot.files = e.files;
    slot.source = e.source;
  }
  writeFileSync(MANIFEST_PATH, JSON.stringify(m, null, 2) + '\n');
}

/** Fichiers à garder dans public/audio/ même s'ils ne sont pas dans la bibliothèque. */
const KEEP = new Set(['LISEZMOI.md']);

/** Supprime les .mp3/.ogg/.wav de public/audio/ que library.json ne référence plus. */
export function pruneUnreferenced(lib: Library): string[] {
  const referenced = new Set(Object.values(lib).flatMap((e) => e.files));
  // Fichiers posés à la main dans le manifeste (musiques de Clément…) : jamais supprimés.
  const m = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8')) as Record<string, Record<string, { files?: string[] }>>;
  for (const sec of [m.music, m.sfx]) for (const slot of Object.values(sec ?? {})) for (const f of slot.files ?? []) referenced.add(f);
  const removed: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        walk(full);
        continue;
      }
      const rel = relative(PUBLIC_AUDIO, full).split(sep).join('/');
      if (KEEP.has(rel) || !/\.(mp3|ogg|wav)$/i.test(name)) continue;
      if (!referenced.has(rel)) {
        rmSync(full);
        removed.push(rel);
      }
    }
  };
  if (existsSync(PUBLIC_AUDIO)) walk(PUBLIC_AUDIO);
  return removed;
}
