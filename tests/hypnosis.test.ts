// Hypnose (pouvoir de Triple T, jour 5, Clément 06/12/2026) : arène au ralenti, héros du camp transformés en Triple T.
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { Battle } from '../src/sim';
import { moveAirborne } from '../src/sim/movement';

const data = loadGameData();
const setup = (seed: number) => ({
  seed,
  biome: 'noel',
  talents: { triple_t: ['t_hypnose'], carl: ['t_geant'], patate: ['t_mini_patates'] },
  power: { hero: 'triple_t', talent: 't_hypnose' },
});

describe('hypnose de Triple T', () => {
  it('part au début du combat, transforme les héros lutins en vie et dure 9 s', () => {
    for (const seed of [1, 2, 3, 11]) {
      const b = new Battle(data, setup(seed));
      let start: { t: number; casters: number[] } | undefined;
      let end: number | undefined;
      while (!b.result && b.time < 30 && end === undefined) {
        b.step();
        for (const e of b.events) {
          if (e.type === 'hypnosis' && e.phase === 'start') start = { t: b.time, casters: e.casters };
          if (e.type === 'hypnosis' && e.phase === 'end') end = b.time;
        }
      }
      expect(start, `seed ${seed}`).toBeDefined();
      expect(start!.t).toBeLessThan(b.tuning.powerAt + 3);
      const heroes = start!.casters.map((i) => b.units[i].hero?.id);
      expect(heroes).toContain('triple_t');
      expect(heroes.every((h) => h === 'triple_t' || h === 'carl' || h === 'dj_grelot')).toBe(true);
      // 9 s, ou moins si Triple T tombe avant.
      expect(end! - start!.t).toBeLessThanOrEqual(9 + 2 * b.dt);
    }
  });

  it('les autres vivent trois fois plus lentement : une unité projetée vole trois fois plus longtemps', () => {
    const b = new Battle(data, setup(11));
    while (!b.hypno && b.time < 20) b.step();
    expect(b.hypno).not.toBeNull();
    const caster = b.units[b.hypno!.casters[0]];
    const other = b.units.find((u) => u.state !== 'dead' && !b.hypno!.casters.includes(u.index))!;
    expect(b.hypno!.slowdown).toBe(3);
    // Même vol, deux horloges : hors hypnose la chute dure t ticks, sous hypnose 3 t (même trajectoire).
    const fall = (u: typeof other) => {
      const saved = { z: u.z, vz: u.vz, x: u.x, y: u.y, kx: u.kx, ky: u.ky, stunTimer: u.stunTimer, hp: u.hp, state: u.state };
      u.z = 0.001;
      u.vz = 200;
      let ticks = 0;
      while (u.z > 0 && ticks < 2000) {
        moveAirborne(b, u);
        ticks++;
      }
      Object.assign(u, saved);
      return ticks;
    };
    const tc = fall(caster);
    const to = fall(other);
    expect(to / tc).toBeGreaterThan(2.7);
    expect(to / tc).toBeLessThan(3.3);
  });

  it('reste déterministe', () => {
    const run = () => {
      const b = new Battle(data, setup(5));
      return b.runToEnd();
    };
    expect(run()).toEqual(run());
  });
});
