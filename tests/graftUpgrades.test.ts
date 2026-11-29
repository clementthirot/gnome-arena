// Upgrades de fin de partie (pack Noël) : chaque nouveau champ d'équipement agit, et le combat reste déterministe.
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { Battle, type BattleEvent } from '../src/sim';
import noel from '../src/render/themes/noel.json';

const data = loadGameData();
const NOEL = noel.heroes.map((id) => data.heroes.find((h) => h.id === id)!);
const GRAFTS = data.equipment.filter((e) => e.graft);

function setup(up: string, seed = 3) {
  return { seed, heroes: NOEL, upgrades: { carl: [up] } };
}
function collect(b: Battle): BattleEvent[] {
  const all: BattleEvent[] = [];
  while (!b.result) {
    b.step();
    all.push(...b.events);
  }
  return all;
}
const carl = (b: Battle) => b.units.find((u) => u.hero?.id === 'carl')!;

describe('upgrades de fin de partie', () => {
  it('huit upgrades greffées, toutes du pack Noël, aucune innée', () => {
    expect(GRAFTS.length).toBe(8);
    expect(GRAFTS.every((e) => e.pack === 'noel' && !e.innate)).toBe(true);
  });

  it('chaque upgrade donne un combat reproductible', () => {
    for (const e of GRAFTS) {
      const a = new Battle(data, setup(e.id)).runToEnd();
      expect(new Battle(data, setup(e.id)).runToEnd(), e.id).toEqual(a);
    }
  });

  it('bonnet de croissance : le héros grandit et encaisse plus', () => {
    const base = carl(new Battle(data, { seed: 3, heroes: NOEL }));
    const big = carl(new Battle(data, setup('growth_hat')));
    expect(big.radius).toBeGreaterThan(base.radius);
    expect(big.maxHp).toBeGreaterThan(base.maxHp);
  });

  it('bras lance-boules : une attaque à distance passe devant celle du rôle', () => {
    const u = carl(new Battle(data, setup('snowball_arm')));
    expect(u.attacks[0].maxRange).toBeGreaterThan(u.attacks[u.attacks.length - 1].maxRange);
  });

  it('moufles, cacao, houx, guirlande, couronne : les champs arrivent sur l’unité', () => {
    expect(carl(new Battle(data, setup('boxing_mittens'))).onHit.length).toBe(1);
    expect(carl(new Battle(data, setup('hot_cocoa'))).lifesteal).toBeGreaterThan(0);
    expect(carl(new Battle(data, setup('holly_armor'))).thorns).toBeGreaterThan(0);
    expect(carl(new Battle(data, setup('fairy_lights'))).passives.length).toBe(1);
    expect(carl(new Battle(data, setup('frost_crown'))).passives.length).toBe(1);
  });

  it('les moufles étourdissent au contact : plus d’étourdissements qu’au naturel', () => {
    const count = (opts: object) => collect(new Battle(data, opts as never)).filter((e) => e.type === 'stun').length;
    let withMittens = 0;
    let without = 0;
    for (let s = 1; s <= 4; s++) {
      withMittens += count(setup('boxing_mittens', s));
      without += count({ seed: s, heroes: NOEL });
    }
    expect(withMittens).toBeGreaterThan(without);
  });

  it('le cacao soigne le héros qui frappe', () => {
    let healed = false;
    for (let s = 1; s <= 4 && !healed; s++) {
      const b = new Battle(data, setup('hot_cocoa', s));
      const u = carl(b);
      while (!b.result && !healed) {
        const before = u.hp;
        const hit = (b.step(), b.events.some((e) => e.type === 'hit' && e.source === u.index));
        if (hit && u.hp > before && u.state !== 'dead') healed = true;
      }
    }
    expect(healed).toBe(true);
  });

  it('la luge est une spéciale de roulade limitée à 3 usages', () => {
    const eq = data.equipment.find((e) => e.id === 'luge')!;
    expect(eq.special!.maxUses).toBe(3);
    expect(eq.special!.effects[0].type).toBe('roll');
  });

  it('sans upgrade, aucune unité n’a de vol de vie, d’épines ni d’aura', () => {
    const b = new Battle(data, { seed: 1 });
    expect(b.units.every((u) => !u.lifesteal && !u.thorns && !u.passives.length)).toBe(true);
  });
});
