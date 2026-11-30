/**
 * Télécharge les packs audio Kenney (CC0) dans assets-src/audio/<pack>/ (dossier gitignoré).
 *
 *   npm run audio:fetch                    # tous les packs
 *   npm run audio:fetch -- impact-sounds   # seulement ceux-là
 *   npm run audio:fetch -- --force         # retélécharge même si déjà présent
 *
 * Pour chaque pack : récupère la page kenney.nl/assets/<pack>, y trouve le lien .zip, le télécharge,
 * le dézippe avec `unzip` (présent sur macOS et la plupart des Linux), puis vérifie qu'un fichier de
 * licence est présent et mentionne CC0. Sinon : arrêt avec un message clair (on ne cherche pas
 * d'autre source). Ensuite : remplir scripts/audio/selection.json et lancer `npm run audio:build`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './library';

export const PACKS = ['rpg-audio', 'impact-sounds', 'casino-audio', 'music-jingles', 'interface-sounds'] as const;
const PAGE = (pack: string) => `https://kenney.nl/assets/${pack}`;
const DEST = join(ROOT, 'assets-src/audio');
const USER_AGENT = 'gnome-arena-audio-fetch/1.0';

class FetchError extends Error {}

async function getText(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, redirect: 'follow' });
  } catch (e) {
    const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
    throw new FetchError(
      `Réseau : impossible de joindre ${url} (${(e as Error).message}).` +
        (proxy ? ' Un proxy est configuré (HTTPS_PROXY) : le fetch de Node 22 ne l\'utilise pas, lancer depuis un réseau direct.' : ''),
    );
  }
  if (!res.ok) throw new FetchError(`HTTP ${res.status} ${res.statusText} sur ${url}.`);
  return res.text();
}

/** Cherche le lien de téléchargement .zip dans la page d'un pack. */
export function findZipUrl(html: string, pageUrl: string): string | null {
  const links = [...html.matchAll(/href\s*=\s*["']([^"']+?\.zip(?:\?[^"']*)?)["']/gi)].map((m) => m[1]!.replace(/&amp;/g, '&'));
  if (!links.length) return null;
  // Préfère un lien « kenney_<pack>.zip » s'il y en a plusieurs.
  const best = links.find((l) => /kenney[_-]/i.test(l)) ?? links[0]!;
  return new URL(best, pageUrl).toString();
}

async function download(url: string, file: string): Promise<number> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { 'user-agent': USER_AGENT }, redirect: 'follow' });
  } catch (e) {
    throw new FetchError(`Réseau : téléchargement impossible de ${url} (${(e as Error).message}).`);
  }
  if (!res.ok) throw new FetchError(`HTTP ${res.status} ${res.statusText} sur ${url}.`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new FetchError(`${url} n'est pas une archive zip (${buf.length} octets reçus).`);
  }
  writeFileSync(file, buf);
  return buf.length;
}

function unzip(zip: string, dir: string): void {
  const r = spawnSync('unzip', ['-o', '-q', zip, '-d', dir], { encoding: 'utf8' });
  if (r.error) throw new FetchError(`Commande « unzip » introuvable : installez-la (ex. brew install unzip) puis relancez.`);
  if (r.status !== 0) throw new FetchError(`unzip a échoué sur ${zip} (code ${r.status}) :\n${r.stderr}`);
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** Vérifie qu'un fichier de licence existe et mentionne CC0 ; renvoie son chemin. */
export function checkLicense(dir: string): string {
  const candidates = walk(dir).filter((f) => /licen[cs]e/i.test(relative(dir, f)) && /\.(txt|md)$|licen[cs]e$/i.test(f));
  if (!candidates.length) {
    throw new FetchError(`Aucun fichier de licence dans ${relative(ROOT, dir)} : import arrêté. Vérifiez le pack à la main sur kenney.nl.`);
  }
  for (const f of candidates) {
    const text = readFileSync(f, 'utf8');
    if (/\bCC0\b|Creative\s+Commons\s+Zero|publicdomain\/zero/i.test(text)) return f;
  }
  throw new FetchError(
    `Licence trouvée (${candidates.map((f) => relative(ROOT, f)).join(', ')}) mais sans mention CC0 : import arrêté, ` +
      `ne pas utiliser ce pack sans vérifier ses conditions.`,
  );
}

async function fetchPack(pack: string, force: boolean): Promise<void> {
  const dir = join(DEST, pack);
  if (!force && existsSync(dir) && walk(dir).some((f) => !f.endsWith('.zip'))) {
    const lic = checkLicense(dir);
    console.log(`= ${pack} : déjà présent (licence ${relative(ROOT, lic)}). --force pour retélécharger.`);
    return;
  }
  const page = PAGE(pack);
  console.log(`> ${pack} : lecture de ${page}`);
  const html = await getText(page);
  const zipUrl = findZipUrl(html, page);
  if (!zipUrl) throw new FetchError(`Pas de lien .zip trouvé sur ${page} (la page a peut-être changé).`);
  if (force && existsSync(dir)) rmSync(dir, { recursive: true });
  mkdirSync(dir, { recursive: true });
  const zipFile = join(dir, `${pack}.zip`);
  console.log(`  téléchargement ${zipUrl}`);
  const size = await download(zipUrl, zipFile);
  unzip(zipFile, dir);
  const lic = checkLicense(dir);
  const audio = walk(dir).filter((f) => /\.(ogg|wav|mp3|flac)$/i.test(f)).length;
  writeFileSync(join(dir, 'SOURCE.txt'), `${page}\n${zipUrl}\nTéléchargé le ${new Date().toISOString()}\n`);
  console.log(`  ok : ${(size / 1e6).toFixed(1)} Mo, ${audio} fichiers audio, licence ${relative(ROOT, lic)}`);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const asked = args.filter((a) => !a.startsWith('--'));
  const unknown = asked.filter((a) => !(PACKS as readonly string[]).includes(a));
  if (unknown.length) {
    console.error(`Pack(s) inconnu(s) : ${unknown.join(', ')}. Packs prévus : ${PACKS.join(', ')}.`);
    process.exit(2);
  }
  mkdirSync(DEST, { recursive: true });
  for (const pack of asked.length ? asked : PACKS) {
    try {
      await fetchPack(pack, force);
    } catch (e) {
      if (e instanceof FetchError) {
        console.error(`\n✗ ${pack} : ${e.message}`);
        process.exit(1);
      }
      throw e;
    }
  }
  console.log(`\nPacks dans ${relative(ROOT, DEST)}/. Étape suivante : remplir scripts/audio/selection.json puis npm run audio:build.`);
}

// Lancé directement (pas importé) : on exécute.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) void main();
