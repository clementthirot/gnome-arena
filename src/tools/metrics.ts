// Mesures d'un combat et d'une série de combats (mode accéléré, sans rendu).
import type { GameData, TeamId } from '../data/schema';
import { Battle, opposingTeam, type BattleSetup } from '../sim/battle';
import type { TwistRecord } from '../sim/types';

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
  /** Plus long moment sans temps fort (signature, talent, incident, retournement de jauge), en s. */
  maxQuiet: number;
  /** Retournements de situation joués (src/sim/twists.ts) : heure, levier, camp mené. */
  twists: TwistRecord[];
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
  /** Part des combats à 0, 1, 2 et 3 retournements de situation. */
  twistCounts: number[];
  /** Victoires du camp aidé par le dernier retournement, parmi les combats qui en ont. */
  twistWinRate: number;
}

/** Avance relative du futur perdant à partir de laquelle on parle de retournement (0.2 = 20 % plus fort). */
export const COMEBACK_LEAD = 0.2;
/**
 * Durée d'une vidéo hors combat (s) : scénette d'ouverture (≈ 5 s avec « LE PÈRE NOËL A DISPARU » puis « BAGARRE GÉNÉRALE ! »), fin du combat et rideau (≈ 4,6 s depuis le 01/12/2026), carte de vote et
 * rideau de boucle (≈ 12 s). Voir src/render/hook.ts, ArenaScene.finish et ResultScene (VOTE_MS, LOOP_MS).
 */
export const VIDEO_OVERHEAD = 22.7;
/** Une vidéo (scénette + manche + crédits de fin) dure au moins une minute, et quelques secondes de plus (Clément, 01/12/2026). */
export const MIN_VIDEO = 61;
/** Combat le plus court qui tient la minute. */
export const MIN_FIGHT = MIN_VIDEO - VIDEO_OVERHEAD;
export const TARGET_WINDOW: [number, number] = [MIN_FIGHT, 45];

/** Au-delà de ce temps sans temps fort (s), le scout pénalise la seed (audit de rétention). */
export const MAX_QUIET = 12;

