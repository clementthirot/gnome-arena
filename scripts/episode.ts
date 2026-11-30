// Gestion du feuilleton : npm run episode -- <commande> [options]
//
//   status                                  état de l'arc, talents des héros, prévisibilité
//   scout  [--runs 100] [--from 1000]       meilleures seeds pour le prochain épisode officiel
//   plan   --seed 47 [--candidates kevin,bob]
//                                           fige le prochain épisode (vérifie le combat) ; sans --candidates,
//                                           les héros du camp perdant, sans celui qui vient de débloquer un talent
//   vote   --votes 120,340,95 | --comments officiel.txt,satellite1.txt
//                                           compte le vote (numéros 1 à 3 ou noms des héros, une voix par auteur)
//   unvote [--ep 3]                         annule le dernier vote compté (tant que l'épisode suivant n'est pas figé)
//   gm     --event malediction --hero carl  déclenche un événement maître du jeu sur le prochain épisode
//   new-arc --id arc2 --title "..." [--heroes bob,kevin,...] [--theme noel]   (refusé tant qu'un arc est ouvert)
//   close                                   clôt l'arc en cours
//
// --arc arc1 choisit l'arc (par défaut : le seul arc ouvert).
//
// Règles (src/data/arc.ts, communes avec la régie) :
//   - le public vote pour un héros du camp perdant, qui débloque son prochain talent (src/data/talents.json) ;
//   - celui qui vient de débloquer un talent n'est pas proposé au vote suivant ;
//   - match nul : pas de camp perdant, donc pas de vote : l'épisode ne peut pas être figé ;
//   - égalité de voix : le plus petit numéro l'emporte ; un vote sans aucune voix est refusé.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadGameData } from '../src/data';
import {
  activeGmEvents,
  arcHeroes,
  cancelVote,
  countVotes,
  episodeSetup,
  GM_EVENTS,
  heroTeam as teamOf,
  parseArc,
  recordVote,
  talentList,
  talentsAt,
  triggerGmEvent,
  voteCandidates,
  type Arc,
  type Episode,
} from '../src/data/arc';
import { freezeEpisode } from '../src/regie/freeze';
import { aggregate, END_LABEL, endType, scoutScore, simulate, WINNER_LABEL, type BattleSummary } from '../src/tools/metrics';

const ARCS_DIR = join(import.meta.dirname, '../src/data/arcs');
const [command = 'status', ...args] = process.argv.slice(2);
/** Valeur d'une option ; une valeur qui commence par « -- » est l'option suivante, pas une valeur. */
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  const value = i >= 0 ? args[i + 1] : undefined;
  return value === undefined || value.startsWith('--') ? undefined : value;
};

const data = loadGameData();

const arcPath = (id: string) => join(ARCS_DIR, `${id}.json`);

/** Tous les arcs, triés par identifiant (ordre stable, indépendant du système de fichiers). */
function loadArcs(): Arc[] {
  return readdirSync(ARCS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => parseArc(JSON.parse(readFileSync(join(ARCS_DIR, f), 'utf8')), data));
}

function loadArc(): Arc {
  const wanted = opt('arc');
  const arcs = loadArcs();
  if (wanted) {
    const arc = arcs.find((a) => a.id === wanted);
    if (!arc) throw new Error(`arc introuvable : ${wanted}`);
    return arc;
  }
  const open = arcs.filter((a) => a.status === 'open');
  if (open.length > 1) throw new Error(`plusieurs arcs ouverts (${open.map((a) => a.id).join(', ')}) : préciser --arc, ou clore les anciens`);
  if (!open.length) throw new Error('aucun arc ouvert (npm run episode -- new-arc --id ...)');
  return open[0];
}

function saveArc(arc: Arc) {
  writeFileSync(arcPath(arc.id), JSON.stringify(arc, null, 2) + '\n');
}

