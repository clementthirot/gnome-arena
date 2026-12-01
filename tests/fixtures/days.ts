// Arcs de test en journées de 5 manches : vainqueur de chaque manche, puis héros récompensé par le vote de la journée.
import { dayOf, parseArc, ROUNDS_PER_DAY, scoreOf, seriesWinner, unlockedBefore, type Arc } from '../../src/data/arc';
import type { GameData, TeamId } from '../../src/data/schema';

export interface DaySpec {
  /** Vainqueur de chaque manche (5 pour une journée finie, moins pour une journée en cours). */
  winners: TeamId[];
  /** Héros récompensé (vote validé) ; null : vote validé sans héros ; absent : vote pas encore validé. */
  unlocked?: string | null;
  votes?: Record<string, number>;
}

const G: TeamId = 'gnomes';
const B: TeamId = 'goblins';
/** Série 3–2 pour les gnomes (les gobelins perdent) et l'inverse. */
export const GNOMES_WIN: TeamId[] = [G, B, G, B, G];
export const GOBLINS_WIN: TeamId[] = [B, G, B, G, B];

export function dayArc(data: GameData, days: DaySpec[], heroes = ['dj_grelot', 'carl', 'glacon', 'patate'], extra: Record<string, unknown> = {}): Arc {
  const episodes: Record<string, unknown>[] = [];
  const dayRecords: Record<string, unknown>[] = [];
  days.forEach((spec, i) => {
    const d = i + 1;
    spec.winners.forEach((winner, r) => {
      const number = (d - 1) * ROUNDS_PER_DAY + r + 1;
      episodes.push({ number, seed: String(number * 10), winner, duration: 40, heroKills: {} });
    });
    const score = scoreOf(spec.winners.map((winner) => ({ winner })));
    const winner = seriesWinner(score);
    const closed = spec.unlocked !== undefined;
    dayRecords.push({ number: d, score, ...(winner ? { winner } : {}), votes: closed ? (spec.votes ?? {}) : null, unlocked: spec.unlocked ?? null, closed });
  });
  const raw = { id: 'test', title: 'Test', heroes, ...extra, episodes, days: dayRecords };
  const arc = parseArc(raw, data);
  // Copie des talents actifs dans chaque manche, comme le fait le gel.
  for (const ep of arc.episodes) ep.talents = unlockedBefore(arc, ep.number, data);
  return parseArc(arc, data);
}

export { dayOf };
