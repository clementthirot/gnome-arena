// Planning des incidents (game design du 01/12/2026) et sapins qui bloquent le terrain.
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { Battle } from '../src/sim/battle';
import { pushOutOfObstacles } from '../src/sim/movement';

const data = loadGameData();
const heroes = ['carl', 'triple_t', 'pain_epices', 'mimic', 'glacon', 'gobbo'].map((id) => data.heroes.find((h) => h.id === id)!);

describe('planning des incidents', () => {
  it('un incident toutes les 5 à 6 s, rien avant 5 s, un météore à chaque combat', () => {
    let total = 0;
    let meteors = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const b = new Battle(data, { seed, biome: 'noel', heroes });
      while (!b.result) {
        b.step();
        for (const e of b.events) {
          if (e.type !== 'incident') continue;
          expect(b.time).toBeGreaterThan(5);
          total++;
          if (e.event === 'meteor') meteors++;
        }
      }
    }
    expect(total / 12).toBeGreaterThanOrEqual(4.5);
    expect(meteors).toBeGreaterThanOrEqual(12);
  });

  it('les incidents de Noël restent dans le biome noel', () => {
    const noel = new Set(data.events.filter((e) => e.biomes?.includes('noel')).map((e) => e.id));
    expect(noel.size).toBeGreaterThanOrEqual(4);
    for (let seed = 1; seed <= 8; seed++) {
      const b = new Battle(data, { seed });
      while (!b.result) {
        b.step();
        for (const e of b.events) if (e.type === 'incident') expect(noel.has(e.event)).toBe(false);
      }
    }
  });
});

describe('sapin (obstacle)', () => {
  it('repousse une unité au sol sur son bord, puis tombe à la fin', () => {
    const b = new Battle(data, { seed: 1 });
    const u = b.units[0];
    b.obstacles.push({ id: 0, x: u.x + 1, y: u.y, radius: 10, until: b.time + 0.5, visual: 'fir_tree' });
    pushOutOfObstacles(b, u);
    expect(Math.hypot(u.x - (b.obstacles[0].x), u.y - b.obstacles[0].y)).toBeCloseTo(10 + u.radius, 5);
    const fell: string[] = [];
    while (b.time < 1) {
      b.step();
      for (const e of b.events) if (e.type === 'obstacle') fell.push(e.phase);
    }
    expect(fell).toEqual(['fall']);
    expect(b.obstacles).toHaveLength(0);
  });
});
