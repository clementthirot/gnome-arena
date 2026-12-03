// Gestion du feuilleton, une journée = 5 manches : npm run episode -- <commande> [options]
//
//   status                                  état de l'arc, talents des héros, journées et séries, prévisibilité
//   scout  [--runs 60] [--from 2000]        compose les manches restantes de la journée (suspense de la série)
//   plan   [--seeds 2001,2004,2010,2003,2017] [--runs 60] [--from 2000]
//                                           fige les manches restantes de la journée (vérifie chaque combat) ;
//                                           sans --seeds, celles que le scout compose ; écrit les légendes dans
//                                           publication/<arc>/jour-DD/
//   vote   --comments tiktok=tt.txt,youtube=yt.txt [--set grunge=12,carl=3]
//                                           compte le vote de la journée (numéro 1 à 6 de la carte ou nom du héros, une voix par personne et
//                                           par plateforme), affiche voix par héros et par plateforme ; --yes pour
//                                           valider (sinon rien n'est écrit) ; --hero patate impose le héros récompensé
//                                           (choix du public tous camps confondus, hors règle du camp perdant)
//   unplan                                  défait la dernière journée figée (tant que son vote n'est pas validé)
//   unvote [--day 2]                        annule le dernier vote validé (tant que la journée suivante n'a pas commencé)
//   gm     --event malediction --hero carl  déclenche un événement maître du jeu sur la prochaine journée
//   new-arc --id arc2 --title "..." [--heroes carl,triple_t,...] [--theme noel]   (refusé tant qu'un arc est ouvert)
//   close                                   clôt l'arc en cours
//
// --arc arc1 choisit l'arc (par défaut : le seul arc ouvert).
//
// Règles (src/data/arc.ts, communes avec la régie) :
//   - chaque journée compte 5 manches ; le camp qui en gagne le plus gagne la série ; les talents ne changent qu'entre
//     deux journées ;
//   - le public cite un héros dans les commentaires des 5 vidéos ; le camp qui a perdu la série reçoit le talent, pour
//     son héros le plus cité (égalité : le plus de K.O. sur la journée) ;
//   - celui qui vient de débloquer un talent, ou qui n'en a plus, passe son tour : le suivant de son camp le reçoit ;
//   - match nul : une manche doit avoir un vainqueur, la seed est refusée.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadGameData } from '../src/data';
import {
  activeGmEvents,
  arcHeroes,
  cancelVote,
  undoableDay,
  unfreezeDay,
  countDayVotes,
  voteRoster,
  dayAttribution,
  dayEpisodes,
  dayOf,
  episodeSetup,
  firstOfDay,
  GM_EVENTS,
  heroTeam as teamOf,
  parseArc,
  pendingDay,
  recordDayVote,
  roundOf,
  ROUNDS_PER_DAY,
  scoreBefore,
  talentList,
  talentsAt,
  triggerGmEvent,
  type Arc,
} from '../src/data/arc';
import type { TeamId } from '../src/data/schema';
import { freezeDay } from '../src/regie/freeze';
import { caption, roundFile, roundTime, scheduleProblems } from '../src/regie/publish';
import { aggregate, composeDay, END_LABEL, endType, scoutScore, simulate, WINNER_LABEL, type BattleSummary, type ScoutedRow } from '../src/tools/metrics';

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
/** Noms des camps du thème de l'arc (LUTINS / VILAINS), sinon ceux de la base. */
function teamNames(arc: Arc): Record<TeamId, string> {
  const path = arc.theme && join(import.meta.dirname, `../src/render/themes/${arc.theme}.json`);
  const teams = path && existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as { teams?: Partial<Record<TeamId, { label?: string }>> }).teams : undefined;
  const cap = (x: string) => x.charAt(0) + x.slice(1).toLowerCase();
  return { gnomes: cap(teams?.gnomes?.label ?? 'GNOMES'), goblins: cap(teams?.goblins?.label ?? 'GOBELINS') };
}

