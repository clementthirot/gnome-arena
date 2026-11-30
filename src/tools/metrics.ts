// Mesures d'un combat et d'une série de combats (mode accéléré, sans rendu).
import type { GameData, TeamId } from '../data/schema';
import { Battle, opposingTeam, type BattleSetup } from '../sim/battle';

export interface BattleSummary {
  seed: string | number;
  winner: TeamId | 'draw';
  reason: 'elimination' | 'timeout';
  duration: number;
  survivors: number;
  /** Plus grande avance relative du camp finalement perdant : (perdant - gagnant) / max des deux. */
  loserMaxLead: number;
  comeback: boolean;
  heroKills: Record<string, number>;
  /** Dernier héros debout, seul contre tous à un moment ? */
  lastStand: boolean;
}

export interface BenchReport {
  runs: number;
  avgDuration: number;
  minDuration: number;
  maxDuration: number;
  inTargetWindow: number;
  winRate: Record<TeamId | 'draw', number>;
  comebackRate: number;
  timeoutRate: number;
  lastStandRate: number;
  avgSurvivors: number;
}

/** Avance relative du futur perdant à partir de laquelle on parle de retournement (0.2 = 20 % plus fort). */
export const COMEBACK_LEAD = 0.2;
export const TARGET_WINDOW: [number, number] = [35, 45];

export function simulate(data: GameData, setup: BattleSetup): BattleSummary {
  const battle = new Battle(data, setup);
  let lastStand = false;
  while (!battle.result) {
    battle.step();
    if (!lastStand && battle.tick % 15 === 0) {
      for (const team of ['gnomes', 'goblins'] as const) {
        const mine = battle.alive(team);
        const theirs = battle.alive(opposingTeam(team));
        if (mine.length === 1 && mine[0].hero && theirs.length >= 3) lastStand = true;
      }
    }
  }
  const result = battle.result;
  let loserMaxLead = 0;
  if (result.winner !== 'draw') {
    const loser = opposingTeam(result.winner);
    for (const s of battle.history) {
      const top = Math.max(s[loser], s[result.winner]);
      if (s.t < 5 || top < 0.05) continue; // ignorer le bruit du début et les dernières miettes
      loserMaxLead = Math.max(loserMaxLead, (s[loser] - s[result.winner]) / top);
    }
  }
  const heroKills: Record<string, number> = {};
  for (const u of battle.units) if (u.hero) heroKills[u.hero.id] = u.kills;
  return {
    seed: setup.seed,
    winner: result.winner,
    reason: result.reason,
    duration: result.duration,
    survivors: result.survivors.gnomes + result.survivors.goblins,
    loserMaxLead,
    comeback: loserMaxLead >= COMEBACK_LEAD,
    heroKills,
    lastStand,
  };
}

export function aggregate(summaries: readonly BattleSummary[]): BenchReport {
  const n = summaries.length || 1;
  const durations = summaries.map((s) => s.duration);
  const count = (f: (s: BattleSummary) => boolean) => summaries.filter(f).length / n;
  return {
    runs: summaries.length,
    avgDuration: durations.reduce((a, b) => a + b, 0) / n,
    minDuration: Math.min(...durations),
    maxDuration: Math.max(...durations),
    // Une fin aux points tombe à la limite + un tick : on tolère ce tick.
    inTargetWindow: count((s) => s.duration >= TARGET_WINDOW[0] && s.duration <= TARGET_WINDOW[1] + 0.05),
    winRate: {
      gnomes: count((s) => s.winner === 'gnomes'),
      goblins: count((s) => s.winner === 'goblins'),
      draw: count((s) => s.winner === 'draw'),
    },
    comebackRate: count((s) => s.comeback),
    timeoutRate: count((s) => s.reason === 'timeout'),
    lastStandRate: count((s) => s.lastStand),
    avgSurvivors: summaries.reduce((a, s) => a + s.survivors, 0) / n,
  };
}

/** Type de fin : retournement, héros seul contre tous, fin aux points, écrasement, ou combat serré. */
export function endType(s: BattleSummary): 'lastStand' | 'comeback' | 'timeout' | 'blowout' | 'close' {
  if (s.reason === 'timeout') return 'timeout';
  if (s.comeback) return 'comeback';
  if (s.lastStand) return 'lastStand';
  if (s.survivors >= 10) return 'blowout';
  return 'close';
}