/** Simule l'épisode n avec les réglages de l'arc. */
const run = (arc: Arc, n: number, seed: string): BattleSummary => {
  const e = episodeSetup(arc, n, seed, data);
  return simulate(e.data, e.setup);
};

const talentLabel = (id: string) => data.equipment.find((e) => e.id === id)?.label ?? id;
const heroName = (id: string) => data.heroes.find((h) => h.id === id)?.name ?? id;
const heroTeam = (id: string) => teamOf(data, id);
const nextNumber = (arc: Arc) => arc.episodes.length + 1;
const pendingVote = (arc: Arc): Episode | undefined => arc.episodes.find((e) => e.candidates.length > 1 && !e.unlocked);
const numbered = (heroes: string[]) => heroes.map((h, i) => `${i + 1} ${heroName(h)}`).join(', ');

function status() {
  const arc = loadArc();
  const n = nextNumber(arc);
  console.log(`${arc.title} (${arc.id}, ${arc.status === 'open' ? 'ouvert' : 'clos'}) — ${arc.episodes.length} épisode(s)\n`);
  const talents = talentsAt(arc, n, data);
  for (const h of arcHeroes(arc, data)) {
    const list = talents[h.id] ?? [];
    const left = talentList(data, h.id).length - list.length;
    console.log(`  ${h.name.padEnd(22)} ${String(heroTeam(h.id)).padEnd(8)} ${list.length ? list.map(talentLabel).join(', ') : '—'}  (${left} talent(s) cachés restants)`);
  }
  for (const g of activeGmEvents(arc, n)) console.log(`  ⚡ ${g.event} sur ${heroName(g.target)} (épisodes ${g.episode} à ${g.episode + g.duration - 1})`);
  for (const ep of arc.episodes) {
    const vote = ep.unlocked
      ? `${heroName(ep.unlocked)} débloque un talent${ep.votes ? '' : ' (d’office)'}`
      : ep.candidates.length
        ? `vote en attente (${numbered(ep.candidates)})`
        : 'pas de vote (aucun héros à proposer)';
    console.log(`\n  Ép. ${ep.number} · seed ${ep.seed} · ${WINNER_LABEL[ep.winner]} en ${ep.duration.toFixed(1)} s · ${vote}`);
    // Un épisode publié doit se rejouer à l'identique : sinon, une donnée a changé depuis.
    const replay = run(arc, ep.number, ep.seed);
    if (replay.winner !== ep.winner || Math.abs(replay.duration - ep.duration) >= 0.2) {
      console.log(`    ⚠ ne se rejoue plus pareil : ${WINNER_LABEL[replay.winner]} en ${replay.duration.toFixed(1)} s (une donnée a changé depuis la planification)`);
    }
  }
  const report = aggregate(Array.from({ length: 60 }, (_, i) => run(arc, n, String(90_000 + i))));
  const top = Math.max(report.winRate.gnomes, report.winRate.goblins);
  console.log(
    `\nRapport de force pour l'épisode ${n} (60 seeds) : gnomes ${(report.winRate.gnomes * 100).toFixed(0)} % · gobelins ${(report.winRate.goblins * 100).toFixed(0)} % · retournements ${(report.comebackRate * 100).toFixed(0)} %`,
  );
  if (top > 0.8) console.log(`⚠ Combats devenus prévisibles (${(top * 100).toFixed(0)} % pour un camp) : envisager de clore l'arc.`);
  const pending = pendingVote(arc);
  if (pending) console.log(`\nÀ faire : compter le vote de l'épisode ${pending.number} (npm run episode -- vote --votes ${pending.candidates.map(() => 'n').join(',')}).`);
}