function status() {
  const arc = loadArc();
  const n = nextNumber(arc);
  const teams = teamNames(arc);
  console.log(`${arc.title} (${arc.id}, ${arc.status === 'open' ? 'ouvert' : 'clos'}) — ${arc.days.length} journée(s), ${arc.episodes.length} manche(s)\n`);
  const talents = talentsAt(arc, n, data);
  for (const h of arcHeroes(arc, data)) {
    const list = talents[h.id] ?? [];
    const left = talentList(data, h.id).length - list.length;
    console.log(`  ${h.name.padEnd(22)} ${String(heroTeam(h.id)).padEnd(8)} ${list.length ? list.map(talentLabel).join(', ') : '—'}  (${left} talent(s) cachés restants)`);
  }
  for (const g of activeGmEvents(arc, n)) console.log(`  ⚡ ${g.event} sur ${heroName(g.target)} (journées ${g.day} à ${g.day + g.duration - 1})`);
  for (const day of arc.days) {
    const vote = day.closed ? (day.unlocked ? `${heroName(day.unlocked)} débloque un talent` : 'personne à récompenser') : day.winner ? 'vote à compter' : 'en cours';
    console.log(`\n  Jour ${day.number} · ${teams.gnomes} ${day.score.gnomes} – ${day.score.goblins} ${teams.goblins} · ${vote}`);
    for (const ep of dayEpisodes(arc, day.number)) {
      console.log(`    manche ${roundOf(ep.number)} · seed ${ep.seed} · ${WINNER_LABEL[ep.winner]} en ${ep.duration.toFixed(1)} s`);
      // Une manche publiée doit se rejouer à l'identique : sinon, une donnée a changé depuis.
      const replay = run(arc, ep.number, ep.seed);
      if (replay.winner !== ep.winner || Math.abs(replay.duration - ep.duration) >= 0.2) {
        console.log(`      ⚠ ne se rejoue plus pareil : ${WINNER_LABEL[replay.winner]} en ${replay.duration.toFixed(1)} s (une donnée a changé depuis)`);
      }
    }
  }
  const report = aggregate(Array.from({ length: 60 }, (_, i) => run(arc, n, String(90_000 + i))));
  const top = Math.max(report.winRate.gnomes, report.winRate.goblins);
  console.log(
    `\nRapport de force pour la journée ${dayOf(n)} (60 seeds) : gnomes ${(report.winRate.gnomes * 100).toFixed(0)} % · gobelins ${(report.winRate.goblins * 100).toFixed(0)} % · retournements ${(report.comebackRate * 100).toFixed(0)} %`,
  );
  if (top > 0.8) console.log(`⚠ Combats devenus prévisibles (${(top * 100).toFixed(0)} % pour un camp) : envisager de clore l'arc.`);
  const pending = pendingDay(arc);
  if (pending) console.log(`\nÀ faire : compter le vote du jour ${pending.number} (npm run episode -- vote --comments tiktok=fichier.txt,...).`);
  for (const p of scheduleProblems(arc.publishing.times, arc.publishing.voteClose)) console.log(`⚠ Horaires : ${p}`);
}

/** Simule les seeds de la prochaine manche (même état pour toute la journée) et compose les manches restantes. */
function composeRest(arc: Arc) {
  const n = nextNumber(arc);
  const pending = pendingDay(arc);
  if (roundOf(n) === 1 && pending) throw new Error(`valider d'abord le vote du jour ${pending.number} (npm run episode -- vote)`);
  const runs = Number(opt('runs') ?? 60);
  const from = Number(opt('from') ?? dayOf(n) * 1000);
  const previous = arc.episodes.at(-1)?.endType;
  const rows: ScoutedRow[] = Array.from({ length: runs }, (_, i) => {
    const s = run(arc, n, String(from + i));
    return { ...s, endType: endType(s), score: scoutScore(s, previous) };
  });
  const left = ROUNDS_PER_DAY - roundOf(n) + 1;
  const plan = composeDay(rows, left, scoreBefore(arc, n), previous);
  if (!plan) throw new Error(`pas assez de victoires de chaque camp parmi ${runs} seeds pour composer la journée : relancer avec --runs plus grand`);
  return { n, plan, runs, from };
}