export const END_LABEL = { lastStand: 'héros seul contre tous', comeback: 'retournement', timeout: 'aux points', blowout: 'écrasement', close: 'serré' } as const;

/** Score du scout : spectacle, divisé par deux si la fin ressemble à celle de l'épisode précédent. */
export function scoutScore(s: BattleSummary, previous?: string): number {
  return spectacleScore(s) * (previous && endType(s) === previous ? 0.5 : 1);
}

/** Note de spectacle : sert à repérer les seeds à rejouer (retournement, héros seul contre tous). */
export function spectacleScore(s: BattleSummary): number {
  const inWindow = s.duration >= TARGET_WINDOW[0] && s.duration <= TARGET_WINDOW[1] + 0.05 ? 1 : 0;
  return s.loserMaxLead * 4 + (s.lastStand ? 1.5 : 0) + inWindow + (s.survivors <= 3 ? 0.5 : 0);
}

export const WINNER_LABEL: Record<TeamId | 'draw', string> = { gnomes: 'gnomes', goblins: 'gobelins', draw: 'égalité' };

export function formatReport(r: BenchReport): string {
  const pct = (x: number) => `${(x * 100).toFixed(0)} %`;
  return [
    `Combats simulés     : ${r.runs}`,
    `Durée moyenne       : ${r.avgDuration.toFixed(1)} s (min ${r.minDuration.toFixed(1)}, max ${r.maxDuration.toFixed(1)})`,
    `Dans ${TARGET_WINDOW[0]}–${TARGET_WINDOW[1]} s        : ${pct(r.inTargetWindow)}`,
    `Victoires           : gnomes ${pct(r.winRate.gnomes)} · gobelins ${pct(r.winRate.goblins)} · nuls ${pct(r.winRate.draw)}`,
    `Retournements       : ${pct(r.comebackRate)} (le perdant a été ${COMEBACK_LEAD * 100} % plus fort à un moment)`,
    `Héros seul contre 3+: ${pct(r.lastStandRate)}`,
    `Fins aux points     : ${pct(r.timeoutRate)}`,
    `Survivants moyens   : ${r.avgSurvivors.toFixed(1)}`,
  ].join('\n');
}

/**
 * Meilleur moment d'un combat (s de combat), pour le replay au ralenti : la seconde la plus chargée, où un K.O. de
 * héros vaut 6 morts de troupe et un talent caché ou une signature 4. Avant la fin du combat, jamais dans les 4
 * premières secondes. Même seed, même état : même moment.
 */
export function bestMoment(data: GameData, setup: BattleSetup): number {
  const battle = new Battle(data, setup);
  const score = new Map<number, number>();
  const add = (t: number, v: number) => score.set(Math.floor(t), (score.get(Math.floor(t)) ?? 0) + v);
  while (!battle.result) {
    battle.step();
    for (const e of battle.events) {
      if (e.type === 'death') add(battle.time, battle.units[e.unit].hero ? 6 : 1);
      else if (e.type === 'special' && (e.talent || battle.units[e.unit].abilities.find((a) => a.id === e.ability)?.signature)) add(battle.time + (e.windup ?? 0), 4);
    }
  }
  let best = Math.min(10, battle.time);
  let top = -1;
  for (let t = 4; t < battle.time - 1; t++) {
    // Fenêtre de 3 s centrée sur t : un moment, pas une seconde isolée.
    const v = (score.get(t - 1) ?? 0) + (score.get(t) ?? 0) * 1.5 + (score.get(t + 1) ?? 0);
    if (v > top) {
      top = v;
      best = t + 0.5;
    }
  }
  return best;
}

/**
 * Seeds des satellites d'entraînement : les meilleures après celle de l'épisode officiel, en évitant les fins trop
 * semblables (une fin déjà prise, celle de l'officiel comprise, n'est reprise que s'il ne reste rien d'autre).
 */
export function pickSatellites<T extends BattleSummary & { score: number }>(rows: readonly T[], count: number, officialSeed?: string, officialEnd?: string): T[] {
  const pool = [...rows].filter((r) => String(r.seed) !== officialSeed && r.winner !== 'draw').sort((a, b) => b.score - a.score);
  const used = new Set<string>(officialEnd ? [officialEnd] : []);
  const out: T[] = [];
  while (out.length < count && pool.length) {
    const i = pool.findIndex((r) => !used.has(endType(r)));
    const [row] = pool.splice(i >= 0 ? i : 0, 1);
    used.add(endType(row));
    out.push(row);
  }
  return out;
}
