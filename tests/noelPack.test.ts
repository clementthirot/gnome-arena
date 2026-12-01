import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { parseArc, votablePool } from '../src/data/arc';
import { Battle, type BattleEvent } from '../src/sim';
import noel from '../src/render/themes/noel.json';

const data = loadGameData();
const roster = (ids: string[]) => ids.map((id) => data.heroes.find((h) => h.id === id)!);
const NOEL = roster(noel.heroes);

function run(b: Battle): { t: number; e: BattleEvent }[] {
  const out: { t: number; e: BattleEvent }[] = [];
  while (!b.result) {
    b.step();
    for (const e of b.events) out.push({ t: b.time, e });
  }
  return out;
}

describe('pack Noël : héros et capacités', () => {
  it('les six héros du pack sont les seuls héros du jeu, et tous actifs par défaut', () => {
    expect(NOEL.every(Boolean)).toBe(true);
    expect(NOEL.every((h) => h.active)).toBe(true);
    expect(data.heroes.map((h) => h.id).sort()).toEqual([...noel.heroes].sort());
    expect(new Set(NOEL.map((h) => data.units.find((u) => u.id === h.base)!.team))).toEqual(new Set(['gnomes', 'goblins']));
  });

  it('la boule disco et le nuage de déprime ont exactement les mêmes réglages', () => {
    const a = data.equipment.find((e) => e.id === 'disco_ball')!;
    const b = data.equipment.find((e) => e.id === 'gloom_cloud')!;
    const strip = (e: typeof a) => JSON.parse(JSON.stringify(e, (k, v) => (['id', 'label', 'short', 'anim', 'visual', 'description'].includes(k) ? undefined : v)));
    expect(strip(a)).toEqual(strip(b));
  });

  it('danse et bouderie figent 3 à 5 ennemis, jamais les héros, et une unité prise ne peut pas être reprise', () => {
    const kinds = new Set<string>();
    for (let s = 1; s <= 8; s++) {
      const b = new Battle(data, { seed: s, heroes: NOEL });
      while (!b.result) {
        const held = new Set(b.units.filter((u) => u.transformUntil > b.time).map((u) => u.index));
        b.step();
        const batch = b.events.filter((e) => e.type === 'disable');
        if (batch.length) {
          expect(batch.length).toBeGreaterThanOrEqual(3);
          expect(batch.length).toBeLessThanOrEqual(5);
        }
        for (const e of batch) {
          if (e.type !== 'disable') continue;
          kinds.add(e.anim);
          expect(b.units[e.unit].hero).toBeFalsy();
          expect(held.has(e.unit)).toBe(false);
          // DJ Grelot fait danser les vilains, le Grunch fait bouder les lutins.
          expect(b.units[e.unit].team).toBe(e.anim === 'dance' ? 'goblins' : 'gnomes');
        }
      }
    }
    expect(kinds).toEqual(new Set(['dance', 'sulk']));
  });

  it('la pluie de patates de la Patate Raclette tombe du ciel et touche plusieurs ennemis', () => {
    let rains = 0;
    for (let s = 1; s <= 6; s++) {
      const b = new Battle(data, { seed: s, heroes: NOEL });
      for (const { e } of run(b)) if (e.type === 'cast' && e.ability === 'potato_rain') rains++;
    }
    expect(rains).toBeGreaterThan(0);
  });

  it('chaque signature respecte son plafond par combat', () => {
    for (let s = 1; s <= 6; s++) {
      const b = new Battle(data, { seed: s, heroes: NOEL });
      run(b);
      for (const u of b.units) {
        u.abilities.forEach((a, i) => {
          if (a.special?.maxUses !== undefined) expect(u.specialUses[i]).toBeLessThanOrEqual(a.special.maxUses);
        });
      }
    }
  });

  it('Chad passe en mode Giga une seule fois par combat, sous son seuil de PV', () => {
    let giga = 0;
    for (let s = 1; s <= 8; s++) {
      const b = new Battle(data, { seed: s, heroes: NOEL });
      const karl = b.units.find((u) => u.hero?.id === 'carl')!;
      let count = 0;
      while (!b.result) {
        const before = karl.hp;
        b.step();
        for (const e of b.events) {
          if (e.type !== 'buff' || e.unit !== karl.index) continue;
          count++;
          expect(before).toBeLessThanOrEqual(karl.maxHp * 0.25 + 1e-9);
        }
      }
      expect(count).toBeLessThanOrEqual(1);
      giga += count;
    }
    expect(giga).toBeGreaterThan(0);
  });

  it('Mr Fridge roule, renverse et finit étourdi ; il ne charge plus', () => {
    let rolls = 0;
    for (let s = 1; s <= 6; s++) {
      const b = new Battle(data, { seed: s, heroes: NOEL });
      const glacon = b.units.find((u) => u.hero?.id === 'glacon')!;
      expect(glacon.role.charge).toBeUndefined();
      while (!b.result) {
        b.step();
        for (const e of b.events) {
          if (e.type === 'roll' && e.phase === 'end' && e.unit === glacon.index && glacon.state !== 'dead' && glacon.z <= 0) {
            rolls++;
            expect(glacon.stunTimer).toBeGreaterThan(0);
          }
        }
      }
    }
    expect(rolls).toBeGreaterThan(0);
  });

  it('la batte de Triple T, armée puis frappée, envoie valser la troupe autour de lui, jamais les héros', () => {
    let swings = 0;
    let flying = 0;
    for (let s = 1; s <= 6; s++) {
      const b = new Battle(data, { seed: s, heroes: NOEL });
      while (!b.result) {
        b.step();
        let batter = -1;
        let prev: BattleEvent | undefined;
        for (const e of b.events) {
          if (!['effect', 'hit', 'death', 'launch', 'cast'].includes(e.type)) batter = -1;
          if (e.type === 'cast' && e.ability === 'home_run') {
            batter = e.unit;
            swings++;
          }
          if (e.type === 'launch' && batter >= 0 && b.units[e.unit].team !== b.units[batter].team && b.units[e.unit].state !== 'dead') {
            // Un héros n'est jamais pris par la projection de la batte ; seul le recul d'un coup très fort peut le soulever.
            if (b.units[e.unit].hero) expect(prev?.type === 'hit' && prev.unit === e.unit).toBe(true);
            else flying++;
          }
          prev = e;
        }
      }
    }
    expect(swings).toBeGreaterThan(0);
    expect(flying).toBeGreaterThan(0);
  });

  it('une seule signature à la fois : au moins 6 s entre deux, le mode Giga mis à part', () => {
    const sig = new Set(data.equipment.filter((e) => e.innate && !e.special?.trigger).map((e) => e.id));
    for (let s = 1; s <= 6; s++) {
      const b = new Battle(data, { seed: s, heroes: NOEL });
      const times: number[] = [];
      for (const { t, e } of run(b)) if (e.type === 'special' && sig.has(e.ability)) times.push(t);
      expect(times.length).toBeGreaterThan(1);
      for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(6 - 1e-9);
    }
  });

  it('le combat Noël reste déterministe', () => {
    const sig = () => {
      const b = new Battle(data, { seed: 42, heroes: NOEL });
      run(b);
      return JSON.stringify(b.result);
    };
    expect(sig()).toBe(sig());
  });
});

describe('pack Noël : upgrades votables', () => {
  it('sans pool, un arc ne propose que les upgrades de base', () => {
    const ids = votablePool({}, data).map((e) => e.id);
    expect(ids).not.toContain('giant_snowball');
    expect(ids).not.toContain('sleigh_bells');
    expect(ids).not.toContain('giga_mode');
  });

  it('le pool du thème Noël contient les deux nouveautés et aucune capacité innée', () => {
    const ids = votablePool({ upgrades: noel.upgrades }, data).map((e) => e.id);
    expect(ids).toEqual(expect.arrayContaining(['giant_snowball', 'sleigh_bells']));
    expect(ids.every((id) => !data.equipment.find((e) => e.id === id)!.innate)).toBe(true);
  });

  it('un arc refuse une capacité innée à la place d’un talent', () => {
    const [a, b] = noel.heroes;
    const ep = { number: 1, seed: '1', winner: 'gnomes', duration: 40, talents: { [a]: ['giga_mode'] } };
    expect(() => parseArc({ id: 'x', title: 'X', heroes: [a, b], episodes: [ep] }, data)).toThrow(/talent inconnu/);
  });
});
