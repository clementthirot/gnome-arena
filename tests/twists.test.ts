// Retournements de situation (brief de Clément du 01/12/2026) : 0 à 3 par combat, tirés de la seed, annoncés.
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { Battle } from '../src/sim/battle';
import type { BattleEvent } from '../src/sim/types';
import { NO_TWIST_FACTOR, scoutScore, simulate } from '../src/tools/metrics';

const data = loadGameData();

function run(seed: number) {
  const b = new Battle(data, { seed, biome: 'noel' });
  const events: { t: number; e: Extract<BattleEvent, { type: 'twist' }>; lead: number }[] = [];
  while (!b.result) {
    b.step();
    for (const e of b.events) if (e.type === 'twist') events.push({ t: b.time, e, lead: b.strength(e.team === 'gnomes' ? 'goblins' : 'gnomes') - b.strength(e.team) });
  }
  return { b, events };
}

describe('retournements de situation', () => {
  it('entre 0 et 3 par combat, et chaque nombre arrive selon la seed', () => {
    const counts = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const { b, events } = run(seed);
      expect(b.twists.length).toBeLessThanOrEqual(3);
      expect(events.filter((x) => x.e.phase === 'go')).toHaveLength(b.twists.length);
      counts.add(b.twists.length);
    }
    expect([...counts].sort()).toEqual([0, 1, 2, 3]);
  });

  it('même seed, mêmes retournements', () => {
    expect(run(7).b.twists).toEqual(run(7).b.twists);
  });

  it('chacun profite au camp mené, et le renfort et la rage sont annoncés avant leur effet', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { events } = run(seed);
      for (const { e, t, lead } of events) {
        if (e.phase === 'warn') expect(lead).toBeGreaterThan(0);
        if (e.phase === 'go' && e.lever !== 'incident') {
          const warn = events.find((w) => w.e.phase === 'warn' && w.e.index === e.index);
          expect(warn).toBeDefined();
          expect(t - warn!.t).toBeGreaterThanOrEqual(data.battle.twists.warn - 0.05);
        }
        if (e.phase === 'go' && e.lever === 'incident') expect(e.event).toBeDefined();
      }
    }
  });

  it('un nombre de retournements à 0 coupe tout', () => {
    const off = { ...data, battle: { ...data.battle, twists: { ...data.battle.twists, count: [1, 0, 0, 0] as [number, number, number, number] } } };
    const b = new Battle(off, { seed: 3, biome: 'noel' });
    b.runToEnd();
    expect(b.twists).toHaveLength(0);
  });

  it('le scout préfère un combat avec retournement, sans fixer leur nombre', () => {
    const s = simulate(data, { seed: 5, biome: 'noel' });
    const withTwist = { ...s, twists: [{ t: 20, lever: 'rage' as const, team: 'gnomes' as const }] };
    expect(scoutScore({ ...withTwist, twists: [] })).toBeCloseTo(scoutScore(withTwist) * NO_TWIST_FACTOR);
  });
});
