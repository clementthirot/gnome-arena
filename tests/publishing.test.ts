// Publication et talents à l'écran (brief du 30/11/2026) : préparation des talents, badges, satellites.
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { badgeText } from '../src/render/badge';
import { Battle, type BattleEvent } from '../src/sim';
import { bestMoment, endType, pickSatellites, scoutScore, simulate } from '../src/tools/metrics';

const data = loadGameData();
const heroes = ['bob', 'kevin', 'grok', 'snik'].map((id) => data.heroes.find((h) => h.id === id)!);
const talents = { bob: ['t_glissade', 't_onde'], grok: ['t_onde', 't_colere'], kevin: ['t_etoile'], snik: ['t_petards'] };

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

describe('publication', () => {
  it('badges : officiel avec le jour, satellites sans', () => {
    expect(badgeText('official', 7)).toBe('ÉPISODE OFFICIEL — JOUR 7 — VOTE');
    expect(badgeText('official')).toBe('ÉPISODE OFFICIEL — VOTE');
    expect(badgeText('training', 7)).toBe('ENTRAÎNEMENT');
    expect(badgeText('replay')).toBe('REPLAY');
  });

  it('satellites : jamais la seed officielle ni un nul, fins variées', () => {
    const rows = Array.from({ length: 12 }, (_, i) => {
      const s = simulate(data, { seed: String(i), heroes });
      return { ...s, seed: String(i), score: scoutScore(s) };
    });
    const official = [...rows].sort((a, b) => b.score - a.score)[0];
    const picked = pickSatellites(rows, 2, official.seed, endType(official));
    expect(picked).toHaveLength(2);
    expect(picked.map((r) => r.seed)).not.toContain(official.seed);
    expect(picked.every((r) => r.winner !== 'draw')).toBe(true);
    const ends = new Set([endType(official), ...picked.map(endType)]);
    if (new Set(rows.filter((r) => r.winner !== 'draw').map(endType)).size >= 3) expect(ends.size).toBe(3);
  });

  it('le meilleur moment du replay est le même à chaque lecture, et dans le combat', () => {
    const setup = { seed: '31', heroes, talents };
    const t = bestMoment(data, setup);
    expect(bestMoment(data, setup)).toBe(t);
    expect(t).toBeGreaterThanOrEqual(4);
    expect(t).toBeLessThan(simulate(data, setup).duration);
  });
});