export function simulate(data: GameData, setup: BattleSetup): BattleSummary {
  const battle = new Battle(data, setup);
  let lastStand = false;
  let lastHighlight = Math.max(0, data.battle.events.firstAt);
  let maxQuiet = 0;
  while (!battle.result) {
    battle.step();
    if (battle.lastHighlightAt > lastHighlight) {
      maxQuiet = Math.max(maxQuiet, battle.lastHighlightAt - lastHighlight);
      lastHighlight = battle.lastHighlightAt;
    }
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
    maxQuiet: Math.max(maxQuiet, result.duration - lastHighlight),
    twists: [...battle.twists],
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
    twistCounts: [0, 1, 2, 3].map((k) => count((s) => (s.twists?.length ?? 0) === k)),
    twistWinRate: (() => {
      const withTwist = summaries.filter((s) => s.twists?.length);
      return withTwist.length ? withTwist.filter((s) => s.twists[s.twists.length - 1].team === s.winner).length / withTwist.length : 0;
    })(),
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

/** Un combat sans retournement de situation reste possible, mais le scout ne le choisit pas en priorité. */
export const NO_TWIST_FACTOR = 0.6;

/**
 * Score du scout : spectacle, divisé par deux si la fin ressemble à celle de la manche précédente, réduit si le
 * combat reste plus de 12 s sans temps fort, et si aucun retournement de situation n'y a été joué. Le scout lit le
 * nombre de retournements tiré par la seed, il ne le fixe jamais.
 */
export function scoutScore(s: BattleSummary, previous?: string): number {
  return spectacleScore(s) * (previous && endType(s) === previous ? 0.5 : 1) * (s.maxQuiet > MAX_QUIET ? 0.5 : 1) * (s.twists?.length ? 1 : NO_TWIST_FACTOR);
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
    `Retournements joués : 0 → ${pct(r.twistCounts[0])} · 1 → ${pct(r.twistCounts[1])} · 2 → ${pct(r.twistCounts[2])} · 3 → ${pct(r.twistCounts[3])}`,
    `Camp aidé gagnant   : ${pct(r.twistWinRate)} (dernier retournement)`,
  ].join('\n');
}

// ------------------------------------------------------------------ composition d'une journée (scout)

export type ScoutedRow = BattleSummary & { score: number; endType: ReturnType<typeof endType> };

export interface DayPlan {
  /** Une ligne du scout par manche restante, dans l'ordre. */
  rows: ScoutedRow[];
  /** Score de la série après chaque manche (depuis le score de départ). */
  scores: { gnomes: number; goblins: number }[];
  /** La série arrive à 2–2 avant la dernière manche. */
  suspense: boolean;
}

/**
 * Le scout compose la journée : parmi les combats simulés (même état des héros pour les cinq manches, donc chaque
 * seed vaut pour n'importe quelle manche), il choisit l'ordre des vainqueurs qui garde le plus de suspense (idéalement
 * 2–2 avant la manche 5, jamais 3–0 après trois manches si on peut l'éviter), puis les plus beaux combats pour chaque
 * manche, sans deux fins semblables d'affilée. `start` : score déjà acquis (journée commencée) ; `previousEnd` : fin
 * de la dernière manche jouée.
 */
export function composeDay(rows: readonly ScoutedRow[], left: number, start = { gnomes: 0, goblins: 0 }, previousEnd?: string): DayPlan | undefined {
  // Vidéo d'au moins une minute : les combats trop courts sont écartés.
  const long = rows.filter((r) => r.duration >= MIN_FIGHT);
  const pools = {
    gnomes: long.filter((r) => r.winner === 'gnomes').sort((a, b) => b.score - a.score),
    goblins: long.filter((r) => r.winner === 'goblins').sort((a, b) => b.score - a.score),
  };
  const total = start.gnomes + start.goblins + left;
  let best: { value: number; plan: DayPlan } | undefined;
  for (let mask = 0; mask < 1 << left; mask++) {
    const seq = Array.from({ length: left }, (_, i) => ((mask >> i) & 1 ? 'goblins' : 'gnomes') as 'gnomes' | 'goblins');
    if (seq.filter((t) => t === 'gnomes').length > pools.gnomes.length || seq.filter((t) => t === 'goblins').length > pools.goblins.length) continue;
    // Suspense : pénalités pour une série jouée d'avance.
    const score = { ...start };
    const scores: { gnomes: number; goblins: number }[] = [];
    let penalty = 0;
    seq.forEach((t) => {
      score[t]++;
      scores.push({ ...score });
      const played = score.gnomes + score.goblins;
      const lead = Math.abs(score.gnomes - score.goblins);
      if (played === 3 && lead === 3) penalty += 6;
      if (played === total - 1 && lead !== 0) penalty += 3;
      if (lead > total - played) penalty += 2; // série pliée avant la fin
    });
    // Les plus beaux combats, sans deux fins semblables d'affilée.
    const used = new Set<string>();
    const picked: ScoutedRow[] = [];
    let prev = previousEnd;
    let value = -penalty * 10;
    for (const t of seq) {
      const pool = pools[t].filter((r) => !used.has(String(r.seed)));
      const row = pool.find((r) => r.endType !== prev) ?? pool[0];
      if (!row) break;
      if (row.endType === prev) value -= 1;
      used.add(String(row.seed));
      picked.push(row);
      value += row.score;
      prev = row.endType;
    }
    if (picked.length !== left) continue;
    const beforeLast = scores.length >= 2 ? scores[scores.length - 2] : start;
    const suspense = beforeLast.gnomes === beforeLast.goblins;
    if (!best || value > best.value) best = { value, plan: { rows: picked, scores, suspense } };
  }
  return best?.plan;
}