function scout() {
  const arc = loadArc();
  const { n, plan, runs, from } = composeRest(arc);
  console.log(`Journée ${dayOf(n)} : ${runs} seeds simulées (${from} à ${from + runs - 1})${plan.suspense ? ' · 2–2 avant la dernière manche' : ''}\n`);
  plan.rows.forEach((r, i) => {
    const sc = plan.scores[i];
    console.log(`  manche ${roundOf(n + i)} · seed ${String(r.seed).padEnd(6)} ${WINNER_LABEL[r.winner].padEnd(9)} ${r.duration.toFixed(1)} s · ${END_LABEL[r.endType]} · ${r.twists.length} retournement(s) · temps mort ${r.maxQuiet.toFixed(0)} s · série ${sc.gnomes}–${sc.goblins}`);
  });
  console.log(`\nFiger : npm run episode -- plan --seeds ${plan.rows.map((r) => r.seed).join(',')}`);
  console.log(`Revoir : http://localhost:5173/?arc=${arc.id}&ep=${n}&seed=<seed>`);
}

/** Légendes de la journée d, prêtes à coller, dans publication/<arc>/jour-DD/. */
function writeCaptions(arc: Arc, d: number): string {
  const dir = join(import.meta.dirname, '../publication', arc.id, `jour-${String(d).padStart(2, '0')}`);
  mkdirSync(dir, { recursive: true });
  const teams = teamNames(arc);
  for (const ep of dayEpisodes(arc, d)) {
    const url = `http://localhost:5173/?arc=${arc.id}&ep=${ep.number}&record=1`;
    writeFileSync(join(dir, `${roundFile(arc.id, ep.number, ep.seed)}.txt`), `Publication : ${roundTime(arc, ep.number)}\nEnregistrer : ${url}\n\n${caption(arc, ep.number, teams)}\n`);
  }
  return dir;
}

function plan() {
  const arc = loadArc();
  const n = nextNumber(arc);
  const seeds = opt('seeds')?.split(',').filter(Boolean) ?? composeRest(arc).plan.rows.map((r) => String(r.seed));
  const { arc: next, summaries } = freezeDay(arc, seeds, data);
  saveArc(next);
  const d = dayOf(n);
  summaries.forEach((s, i) => console.log(`Manche ${roundOf(n + i)} figée : seed ${seeds[i]}, victoire des ${WINNER_LABEL[s.winner]} en ${s.duration.toFixed(1)} s.`));
  const day = next.days.find((x) => x.number === d)!;
  const teams = teamNames(next);
  console.log(`\nSérie du jour ${d} : ${teams.gnomes} ${day.score.gnomes} – ${day.score.goblins} ${teams.goblins}.`);
  const dir = writeCaptions(next, d);
  console.log(`Légendes et liens d'enregistrement : ${dir}`);
}

