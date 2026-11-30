// Figer un épisode officiel (régie et CLI) : on resimule avec les réglages, talents et événements qui seront
// enregistrés, pour que le combat écrit dans l'arc soit exactement celui qui sera enregistré en vidéo.
import { defaultCandidates, episodeSetup, heroTeam, loserOf, parseArc, talentsAt, type Arc } from '../data/arc';
import type { GameData, TeamId } from '../data/schema';
import { endType, simulate, WINNER_LABEL, type BattleSummary } from '../tools/metrics';

/** Résultat montré à l'auteur (ligne du scout) : le combat resimulé doit lui correspondre. */
export interface ExpectedFight {
  winner: TeamId | 'draw';
  duration: number;
}

/**
 * Arc avec l'épisode n figé, et le combat resimulé. `candidates` : héros proposés au vote (par défaut, ceux du camp
 * perdant moins l'exclu) ; l'auteur peut les changer à la main. Lance une erreur lisible si quelque chose cloche.
 */
export function freezeEpisode(arc: Arc, n: number, seed: string, candidates: string[] | undefined, data: GameData, expected?: ExpectedFight): { arc: Arc; summary: BattleSummary } {
  if (arc.status !== 'open') throw new Error(`l'arc ${arc.id} est clos`);
  if (n !== arc.episodes.length + 1) throw new Error(`le prochain épisode est le ${arc.episodes.length + 1}, pas le ${n}`);
  if (arc.episodes.some((e) => e.candidates.length > 1 && !e.unlocked)) throw new Error('un vote précédent n’est pas encore compté');
  const setup = episodeSetup(arc, n, seed, data);
  const summary = simulate(setup.data, setup.setup);
  const duration = Math.round(summary.duration * 10) / 10;
  if (expected && (expected.winner !== summary.winner || Math.abs(Math.round(expected.duration * 10) / 10 - duration) > 0.05)) {
    throw new Error(
      `le combat ne correspond plus au scout (${WINNER_LABEL[expected.winner]} en ${expected.duration.toFixed(1)} s montré, ${WINNER_LABEL[summary.winner]} en ${duration.toFixed(1)} s avec les réglages enregistrés) : relancer le scout`,
    );
  }
  const loser = loserOf(summary.winner);
  if (!loser) throw new Error('match nul : pas de camp perdant donc pas de vote, choisir une autre seed');
  const list = candidates ?? defaultCandidates(arc, n, summary.winner, data);
  for (const c of list) if (heroTeam(data, c) !== loser) throw new Error(`${c} n'est pas dans le camp perdant (${WINNER_LABEL[loser]})`);
  if (new Set(list).size !== list.length) throw new Error('un héros est proposé deux fois');
  if (list.length > 3) throw new Error('trois héros au plus sur la carte de vote');
  const next = structuredClone(arc);
  next.episodes.push({
    number: n,
    seed,
    winner: summary.winner,
    duration,
    candidates: [...list],
    votes: null,
    // Un seul héros proposé : il débloque son talent d'office, sans vote.
    unlocked: list.length === 1 ? list[0] : null,
    talents: talentsAt(arc, n, data),
    heroKills: summary.heroKills,
    endType: endType(summary),
    settings: setup.settings,
  });
  return { arc: parseArc(next, data), summary };
}
