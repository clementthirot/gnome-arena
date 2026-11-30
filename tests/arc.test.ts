import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { countVotes, episodeSetup, parseArc, talentsAt, triggerGmEvent, cancelGmEvent, unlockedBefore, voteWinner, gmAnnouncements, type Arc } from '../src/data/arc';
import arc1 from '../src/data/arcs/arc1.json';
import { Battle } from '../src/sim';

const data = loadGameData();

// bob, kevin : gnomes ; grok, snik : gobelins. Le camp perdant vote pour un de ses héros.
const sample = (): Arc =>
  parseArc(
    {
      id: 'test',
      title: 'Test',
      heroes: ['bob', 'kevin', 'grok', 'snik'],
      episodes: [
        { number: 1, seed: '10', winner: 'gnomes', duration: 70, candidates: ['grok', 'snik'], votes: [9, 3], unlocked: 'grok' },
        { number: 2, seed: '20', winner: 'goblins', duration: 72, candidates: ['bob', 'kevin'], votes: [1, 5], unlocked: 'kevin', talents: { grok: ['t_onde'] } },
        { number: 3, seed: '30', winner: 'gnomes', duration: 68, candidates: ['snik'], unlocked: 'snik', talents: { grok: ['t_onde'], kevin: ['t_etoile'] } },
      ],
    },
    data,
  );

describe('arcs et épisodes', () => {
  it("l'arc livré est valide", () => {
    expect(() => parseArc(arc1, data)).not.toThrow();
  });

  it('les talents se débloquent dans l’ordre de la liste du héros, au fil des votes', () => {
    const arc = sample();
    expect(unlockedBefore(arc, 1, data)).toEqual({});
    expect(unlockedBefore(arc, 2, data)).toEqual({ grok: ['t_onde'] });
    expect(unlockedBefore(arc, 4, data)).toEqual({ grok: ['t_onde'], kevin: ['t_etoile'], snik: ['t_petards'] });
    // Épisode figé : sa copie fait foi ; épisode à venir : déblocages des votes.
    expect(talentsAt(arc, 2, data)).toEqual({ grok: ['t_onde'] });
    expect(talentsAt(arc, 4, data)).toEqual({ grok: ['t_onde'], kevin: ['t_etoile'], snik: ['t_petards'] });
  });

  it("un épisode se rejoue à l'identique avec les talents de l'arc", () => {
    const arc = sample();
    const s = episodeSetup(arc, 4, '20', data);
    const a = new Battle(s.data, s.setup);
    const b = new Battle(s.data, s.setup);
    expect(a.units.filter((u) => u.hero).map((u) => u.hero!.id).sort()).toEqual(['bob', 'grok', 'kevin', 'snik']);
    expect(a.units.find((u) => u.hero?.id === 'grok')!.abilities.some((x) => x.id === 't_onde' && x.talent)).toBe(true);
    expect(b.runToEnd()).toEqual(a.runToEnd());
  });

  it('un arc incohérent est refusé', () => {
    const raw = structuredClone(sample()) as Record<string, any>;
    raw.episodes[0].unlocked = 'bob';
    expect(() => parseArc(raw, data)).toThrow(/ne faisait pas partie du vote/);
    const wrongTeam = structuredClone(sample()) as Record<string, any>;
    wrongTeam.episodes[0].candidates = ['bob', 'snik'];
    expect(() => parseArc(wrongTeam, data)).toThrow(/camp perdant/);
  });

  it('un arc à l’ancien format (vote pour une upgrade) est refusé avec un message clair', () => {
    const old = { id: 'o', title: 'O', heroes: ['bob', 'grok'], episodes: [{ number: 1, seed: '1', winner: 'gnomes', duration: 40, recipient: 'grok', options: ['grenades'] }] };
    expect(() => parseArc(old, data)).toThrow(/ancien format/);
  });

  it('comptage des votes : une voix par auteur, la dernière compte', () => {
    const text = ['alice;je vote 2 !', 'bob;1', 'alice;finalement 3', 'carla\t2', 'dan;super vidéo', 'eve;12 fois bravo', '2'].join('\n');
    expect(countVotes(text, 3)).toEqual([1, 2, 1]);
    expect(voteWinner(['a', 'b', 'c'], [4, 4, 1])).toBe('a');
  });

  it('comptage des votes : un commentaire qui cite un héros par son nom compte, accents ignorés', () => {
    const text = ['alice;Allez Kévin !!', 'bob;team grok', 'carla;GROK', 'dan;bravo à tous'].join('\n');
    expect(countVotes(text, 2, [['Kevin'], ['Grok']])).toEqual([1, 2]);
  });

  it('maître du jeu : la malédiction retire le dernier talent pour sa durée, puis il revient', () => {
    const arc = triggerGmEvent(sample(), 'malediction', 'grok', data);
    expect(arc.gmEvents[0]).toMatchObject({ target: 'grok', episode: 4, duration: 1 });
    expect(talentsAt(arc, 4, data).grok).toBeUndefined();
    expect(talentsAt(arc, 5, data).grok).toEqual(['t_onde']);
    expect(gmAnnouncements(arc, 4, data)).toHaveLength(1);
    expect(gmAnnouncements(arc, 5, data)).toHaveLength(0);
    // Pas de talent à perdre : refusé ; un événement pas encore joué se retire.
    expect(() => triggerGmEvent(sample(), 'malediction', 'bob', data)).toThrow(/aucun talent/);
    expect(cancelGmEvent(arc, 0).gmEvents).toEqual([]);
    expect(() => parseArc({ ...arc, gmEvents: [{ ...arc.gmEvents[0], target: 'morva' }] }, data)).toThrow(/pas dans l'arc/);
  });

  it('maître du jeu : un malus de statistiques affaiblit le héros sans changer les autres', () => {
    const arc = triggerGmEvent(sample(), 'gros_rhume', 'bob', data);
    const hp = (a: Arc) => {
      const s = episodeSetup(a, 4, '5', data);
      return new Battle(s.data, s.setup).units.find((u) => u.hero?.id === 'bob')!.maxHp;
    };
    expect(hp(arc)).toBeLessThan(hp(sample()));
  });
});