function vote() {
  const arc = loadArc();
  const day = pendingDay(arc);
  if (!day) throw new Error('aucun vote en attente (une journée doit avoir ses 5 manches)');
  const sources = (opt('comments') ?? '')
    .split(',')
    .filter(Boolean)
    .map((x) => {
      const [platform, file] = x.includes('=') ? x.split('=') : ['autre', x];
      return { platform, text: readFileSync(file, 'utf8') };
    });
  const count = countDayVotes(sources, voteRoster(data, arc.heroes));
  const votes = { ...count.totals };
  for (const pair of (opt('set') ?? '').split(',').filter(Boolean)) {
    const [hero, v] = pair.split('=');
    if (!arc.heroes.includes(hero)) throw new Error(`--set : ${hero} n'est pas un héros de l'arc (${arc.heroes.join(', ')})`);
    votes[hero] = Number(v);
  }
  console.log(`Vote du jour ${day.number} : ${count.comments} commentaire(s), ${count.recognized} citent un héros.\n`);
  const platforms = Object.keys(count.byPlatform);
  for (const id of arc.heroes) console.log(`  ${heroName(id).padEnd(22)} ${platforms.map((p) => `${p} ${count.byPlatform[p][id] ?? 0}`).join(' · ')}  → total ${votes[id] ?? 0}`);
  const chosen = opt('hero');
  const att = dayAttribution(arc, day.number, votes, data, chosen);
  console.log(`\nCamp perdant : ${att.team}. ${att.ranking.map((c) => `${heroName(c.hero)} ${c.votes} voix / ${c.kills} K.O.${c.excluded ? ' (exclu)' : ''}`).join(' · ')}`);
  console.log(att.winner ? `→ ${heroName(att.winner)} débloque son talent caché${att.chosen ? ' (imposé par --hero)' : ''}.` : '→ personne à récompenser (tous exclus).');
  if (!args.includes('--yes')) {
    console.log('\nRien n’est écrit : relancer avec --yes pour valider.');
    return;
  }
  saveArc(parseArc(recordDayVote(arc, day.number, votes, data, count.byPlatform, chosen).arc, data));
  console.log(`Vote validé. (Erreur ? npm run episode -- unvote, tant que la journée ${day.number + 1} n'a pas commencé.)`);
}

function unvote() {
  const arc = loadArc();
  const asked = opt('day');
  const day = asked ? arc.days.find((x) => x.number === Number(asked)) : arc.days.filter((x) => x.closed).at(-1);
  if (!day) throw new Error(asked ? `journée ${asked} introuvable` : 'aucun vote validé dans cet arc');
  const before = day.unlocked;
  saveArc(parseArc(cancelVote(arc, day.number), data));
  console.log(`Vote du jour ${day.number} annulé${before ? ` : ${heroName(before)} ne débloque plus de talent` : ''}.`);
}

function unplan() {
  const arc = loadArc();
  const d = undoableDay(arc);
  if (d === undefined) throw new Error(arc.episodes.length ? 'le vote de la dernière journée est validé : npm run episode -- unvote d’abord' : 'aucune journée figée');
  saveArc(parseArc(unfreezeDay(arc), data));
  console.log(`Journée ${d} défaite : ses manches sont retirées de l'arc (à recomposer puis refiger).`);
}

function gm() {
  const arc = loadArc();
  const event = opt('event');
  const hero = opt('hero');
  if (!event || !hero) throw new Error(`--event et --hero requis (événements : ${GM_EVENTS.map((g) => g.id).join(', ')})`);
  const next = triggerGmEvent(arc, event, hero, data);
  saveArc(parseArc(next, data));
  const g = next.gmEvents.at(-1)!;
  console.log(`${GM_EVENTS.find((d) => d.id === event)!.label} sur ${heroName(hero)} à partir de la journée ${g.day} (${g.duration} journée(s), manches ${firstOfDay(g.day)} et suivantes).`);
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
  saveArc(parseArc({ id, title: opt('title') ?? id, heroes, status: 'open', ...pack, episodes: [], days: [] }, data));
  console.log(`Arc ${id} créé avec ${heroes.map(heroName).join(', ')}${themeId ? ` (thème ${themeId})` : ''}.`);
}

function close() {
  const arc = loadArc();
  arc.status = 'closed';
  saveArc(arc);
  console.log(`Arc ${arc.id} clos après ${arc.days.length} journée(s) (${arc.episodes.length} manches).`);
}

const commands: Record<string, () => void> = { status, scout, plan, unplan, vote, unvote, gm, 'new-arc': newArc, close };
try {
  if (!commands[command]) throw new Error(`commande inconnue : ${command} (commandes : ${Object.keys(commands).join(', ')})`);
  commands[command]();
} catch (e) {
  console.error(`Erreur : ${(e as Error).message}`);
  process.exit(1);
}
