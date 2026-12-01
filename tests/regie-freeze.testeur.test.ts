// Une manche figée depuis une ligne du scout doit se rejouer à l'identique (bug testeur B3/B5).
// La ligne du scout a été calculée avec les réglages de l'arc au moment du scout ; si l'arc a été
// ré-enregistré entre-temps (« Enregistrer les réglages »), « Figer la journée » doit le voir et
// refuser, au lieu d'écrire un combat différent de celui qui a été montré.
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { episodeSetup, parseArc, type Arc } from '../src/data/arc';
import { freezeDay, freezeEpisode } from '../src/regie/freeze';
import { simulate } from '../src/tools/metrics';
import { dayArc, GOBLINS_WIN } from './fixtures/days';

const data = loadGameData();
const base = (): Arc => parseArc({ id: 't', title: 't', heroes: ['dj_grelot', 'carl', 'glacon', 'patate'], episodes: [] }, data);
/** Seeds sans match nul pour la manche n de l'arc. */
function seeds(arc: Arc, n: number, count: number): string[] {
  const out: string[] = [];
  for (let i = 0; out.length < count; i++) {
    const s = episodeSetup(arc, n, String(500 + i), data);
    if (simulate(s.data, s.setup).winner !== 'draw') out.push(String(500 + i));
  }
  return out;
}

describe('régie : figer une journée (bug testeur B5)', () => {
  it('le combat figé est celui que le scout a montré', () => {
    const arc = base();
    const [seed] = seeds(arc, 1, 1);
    const s = episodeSetup(arc, 1, seed, data);
    const row = simulate(s.data, s.setup);
    const frozen = freezeEpisode(arc, 1, seed, data, row).arc;
    const e = episodeSetup(frozen, 1, seed, data);
    const replay = simulate(e.data, e.setup);
    expect({ winner: replay.winner, duration: Math.round(replay.duration * 10) / 10 }).toEqual({ winner: row.winner, duration: Math.round(row.duration * 10) / 10 });
    expect(frozen.episodes[0]).toMatchObject({ winner: row.winner, duration: Math.round(row.duration * 10) / 10 });
    expect(frozen.days[0]).toMatchObject({ number: 1, score: { [row.winner]: 1 }, closed: false });
  });

  it('les cinq manches se figent d’un coup, avec le score de la série et une copie des talents actifs', () => {
    const arc = dayArc(data, [{ winners: GOBLINS_WIN, unlocked: 'dj_grelot' }]);
    const list = seeds(arc, 6, 5);
    const { arc: frozen } = freezeDay(arc, list, data);
    expect(frozen.episodes).toHaveLength(10);
    expect(frozen.days[1].winner).toBeDefined();
    expect(frozen.days[1].score.gnomes + frozen.days[1].score.goblins).toBe(5);
    for (const ep of frozen.episodes.slice(5)) expect(ep.talents).toEqual({ dj_grelot: [data.talents.dj_grelot.talents[0]] });
    expect(() => freezeDay(arc, list.slice(0, 3), data)).toThrow(/5 manche/);
  });

  it('pas de nouvelle journée avant la validation du vote de la veille', () => {
    const arc = dayArc(data, [{ winners: GOBLINS_WIN }]);
    expect(() => freezeEpisode(arc, 6, '1', data)).toThrow(/valider d'abord le vote/);
  });

  it('des réglages enregistrés après le scout font refuser le gel (plus de combat fantôme)', () => {
    let arc = base();
    const [seed] = seeds(arc, 1, 1);
    const s = episodeSetup(arc, 1, seed, data);
    const row = simulate(s.data, s.setup);
    arc = parseArc({ ...arc, settings: { armies: { gnomes: { gnome_melee: 10 } } } }, data);
    expect(() => freezeEpisode(arc, 1, seed, data, row)).toThrow(/relancer le scout/);
  });
});
