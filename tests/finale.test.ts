import { describe, expect, it } from 'vitest';
import { parseGameData, rawGameData } from '../src/data';
import { Battle } from '../src/sim/battle';

const data = parseGameData(structuredClone(rawGameData));
const start = data.battle.ending.shrinkStart;

describe('événement final', () => {
  it('est tiré au sort de façon déterministe par seed, et les trois sortent', () => {
    const seen = new Set<string>();
    for (let s = 1; s <= 30; s++) {
      const a = new Battle(data, { seed: s }).finale.id;
      expect(new Battle(data, { seed: s }).finale.id).toBe(a);
      seen.add(a);
    }
    expect([...seen].sort()).toEqual(['blizzard', 'gifts', 'invasion']);
  });

  it("le tirage ne décale pas le combat avant l'événement", () => {
    // Même seed, événement forcé différent : identique tick pour tick jusqu'au début de l'événement.
    const a = new Battle(data, { seed: 7, finale: 'blizzard' });
    const b = new Battle(data, { seed: 7, finale: 'invasion' });
    while (a.time < start - 0.1) {
      a.step();
      b.step();
    }
    expect(b.units.map((u) => [u.x, u.y, u.hp])).toEqual(a.units.map((u) => [u.x, u.y, u.hp]));
  });

  it("s'annonce une fois, au début du resserrement", () => {
    const b = new Battle(data, { seed: 3, finale: 'gifts' });
    const at: number[] = [];
    while (!b.result) {
      b.step();
      for (const e of b.events) if (e.type === 'finale') at.push(b.time);
    }
    expect(at).toHaveLength(1);
    expect(at[0]).toBeGreaterThanOrEqual(start);
    expect(at[0]).toBeLessThan(start + 0.1);
  });

  it('décuple les coups des combattants une fois lancé', () => {
    const b = new Battle(data, { seed: 1 });
    expect(b.finaleDamageMult()).toBe(1);
    while (b.time < start + data.battle.ending.damageRamp + 0.1 && !b.result) b.step();
    expect(b.finaleDamageMult()).toBeCloseTo(data.battle.ending.damageMult);
  });

  it('pluie de cadeaux : des cadeaux tombent et explosent au sol après la mèche ; invasion : les supporters plongent sans zone', () => {
    // Sans rétrécissement, des cadeaux de plus en plus fréquents.
    const gifts = new Battle(data, { seed: 5, finale: 'gifts' });
    let drops = 0;
    let early = 0;
    let late = 0;
    while (!gifts.result) {
      gifts.step();
      expect(gifts.zoneScale).toBe(1);
      const n = gifts.events.filter((e) => e.type === 'telegraph' && e.event.startsWith('finale_gift')).length;
      drops += n;
      const t = gifts.time - start;
      if (t >= 0 && t < 2) early += n;
      else if (t >= 4 && t < 6) late += n;
    }
    expect(drops).toBeGreaterThan(5);
    expect(late).toBeGreaterThan(early);

    // Une mèche : le cadeau posé explose `delay` s plus tard, à l'endroit où il est tombé.
    const g = new Battle(data, { seed: 5, finale: 'gifts' });
    let fuse: { x: number; y: number; at: number; duration: number } | undefined;
    let blast: { x: number; y: number; at: number } | undefined;
    while (!g.result && !blast) {
      g.step();
      for (const e of g.events) {
        if (e.type === 'fuse' && !fuse) fuse = { x: e.x, y: e.y, at: g.time, duration: e.duration };
        if (e.type === 'effect' && e.visual === 'gift_blast' && fuse && !blast) blast = { x: e.x, y: e.y, at: g.time };
      }
    }
    expect(fuse).toBeDefined();
    expect(blast!.at - fuse!.at).toBeCloseTo(fuse!.duration, 1);
    expect([blast!.x, blast!.y]).toEqual([fuse!.x, fuse!.y]);

    const inv = new Battle(data, { seed: 5, finale: 'invasion' });
    const before = inv.units.length;
    while (inv.time < start + 3 && !inv.result) inv.step();
    expect(inv.zoneScale).toBe(1);
    expect(inv.units.slice(before).filter((u) => u.defId.endsWith('_fan')).length).toBeGreaterThan(5);
  });

  it('chaque événement finit le combat dans la fenêtre visée, sans favoriser un camp', () => {
    for (const finale of ['blizzard', 'gifts', 'invasion'] as const) {
      let gnomes = 0;
      let total = 0;
      const n = 30;
      for (let s = 1; s <= n; s++) {
        const b = new Battle(data, { seed: 500 + s, finale });
        const r = b.runToEnd();
        total += r.duration;
        if (r.winner === 'gnomes') gnomes++;
      }
      expect(total / n).toBeLessThan(45);
      expect(gnomes / n).toBeGreaterThan(0.2);
      expect(gnomes / n).toBeLessThan(0.8);
    }
  });
});

describe('fins à tour de rôle', () => {
  it('seeds 1, 2, 3 : blizzard, cadeaux, public, puis on recommence', async () => {
    const { loadGameData } = await import('../src/data');
    const { Battle } = await import('../src/sim');
    const data = loadGameData();
    const order = data.battle.ending.finales.map((f) => f.id);
    expect(order).toEqual(['blizzard', 'gifts', 'invasion']);
    for (let s = 1; s <= 9; s++) expect(new Battle(data, { seed: s }).finale.id).toBe(order[(s - 1) % 3]);
    expect(new Battle(data, { seed: '4' }).finale.id).toBe('blizzard');
  });
});
