import { describe, expect, it } from 'vitest';
import { castActors, hookTimeline, pickScenette, planLines, scenettesFor } from '../src/render/hook';
import { ManifestSchema } from '../src/render/manifest';
import type { FieldRect, Unit } from '../src/sim/types';

const cfg = ManifestSchema.shape.staging.shape.hook.parse({});
const field: FieldRect = { x: 0, y: 0, width: 200, height: 300 };
let n = 0;
const unit = (team: 'gnomes' | 'goblins', defId: string, x: number, y: number, hero?: string): Unit =>
  ({ index: n++, team, defId, x, y, state: 'choose', hero: hero ? { id: hero, name: hero } : undefined }) as unknown as Unit;
const units = [
  unit('gnomes', 'gnome_melee', 100, 250),
  unit('gnomes', 'gnome_melee', 90, 200),
  unit('gnomes', 'gnome_archer', 40, 280),
  unit('gnomes', 'gnome_melee', 120, 260, 'carl'),
  unit('goblins', 'goblin_melee', 100, 50),
  unit('goblins', 'goblin_archer', 60, 30),
];

describe('scénettes d\'ouverture', () => {
  for (const theme of ['noel', 'base']) {
    it(`${theme} : données valides, ids uniques, chaque scénette jouable et courte`, () => {
      const list = scenettesFor(theme);
      expect(list.length).toBeGreaterThan(0);
      expect(new Set(list.map((s) => s.id)).size).toBe(list.length);
      for (const s of list) {
        const actors = castActors(s, units, field);
        expect(actors, s.id).toBeDefined();
        expect(actors![0].index).not.toBe(actors![1].index);
        // Les répliques tiennent en ~3 s ; combat lancé en moins de 7 s.
        const tl = hookTimeline(planLines(s, cfg), cfg);
        expect(tl.talk, s.id).toBeLessThanOrEqual(3800);
        expect(tl.fight, s.id).toBeLessThan(7000);
      }
    });
  }

  it('choix de la régie, sinon rotation par épisode', () => {
    const list = scenettesFor('noel');
    expect(pickScenette(list, 'piles', 3)?.id).toBe('piles');
    expect(pickScenette(list, undefined, 1)?.id).toBe(list[0].id);
    expect(pickScenette(list, undefined, list.length + 2)?.id).toBe(list[1].id);
    expect(pickScenette(list, 'inconnue', 2)?.id).toBe(list[1].id);
  });

  it('prend la troupe demandée la plus proche du centre, jamais un héros sans le nommer', () => {
    const s = scenettesFor('noel').find((x) => x.id === 'traineau')!;
    const [a, b] = castActors(s, units, field)!;
    expect(a.hero).toBeUndefined();
    expect(b.hero).toBeUndefined();
    expect(a.index).toBe(1);
  });
});

describe('fin de scénette avec titre (Noël)', () => {
  it('titre au dézoom, puis bagarre générale, puis combat ; ouverture en moins de 9 s', () => {
    const noel = ManifestSchema.shape.staging.shape.hook.parse({ enabled: true, cry: 'LE PÈRE NOËL A DISPARU' });
    for (const s of scenettesFor('noel')) {
      const tl = hookTimeline(planLines(s, noel), noel, noel.cry);
      expect(tl.brawl).toBeGreaterThan(tl.dezoom);
      expect(tl.fight).toBeGreaterThan(tl.brawl);
      expect(tl.fight, s.id).toBeLessThan(9000);
      // Deux lutins qui parlent du Père Noël, un charbon tombe du ciel.
      expect(s.cast.every((c) => c.team === 'gnomes'), s.id).toBe(true);
      expect(s.gag.from).toBe('top');
    }
    const plain = hookTimeline(planLines(scenettesFor('noel')[0], cfg), cfg);
    expect(plain.brawl).toBe(plain.dezoom);
  });
});
