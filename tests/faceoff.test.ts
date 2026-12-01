import { describe, expect, it } from 'vitest';
import { planFaceoff } from '../src/render/faceoff';
import { ManifestSchema } from '../src/render/manifest';
import { seedRender } from '../src/render/random';
import type { Unit } from '../src/sim/types';

const cfg = ManifestSchema.shape.staging.shape.faceoff.parse({});
const hero = (index: number, team: 'gnomes' | 'goblins', id: string, name = id): Unit => ({ index, team, x: index * 10, hero: { id, name } }) as unknown as Unit;
const heroes = [hero(0, 'gnomes', 'dj_grelot', 'Grelot'), hero(1, 'gnomes', 'carl', 'Carl'), hero(2, 'goblins', 'glacon', 'Fridge'), hero(3, 'goblins', 'patate', 'Patate')];
const exchanges = [
  [{ team: 'goblins' as const, hero: 'carl', text: 'jamais (Carl est un lutin)' }],
  [
    { team: 'gnomes' as const, hero: 'carl', text: 'ADMIREZ !' },
    { team: 'goblins' as const, text: 'BOF, {foe} !' },
    { team: 'gnomes' as const, text: 'HÉ !' },
  ],
];

describe('face-à-face', () => {
  it('tire un échange jouable, résout le héros par son nom affiché et remplit {foe}', () => {
    seedRender(42);
    const lines = planFaceoff(heroes, { ...cfg, exchanges }, 3);
    expect(lines.map((l) => l.text)).toEqual(['ADMIREZ !', 'BOF, CARL !', 'HÉ !']);
    expect(lines[0].unit.index).toBe(1);
    expect(lines[1].unit.team).toBe('goblins');
    expect(lines[1].at).toBe(lines[0].ms + cfg.gapMs);
  });

  it('même seed, même échange ; plafond de répliques', () => {
    seedRender(7);
    const a = planFaceoff(heroes, { ...cfg, exchanges }, 2);
    seedRender(7);
    const b = planFaceoff(heroes, { ...cfg, exchanges }, 2);
    expect(a).toHaveLength(2);
    expect(a.map((l) => [l.unit.index, l.text])).toEqual(b.map((l) => [l.unit.index, l.text]));
  });

  it("rien sans échange jouable", () => {
    expect(planFaceoff(heroes, { ...cfg, exchanges: [exchanges[0]] }, 3)).toEqual([]);
  });
});