function scout() {
  const arc = loadArc();
  const n = nextNumber(arc);
  const runs = Number(opt('runs') ?? 100);
  const from = Number(opt('from') ?? n * 1000);
  const list: BattleSummary[] = Array.from({ length: runs }, (_, i) => run(arc, n, String(from + i)));
  const previous = arc.episodes.at(-1)?.endType;
  console.log(`Épisode ${n} : ${runs} seeds simulées (${from} à ${from + runs - 1})${previous ? ` · fin précédente : ${END_LABEL[previous]} (pénalisée)` : ''}\n`);
  for (const s of [...list].sort((a, b) => scoutScore(b, previous) - scoutScore(a, previous)).slice(0, Number(opt('top') ?? 8))) {
    console.log(`  seed ${String(s.seed).padEnd(6)} ${WINNER_LABEL[s.winner].padEnd(9)} ${s.duration.toFixed(1)} s · ${END_LABEL[endType(s)]} · perdant +${(s.loserMaxLead * 100).toFixed(0)} %`);
  }
  console.log(`\nRevoir : http://localhost:5173/?arc=${arc.id}&ep=${n}&seed=<seed>  (ajouter &record=1 pour enregistrer)`);
}

function plan() {
  const arc = loadArc();
  const seed = opt('seed');
  if (!seed) throw new Error('--seed requis (voir npm run episode -- scout)');
  const n = nextNumber(arc);
  const asked = opt('candidates')?.split(',').filter(Boolean);
  for (const c of asked ?? []) if (!arc.heroes.includes(c)) throw new Error(`${c} n'est pas un héros de l'arc (${arc.heroes.join(', ')})`);
  const { arc: next, summary } = freezeEpisode(arc, n, seed, asked, data);
  saveArc(next);
  const ep = next.episodes.at(-1)!;
  console.log(`Épisode ${n} figé : seed ${seed}, victoire des ${WINNER_LABEL[summary.winner]} en ${summary.duration.toFixed(1)} s.`);
  const all = voteCandidates(arc, n, summary.winner, data);
  for (const c of all.filter((c) => c.excluded && !ep.candidates.includes(c.hero))) {
    console.log(`  ${heroName(c.hero)} n'est pas proposé : ${c.excluded === 'justUnlocked' ? 'il vient de débloquer un talent' : 'il n’a plus de talent caché'}.`);
  }
  if (ep.unlocked) console.log(`${heroName(ep.unlocked)} débloque d'office son prochain talent (un seul héros à proposer).`);
  else if (ep.candidates.length) console.log(`Débloque le talent caché de… votez : ${numbered(ep.candidates)}`);
  else console.log('Aucun héros à proposer : pas de vote pour cet épisode.');
  console.log(`\nEnregistrer : http://localhost:5173/?arc=${arc.id}&ep=${n}&record=1`);
}

function vote() {
  const arc = loadArc();
  const ep = pendingVote(arc);
  if (!ep) throw new Error('aucun vote en attente');
  const files = opt('comments')?.split(',').filter(Boolean);
  const names = ep.candidates.map((h) => [heroName(h), h]);
  const votes = files ? countVotes(files.map((f) => readFileSync(f, 'utf8')).join('\n'), ep.candidates.length, names) : opt('votes')?.split(',').map(Number);
  if (!votes || votes.length !== ep.candidates.length || votes.some((v) => !Number.isInteger(v) || v < 0)) {
    throw new Error(`--votes attend ${ep.candidates.length} nombres (ex. ${ep.candidates.map((_, i) => [120, 340, 95][i]).join(',')}) ou --comments <fichiers>`);
  }
  if (!votes.some((v) => v > 0)) throw new Error(files ? `aucun numéro ni nom de héros reconnu dans ${files.join(', ')} : vote refusé` : 'aucune voix (tous les comptes à 0) : vote refusé');
  const { arc: next, winner } = recordVote(arc, ep.number, votes);
  saveArc(parseArc(next, data));
  const best = Math.max(...votes);
  console.log(`Vote de l'épisode ${ep.number} : ${ep.candidates.map((h, i) => `${heroName(h)} ${votes[i]}`).join(' · ')}`);
  if (votes.filter((v) => v === best).length > 1) console.log('Égalité de voix : le plus petit numéro l’emporte.');
  const talent = talentList(data, winner)[(talentsAt(next, ep.number + 1, data)[winner]?.length ?? 1) - 1];
  console.log(`${heroName(winner)} débloque à l'épisode ${ep.number + 1} : ${talent ? talentLabel(talent) : '?'}.`);
  console.log(`(Erreur de saisie ? npm run episode -- unvote, tant que l'épisode ${ep.number + 1} n'est pas figé.)`);
}

