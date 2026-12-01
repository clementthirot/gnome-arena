// Publication et talents à l'écran : préparation des talents (brief du 30/11/2026), journée en 5 manches composée par
// le scout, rythme des temps forts, légendes et horaires (brief « journée en 5 manches » du 30/11/2026).
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { caption, roundFile, scheduleProblems } from '../src/regie/publish';
import { Battle, type BattleEvent } from '../src/sim';
import { composeDay, MAX_QUIET, MIN_FIGHT, VIDEO_OVERHEAD, scoutScore, simulate, type ScoutedRow } from '../src/tools/metrics';
import { dayArc, GNOMES_WIN } from './fixtures/days';

const data = loadGameData();
const heroes = ['dj_grelot', 'carl', 'glacon', 'patate'].map((id) => data.heroes.find((h) => h.id === id)!);
const talents = { dj_grelot: ['t_glissade', 't_onde'], glacon: ['t_onde', 't_colere'], carl: ['t_etoile'], patate: ['t_petards'] };

function talentEvents(seed: string) {
  const b = new Battle(data, { seed, heroes, talents });
  const out: { t: number; e: Extract<BattleEvent, { type: 'special' }>; cast?: number }[] = [];
  while (!b.result) {
    b.step();
    for (const e of b.events) {
      if (e.type === 'special' && e.talent) out.push({ t: b.time, e });
      if (e.type === 'cast') {
        const open = out.find((o) => o.e.unit === e.unit && o.cast === undefined);
        if (open) open.cast = b.time;
      }
    }
  }
  return { out, result: b.result };
}

describe('talents à l’écran', () => {
  it('un talent se prépare au moins 1 s (le temps du zoom), de façon déterministe', () => {
    expect(data.battle.rules.tuning.talentWindup).toBeGreaterThanOrEqual(1);
    const { out } = talentEvents('31');
    expect(out.length).toBeGreaterThan(0);
    for (const o of out) expect(o.e.windup).toBeGreaterThanOrEqual(1);
    const cast = out.filter((o) => o.cast !== undefined);
    expect(cast.length).toBeGreaterThan(0);
    for (const o of cast) expect(o.cast! - o.t).toBeGreaterThanOrEqual(0.99);
  });

  it('même seed et mêmes talents = même combat', () => {
    expect(talentEvents('31').result).toEqual(talentEvents('31').result);
  });
});

/** Ligne de scout factice : seul ce qui sert à composer la journée compte. */
const row = (seed: number, winner: 'gnomes' | 'goblins', score: number, end: ScoutedRow['endType'] = 'close', duration = 40): ScoutedRow =>
  ({ seed, winner, score, endType: end, duration, maxQuiet: 8 }) as unknown as ScoutedRow;

describe('journée composée par le scout', () => {
  it('ordre des vainqueurs pour le suspense : 2–2 avant la dernière manche, jamais 3–0 après trois', () => {
    const rows = [row(1, 'gnomes', 9), row(2, 'gnomes', 8), row(3, 'gnomes', 7), row(4, 'goblins', 3), row(5, 'goblins', 2), row(6, 'goblins', 1)];
    const plan = composeDay(rows, 5)!;
    expect(plan.rows).toHaveLength(5);
    expect(plan.suspense).toBe(true);
    expect(plan.scores[3]).toEqual({ gnomes: 2, goblins: 2 });
    expect(plan.scores[2].gnomes === 3 || plan.scores[2].goblins === 3).toBe(false);
    expect(new Set(plan.rows.map((r) => r.seed)).size).toBe(5);
  });

  it('pas deux fins semblables d’affilée quand on peut l’éviter, et journée commencée reprise à son score', () => {
    const rows = [row(1, 'gnomes', 9, 'comeback'), row(2, 'gnomes', 8.9, 'comeback'), row(3, 'gnomes', 5, 'lastStand'), row(4, 'goblins', 9, 'comeback'), row(5, 'goblins', 4, 'blowout')];
    const plan = composeDay(rows, 2, { gnomes: 1, goblins: 2 }, 'comeback')!;
    expect(plan.rows).toHaveLength(2);
    expect(plan.scores.at(-1)!.gnomes + plan.scores.at(-1)!.goblins).toBe(5);
    for (let i = 1; i < plan.rows.length; i++) expect(plan.rows[i].endType).not.toBe(plan.rows[i - 1].endType);
    expect(plan.rows[0].endType).not.toBe('comeback');
  });

  it('vidéo d’au moins une minute : un combat trop court n’est jamais retenu', () => {
    expect(MIN_FIGHT + VIDEO_OVERHEAD).toBeGreaterThanOrEqual(60);
    const rows = [row(1, 'gnomes', 99, 'close', MIN_FIGHT - 1), row(2, 'gnomes', 1), row(3, 'gnomes', 1), row(4, 'goblins', 1), row(5, 'goblins', 1), row(6, 'goblins', 1)];
    const plan = composeDay(rows, 5)!;
    expect(plan.rows.map((r) => r.seed)).not.toContain(1);
  });

  it('impossible sans assez de victoires de chaque camp', () => {
    expect(composeDay([row(1, 'gnomes', 1), row(2, 'gnomes', 1)], 5)).toBeUndefined();
  });

  it('rythme : un temps fort au moins toutes les 12 s, et le scout pénalise un combat qui s’endort', () => {
    for (const seed of ['1', '2', '3', '4', '5']) {
      const s = simulate(data, { seed, heroes });
      expect(s.maxQuiet, `seed ${seed}`).toBeLessThanOrEqual(MAX_QUIET + 1);
    }
    const s = simulate(data, { seed: '1', heroes });
    expect(scoutScore({ ...s, maxQuiet: MAX_QUIET + 3 })).toBeCloseTo(scoutScore({ ...s, maxQuiet: 5 }) / 2);
  });
});

describe('publication', () => {
  it('fichiers nommés par jour et manche, légende sans le vainqueur, match décisif annoncé', () => {
    const arc = dayArc(data, [{ winners: GNOMES_WIN.slice(0, 4) }]);
    expect(roundFile(arc.id, 5, '77')).toBe('test-j01-m5-seed77');
    expect(roundFile(arc.id, 12)).toBe('test-j03-m2');
    const text = caption(arc, 5, { gnomes: 'Lutins', goblins: 'Vilains' });
    expect(text).toMatch(/^MATCH DÉCISIF ! Jour 1, manche 5\/5 — Lutins 2 · Vilains 2/);
    expect(text).toMatch(/Écris son nom/);
    expect(text).toContain(arc.publishing.hashtags);
    expect(caption(arc, 2, { gnomes: 'Lutins', goblins: 'Vilains' })).toMatch(/^Jour 1, manche 2\/5 — Lutins 1 · Vilains 0/);
  });

  it('horaires : cinq manches espacées d’au moins 2 h, vote clos après la dernière', () => {
    expect(scheduleProblems(['09:00', '12:00', '15:00', '18:00', '21:00'], '23:00')).toEqual([]);
    expect(scheduleProblems(['09:00', '10:00', '15:00', '18:00', '21:00'], '23:00')).toHaveLength(1);
    expect(scheduleProblems(['09:00', '12:00', '11:00', '18:00', '21:00'], '20:00')).toHaveLength(2);
  });
});
