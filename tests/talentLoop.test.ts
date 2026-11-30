// Boucle des talents cachés (brief du 30/11/2026), partagée par la CLI et la régie (src/data/arc.ts).
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import {
  cancelVote,
  canCancelVote,
  defaultCandidates,
  nextTalent,
  normalizeUpgrades,
  parseArc,
  previousVote,
  recordVote,
  talentList,
  voteCandidates,
  type Arc,
} from '../src/data/arc';

const data = loadGameData();
// Six héros, trois par camp : la carte de vote propose jusqu'à trois héros du camp perdant.
const heroes = ['bob', 'kevin', 'gertrude', 'grok', 'snik', 'morva'];
const empty = (): Arc => parseArc({ id: 'loop', title: 'Boucle', heroes, episodes: [] }, data);

/** Arc où un héros a gagné les votes donnés (un épisode par vote, son camp perd à chaque fois). */
function arcWith(hero: string, wins: number, extra: Record<string, unknown>[] = []): Arc {
  const winner = ['bob', 'kevin', 'gertrude'].includes(hero) ? 'goblins' : 'gnomes';
  const episodes = Array.from({ length: wins }, (_, i) => ({ number: i + 1, seed: String(i), winner, duration: 40, candidates: [hero], votes: null, unlocked: hero }));
  return parseArc({ id: 'loop', title: 'Boucle', heroes, episodes: [...episodes, ...extra] }, data);
}

describe('talents cachés : vote', () => {
  it('chaque héros a une liste ordonnée de 4 talents et 1 ou 2 en réserve, tous marqués talent', () => {
    for (const [hero, t] of Object.entries(data.talents)) {
      expect(t.talents, hero).toHaveLength(4);
      expect(t.reserve.length, hero).toBeGreaterThanOrEqual(1);
      expect(t.reserve.length, hero).toBeLessThanOrEqual(2);
      for (const id of talentList(data, hero)) expect(data.equipment.find((e) => e.id === id)?.talent, id).toBe(true);
    }
  });

  it('la carte propose les trois héros du camp perdant, numérotés dans l’ordre de l’arc', () => {
    expect(defaultCandidates(empty(), 1, 'goblins', data)).toEqual(['bob', 'kevin', 'gertrude']);
    expect(defaultCandidates(empty(), 1, 'gnomes', data)).toEqual(['grok', 'snik', 'morva']);
    expect(voteCandidates(empty(), 1, 'gnomes', data)[0]).toEqual({ hero: 'grok', talent: talentList(data, 'grok')[0] });
  });

  it('celui qui vient de débloquer un talent n’est pas proposé au vote suivant : il reste les deux autres', () => {
    const arc = arcWith('bob', 1);
    expect(voteCandidates(arc, 2, 'goblins', data).find((c) => c.hero === 'bob')?.excluded).toBe('justUnlocked');
    expect(defaultCandidates(arc, 2, 'goblins', data)).toEqual(['kevin', 'gertrude']);
    // Un épisode plus tard, il revient.
    const later = arcWith('bob', 1, [{ number: 2, seed: 'x', winner: 'gnomes', duration: 40, candidates: ['grok', 'snik', 'morva'], votes: [1, 0, 0], unlocked: 'grok' }]);
    expect(defaultCandidates(later, 3, 'goblins', data)).toEqual(['bob', 'kevin', 'gertrude']);
    expect(nextTalent(later, 3, 'bob', data)).toBe(talentList(data, 'bob')[1]);
  });

  it('un héros qui a tout débloqué, réserve comprise, n’est plus proposé', () => {
    const n = talentList(data, 'grok').length;
    const almost = arcWith('grok', n - 1, [{ number: n, seed: 'x', winner: 'goblins', duration: 40, candidates: ['bob'], unlocked: 'bob' }]);
    expect(nextTalent(almost, n + 1, 'grok', data)).toBe(talentList(data, 'grok')[n - 1]);
    const done = arcWith('grok', n, [{ number: n + 1, seed: 'x', winner: 'goblins', duration: 40, candidates: ['bob'], unlocked: 'bob' }]);
    expect(voteCandidates(done, n + 2, 'gnomes', data).find((c) => c.hero === 'grok')?.excluded).toBe('noTalentLeft');
  });

  it('match nul : pas de camp perdant, pas de vote, épisode refusé', () => {
    expect(voteCandidates(empty(), 1, 'draw', data)).toEqual([]);
    expect(() => parseArc({ id: 'loop', title: 'B', heroes, episodes: [{ number: 1, seed: '1', winner: 'draw', duration: 40, candidates: [] }] }, data)).toThrow(/match nul/);
  });

  it('compter puis annuler un vote, tant que l’épisode suivant n’est pas figé', () => {
    const arc = parseArc({ id: 'loop', title: 'B', heroes, episodes: [{ number: 1, seed: '1', winner: 'gnomes', duration: 40, candidates: ['grok', 'snik', 'morva'] }] }, data);
    const { arc: voted, winner } = recordVote(arc, 1, [2, 7, 7]);
    expect(winner).toBe('snik');
    expect(voted.episodes[0]).toMatchObject({ votes: [2, 7, 7], unlocked: 'snik' });
    expect(canCancelVote(voted, 1)).toBe(true);
    expect(cancelVote(voted, 1).episodes[0]).toMatchObject({ votes: null, unlocked: null });
    const frozen = arcWith('grok', 2);
    expect(() => cancelVote(frozen, 1)).toThrow(/non annulable/);
  });

  it("vote précédent : celui de l'épisode n-1, avec le talent débloqué, pour la révélation", () => {
    const arc = arcWith('grok', 1);
    expect(previousVote(arc, 1, data)).toBeNull();
    expect(previousVote(arc, 2, data)).toEqual({ recipient: 'grok', team: 'goblins', talent: talentList(data, 'grok')[0], candidates: ['grok'], votes: null });
  });

  it('upgrades saisies à la main : doublons retirés, identifiant inconnu refusé (B9)', () => {
    expect(normalizeUpgrades({ bob: ['grenades', 'grenades'] }, data)).toEqual({ bob: ['grenades'] });
    expect(() => normalizeUpgrades({ bob: ['lazer_goggles'] }, data)).toThrow(/lazer_goggles/);
    expect(() => normalizeUpgrades({ bobo: ['grenades'] }, data)).toThrow(/bobo/);
  });
});
