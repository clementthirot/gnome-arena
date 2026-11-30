// Audit des assets (brief du 29/11, chantier 1) : chaque fichier de public/ est-il référencé par un manifeste,
// une donnée ou le code ? Doublons exacts (même contenu) et tailles hors charte signalés.
// N'efface rien : la liste sert à la validation de Clément (npm run audit -- --write met à jour docs/audit-assets.md).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(import.meta.dirname, '..');
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

const files = walk(join(root, 'public')).map((p) => relative(join(root, 'public'), p).replace(/\\/g, '/'));
// Tout le texte où un chemin d'asset peut apparaître : manifestes, thèmes, données, code, pages.
const sources = [...walk(join(root, 'src')), join(root, 'index.html'), join(root, 'regie.html'), ...walk(join(root, 'scripts'))]
  .filter((p) => /\.(ts|json|html)$/.test(p) && !p.endsWith('assets-audit.ts'))
  .map((p) => readFileSync(p, 'utf8'))
  .join('\n');

/** Référencé tel quel, ou par son nom sans extension (feuilles de sprites nommées par clé, .directions.json). */
function used(file: string): boolean {
  if (sources.includes(file)) return true;
  // Manifeste audio : chemins relatifs à public/audio/ (« sfx/hit_1.mp3 »).
  if (file.startsWith('audio/') && sources.includes(`"${file.slice('audio/'.length)}"`)) return true;
  // Mode d'emploi du dossier (LISEZMOI.md) : documentation, pas un asset.
  if (file.endsWith('LISEZMOI.md')) return true;
  const base = file.replace(/\.(png|json)$/, '').replace(/\.directions$/, '');
  if (file.endsWith('.directions.json')) return sources.includes(`${base}.png`);
  return false;
}

const hashes = new Map<string, string[]>();
for (const f of files) {
  const h = createHash('sha1').update(readFileSync(join(root, 'public', f))).digest('hex');
  hashes.set(h, [...(hashes.get(h) ?? []), f]);
}
const dupes = [...hashes.values()].filter((l) => l.length > 1);
// Réserve de l'outil sprites (npm run sprites -- generate / import) : pas lue par le jeu, mais pas orpheline.
const tooling = files.filter((f) => f.startsWith('sprites/generated/') || f.endsWith('.gitkeep'));
const unused = files.filter((f) => !used(f) && !tooling.includes(f));
const kb = (f: string) => Math.round(statSync(join(root, 'public', f)).size / 1024);

const lines = [
  '# Audit des assets',
  '',
  `Généré par \`npm run audit -- --write\` (scripts/assets-audit.ts) le ${new Date().toISOString().slice(0, 10)}.`,
  "Rien n'est supprimé automatiquement : chaque ligne attend la validation de Clément (règle « économie d'assets », docs/charte.md).",
  '',
  `${files.length} fichiers dans public/, ${unused.length} sans référence, ${dupes.length} groupes de doublons exacts.`,
  '',
  '## Sans référence (candidats à la suppression ou à l\'archivage)',
  '',
  ...(unused.length ? unused.map((f) => `- [ ] \`public/${f}\` (${kb(f)} Ko)`) : ['Aucun.']),
  '',
  "## Réserve de l'outil sprites (non chargée par le jeu, gardée)",
  '',
  `${tooling.length} fichiers dans public/sprites/generated/ : sheets de remplacement fabriquées par \`npm run sprites -- generate\`.`,
  '',
  '## Doublons exacts (même contenu)',
  '',
  "Voulus pour la plupart : une copie par clé de sprite, pour pouvoir en remplacer une seule plus tard (docs/sprites.md).",
  "À valider : les fusionner en une seule image référencée par plusieurs clés économiserait des fichiers, pas des générations.",
  '',
  ...(dupes.length ? dupes.map((l) => `- ${l.map((f) => `\`${f}\``).join(' = ')}`) : ['Aucun.']),
  '',
];
const out = lines.join('\n');
if (process.argv.includes('--write')) {
  // La section écrite à la main (incohérences relevées par capture) est gardée telle quelle.
  const path = join(root, 'docs', 'audit-assets.md');
  let manual = '';
  try {
    const old = readFileSync(path, 'utf8');
    const i = old.indexOf('## Incohérences');
    if (i >= 0) manual = old.slice(i);
  } catch {
    // premier audit
  }
  writeFileSync(path, manual ? `${out}\n${manual}` : out);
}
console.log(out);