function unvote() {
  const arc = loadArc();
  const asked = opt('ep');
  const ep = asked ? arc.episodes.find((e) => e.number === Number(asked)) : arc.episodes.filter((e) => e.unlocked).at(-1);
  if (!ep) throw new Error(asked ? `épisode ${asked} introuvable` : 'aucun vote compté dans cet arc');
  if (ep.unlocked && !ep.votes) throw new Error(`le talent de l'épisode ${ep.number} a été débloqué d'office (pas de vote à annuler)`);
  const before = ep.unlocked;
  saveArc(parseArc(cancelVote(arc, ep.number), data));
  console.log(`Vote de l'épisode ${ep.number} annulé : ${heroName(before ?? '')} ne débloque plus de talent.`);
  console.log(`Recompter : npm run episode -- vote --votes ${ep.candidates.map(() => 'n').join(',')}`);
}

function gm() {
  const arc = loadArc();
  const event = opt('event');
  const hero = opt('hero');
  if (!event || !hero) throw new Error(`--event et --hero requis (événements : ${GM_EVENTS.map((g) => g.id).join(', ')})`);
  const next = triggerGmEvent(arc, event, hero, data);
  saveArc(parseArc(next, data));
  const g = next.gmEvents.at(-1)!;
  console.log(`${GM_EVENTS.find((d) => d.id === event)!.label} sur ${heroName(hero)} à partir de l'épisode ${g.episode} (${g.duration} épisode(s)).`);
}

function newArc() {
  const id = opt('id');
  if (!id) throw new Error('--id requis');
  if (existsSync(arcPath(id))) throw new Error(`l'arc ${id} existe déjà`);
  const open = loadArcs().filter((a) => a.status === 'open');
  if (open.length) throw new Error(`l'arc ${open.map((a) => a.id).join(', ')} est encore ouvert : le clore d'abord (npm run episode -- close)`);
  // --theme noel : pack de thème (roster et biome du fichier src/render/themes/noel.json).
  const themeId = opt('theme');
  const themePath = themeId && join(import.meta.dirname, `../src/render/themes/${themeId}.json`);
  if (themePath && !existsSync(themePath)) throw new Error(`thème inconnu : ${themeId} (src/render/themes/${themeId}.json)`);
  const theme = themePath ? (JSON.parse(readFileSync(themePath, 'utf8')) as { heroes?: string[]; biome?: string }) : {};
  const heroes = opt('heroes')?.split(',') ?? theme.heroes ?? data.heroes.filter((h) => h.active).map((h) => h.id);
  const pack = themeId ? { theme: themeId, ...(theme.biome ? { settings: { biome: theme.biome } } : {}) } : {};
  saveArc(parseArc({ id, title: opt('title') ?? id, heroes, status: 'open', ...pack, episodes: [] }, data));
  console.log(`Arc ${id} créé avec ${heroes.map(heroName).join(', ')}${themeId ? ` (thème ${themeId})` : ''}.`);
}

function close() {
  const arc = loadArc();
  arc.status = 'closed';
  saveArc(arc);
  console.log(`Arc ${arc.id} clos après ${arc.episodes.length} épisode(s).`);
}

const commands: Record<string, () => void> = { status, scout, plan, vote, unvote, gm, 'new-arc': newArc, close };
try {
  if (!commands[command]) throw new Error(`commande inconnue : ${command} (commandes : ${Object.keys(commands).join(', ')})`);
  commands[command]();
} catch (e) {
  console.error(`Erreur : ${(e as Error).message}`);
  process.exit(1);
}
