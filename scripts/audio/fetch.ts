/**
 * Importe les packs audio Kenney (CC0) dans assets-src/audio/<pack>/ (dossier gitignoré).
 *
 * Kenney n'a pas de lien direct (bouton + fenêtre de don, robots refusés) : les zips se téléchargent à la main
 * depuis kenney.nl/assets/<pack> et se déposent tels quels dans assets-src/audio/a-trier/. Le script les
 * reconnaît à leur nom ; s'il en manque, il liste les pages à ouvrir.
 *
 *   npm run audio:fetch                    # tous les packs
 *   npm run audio:fetch -- impact-sounds   # seulement ceux-là
 *   npm run audio:fetch -- --force         # réimporte même si déjà présent
 *
 * Pour chaque pack : prend le zip déposé, le dézippe avec `unzip` (présent sur macOS et la plupart des Linux), puis vérifie qu'un fichier de
 * licence est présent et mentionne CC0. Sinon : arrêt avec un message clair (on ne cherche pas
 * d'autre source). Ensuite : remplir scripts/audio/selection.json et lancer `npm run audio:build`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT } from './library';

export const PACKS = ['rpg-audio', 'impact-sounds', 'casino-audio', 'music-jingles', 'interface-sounds'] as const;
const PAGE = (pack: string) => `https://kenney.nl/assets/${pack}`;
const DEST = join(ROOT, 'assets-src/audio');
const INBOX = join(DEST, 'a-trier');

class FetchError extends Error {}

/** Zip déposé à la main dans assets-src/audio/a-trier/ : reconnu à son nom (« kenney_rpg-audio.zip », « rpg-audio.zip »…). */
export function localZip(pack: string, dir = INBOX): string | null {
  if (!existsSync(dir)) return null;
  const key = pack.replace(/[-_ ]/g, '');
  const f = readdirSync(dir).find((n) => /\.zip$/i.test(n) && n.toLowerCase().replace(/[-_ ]/g, '').includes(key));
  return f ? join(dir, f) : null;
}

function manualHelp(pack: string): string {
  const missing = PACKS.filter((p) => !localZip(p));
  return (
    `zip introuvable dans ${relative(ROOT, INBOX)}/.\n\n` +
    `Kenney ne propose pas de lien de téléchargement direct (bouton + fenêtre de don, et le site refuse les robots) :\n` +
    `les zips se téléchargent à la main, une fois pour toutes.\n\n` +
    `  1. Ouvrir chaque page ci-dessous, cliquer « Download » (la fenêtre de don peut être passée).\n` +
    `  2. Déposer les zips tels quels (sans les renommer ni les dézipper) dans ${relative(ROOT, INBOX)}/\n` +
    `  3. Relancer npm run audio:fetch : il les dézippe dans assets-src/audio/<pack>/ et vérifie la licence CC0.\n\n` +
    `Zips manquants :\n${missing.map((p) => `  - ${PAGE(p)}`).join('\n')}\n(premier manquant : ${pack})`
  );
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
    console.log(`= ${pack} : déjà présent (licence ${relative(ROOT, lic)}). --force pour réimporter.`);
    return;
  }
  const page = PAGE(pack);
  const local = localZip(pack);
  if (!local) throw new FetchError(manualHelp(pack));
  console.log(`> ${pack} : ${relative(ROOT, local)}`);
  const buf = readFileSync(local);
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) throw new FetchError(`${relative(ROOT, local)} n'est pas une archive zip.`);
  if (force && existsSync(dir)) rmSync(dir, { recursive: true });
  mkdirSync(dir, { recursive: true });
  const zipFile = join(dir, `${pack}.zip`);
  writeFileSync(zipFile, buf);
  const size = buf.length;
  const zipUrl = basename(local);
  unzip(zipFile, dir);
  const lic = checkLicense(dir);
  const audio = walk(dir).filter((f) => /\.(ogg|wav|mp3|flac)$/i.test(f)).length;
  writeFileSync(join(dir, 'SOURCE.txt'), `${page}\n${zipUrl}\nImporté le ${new Date().toISOString()}\n`);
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
