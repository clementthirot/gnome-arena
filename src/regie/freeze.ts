// Figer les manches d'une journée (régie et CLI) : on resimule avec les réglages, talents et événements qui seront
// enregistrés, pour que le combat écrit dans l'arc soit exactement celui qui sera enregistré en vidéo.
import { addEpisode, dayOf, episodeSetup, parseArc, pendingDay, roundOf, ROUNDS_PER_DAY, talentsAt, type Arc } from '../data/arc';
import type { GameData, TeamId } from '../data/schema';
import { endType, simulate, WINNER_LABEL, type BattleSummary } from '../tools/metrics';

/** Résultat montré à l'auteur (ligne du scout) : le combat resimulé doit lui correspondre. */
export interface ExpectedFight {
  winner: TeamId | 'draw';
  duration: number;
}

/** Arc avec la manche n figée, et le combat resimulé. Lance une erreur lisible si quelque chose cloche. */
export function freezeEpisode(arc: Arc, n: number, seed: string, data: GameData, expected?: ExpectedFight): { arc: Arc; summary: BattleSummary } {
  if (arc.status !== 'open') throw new Error(`l'arc ${arc.id} est clos`);
  if (n !== arc.episodes.length + 1) throw new Error(`la prochaine manche est l'épisode ${arc.episodes.length + 1}, pas le ${n}`);
  const pending = pendingDay(arc);
  if (roundOf(n) === 1 && pending) throw new Error(`valider d'abord le vote de la journée ${pending.number}`);
  const setup = episodeSetup(arc, n, seed, data);
  const summary = simulate(setup.data, setup.setup);
  const duration = Math.round(summary.duration * 10) / 10;
  if (expected && (expected.winner !== summary.winner || Math.abs(Math.round(expected.duration * 10) / 10 - duration) > 0.05)) {
    throw new Error(
      `le combat ne correspond plus au scout (${WINNER_LABEL[expected.winner]} en ${expected.duration.toFixed(1)} s montré, ${WINNER_LABEL[summary.winner]} en ${duration.toFixed(1)} s avec les réglages enregistrés) : relancer le scout`,
    );
  }
  if (summary.winner === 'draw') throw new Error(`seed ${seed} : match nul, une manche doit avoir un vainqueur (choisir une autre seed)`);
  const next = addEpisode(arc, {
    number: n,
    seed,
    winner: summary.winner,
    duration,
    talents: talentsAt(arc, n, data),
    heroKills: summary.heroKills,
    endType: endType(summary),
    twists: summary.twists,
    settings: setup.settings,
  });
  return { arc: parseArc(next, data), summary };
}

/**
 * Fige d'un coup les manches restantes de la journée (seeds dans l'ordre des manches). Tout ou rien : si une manche
 * ne correspond plus au scout, rien n'est figé.
 */
export function freezeDay(arc: Arc, seeds: readonly string[], data: GameData, expected?: readonly (ExpectedFight | undefined)[]): { arc: Arc; summaries: BattleSummary[] } {
  const first = arc.episodes.length + 1;
  const left = ROUNDS_PER_DAY - roundOf(first) + 1;
  if (seeds.length !== left) throw new Error(`${left} manche(s) à figer pour finir la journée ${dayOf(first)}, ${seeds.length} seed(s) données`);
  let next = arc;
  const summaries: BattleSummary[] = [];
  seeds.forEach((seed, i) => {
    const r = freezeEpisode(next, first + i, seed, data, expected?.[i]);
    next = r.arc;
    summaries.push(r.summary);
  });
  return { arc: next, summaries };
}
