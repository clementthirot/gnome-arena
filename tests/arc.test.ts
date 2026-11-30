import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { countDayVotes, episodeSetup, heroNames, parseArc, talentsAt, triggerGmEvent, cancelGmEvent, unlockedBefore, gmAnnouncements, type Arc } from '../src/data/arc';
import arc1 from '../src/data/arcs/arc1.json';
import { Battle } from '../src/sim';
import { dayArc, GNOMES_WIN, GOBLINS_WIN } from './fixtures/days';

const data = loadGameData();

// bob, kevin : gnomes ; grok, snik : gobelins. Le camp qui perd la série reçoit le talent.
// Jour 1 : gnomes 3–2, grok récompensé ; jour 2 : gobelins 3–2, kevin ; jour 3 : gnomes, snik. Jour 4 à venir (manches 16 à 20).
const sample = (): Arc => dayArc(data, [{ winners: GNOMES_WIN, unlocked: 'grok' }, { winners: GOBLINS_WIN, unlocked: 'kevin' }, { winners: GNOMES_WIN, unlocked: 'snik' }]);
const roster = (ids: string[]) => ids.map((id) => ({ id, names: heroNames(data, id) }));

describe('arcs et épisodes', () => {
  it("l'arc livré est valide", () => {
    expect(() => parseArc(arc1, data)).not.toThrow();
  });

  it('les talents se débloquent dans l’ordre de la liste du héros, une fois par journée', () => {
    const arc = sample();
    expect(unlockedBefore(arc, 1, data)).toEqual({});
    expect(unlockedBefore(arc, 5, data)).toEqual({});
    expect(unlockedBefore(arc, 6, data)).toEqual({ grok: ['t_onde'] });
    expect(unlockedBefore(arc, 16, data)).toEqual({ grok: ['t_onde'], kevin: ['t_etoile'], snik: ['t_petards'] });
    // Manche figée : sa copie fait foi ; les cinq manches d'une journée ont les mêmes talents.
    expect(talentsAt(arc, 7, data)).toEqual({ grok: ['t_onde'] });
    expect(talentsAt(arc, 10, data)).toEqual(talentsAt(arc, 6, data));
    expect(talentsAt(arc, 20, data)).toEqual({ grok: ['t_onde'], kevin: ['t_etoile'], snik: ['t_petards'] });
  });

  it("un épisode se rejoue à l'identique avec les talents de l'arc", () => {
    const arc = sample();
    const s = episodeSetup(arc, 16, '20', data);
    const a = new Battle(s.data, s.setup);
    const b = new Battle(s.data, s.setup);
    expect(a.units.filter((u) => u.hero).map((u) => u.hero!.id).sort()).toEqual(['bob', 'grok', 'kevin', 'snik']);
    expect(a.units.find((u) => u.hero?.id === 'grok')!.abilities.some((x) => x.id === 't_onde' && x.talent)).toBe(true);
    expect(b.runToEnd()).toEqual(a.runToEnd());
  });

  it('un arc incohérent est refusé', () => {
    const wrongTeam = structuredClone(sample()) as Record<string, any>;
    wrongTeam.days[0].unlocked = 'bob';
    expect(() => parseArc(wrongTeam, data)).toThrow(/camp vainqueur/);
    const wrongScore = structuredClone(sample()) as Record<string, any>;
    wrongScore.days[1].score = { gnomes: 0, goblins: 5 };
    expect(() => parseArc(wrongScore, data)).toThrow(/score/);
    // Journée 2 commencée sans que le vote de la journée 1 soit validé.
    expect(() => dayArc(data, [{ winners: GNOMES_WIN }, { winners: ['gnomes'] }])).toThrow(/commencée avant la validation/);
  });

  it('un arc à l’ancien format (vote pour une upgrade) est refusé avec un message clair', () => {
    const old = { id: 'o', title: 'O', heroes: ['bob', 'grok'], episodes: [{ number: 1, seed: '1', winner: 'gnomes', duration: 40, recipient: 'grok', options: ['grenades'] }] };
    expect(() => parseArc(old, data)).toThrow(/ancien format/);
    const perEpisode = { id: 'o', title: 'O', heroes: ['bob', 'grok'], episodes: [{ number: 1, seed: '1', winner: 'gnomes', duration: 40, candidates: ['grok'], unlocked: 'grok' }] };
    expect(() => parseArc(perEpisode, data)).toThrow(/un vote par épisode/);
  });

  it('comptage des votes : une voix par personne et par plateforme sur la journée, la dernière compte', () => {
    const tiktok = ['alice;Grok !', 'bob;snik', 'alice;finalement Snik', 'carla\tgrok le boss', 'dan;super vidéo', 'eve;12 fois bravo'].join('\n');
    const youtube = ['alice\tGrok'].join('\n');
    const c = countDayVotes(
      [
        { platform: 'TikTok', text: tiktok },
        { platform: 'youtube', text: youtube },
      ],
      roster(['grok', 'snik']),
    );
    expect(c.byPlatform.tiktok).toEqual({ grok: 1, snik: 2 });
    expect(c.byPlatform.youtube).toEqual({ grok: 1, snik: 0 });
    expect(c.totals).toEqual({ grok: 2, snik: 2 });
    expect(c.comments).toBe(7);
    expect(c.recognized).toBe(5);
  });

  it('comptage des votes : noms sans majuscules ni accents, sans article, surnoms de heroes.json ; un numéro ne compte plus', () => {
    const names = [
      { id: 'kevin', names: heroNames(data, 'kevin', 'Kévin') },
      { id: 'grunge', names: heroNames(data, 'grok', 'Le Grunge') },
    ];
    const text = ['a;Allez KEVIN !!', 'b;team grunge', 'c;LE GRUNGE', 'd;2', 'e;bravo à tous', 'f;grunge et kevin'].join('\n');
    expect(countDayVotes([{ platform: 'tiktok', text }], names).totals).toEqual({ kevin: 1, grunge: 3 });
    const alias = data.heroes.find((h) => h.aliases.length)!;
    expect(countDayVotes([{ platform: 'x', text: `z;${alias.aliases[0].toUpperCase()}` }], roster([alias.id])).totals[alias.id]).toBe(1);
  });

  it('maître du jeu : la malédiction retire le dernier talent pour sa durée, puis il revient', () => {
    const arc = triggerGmEvent(sample(), 'malediction', 'grok', data);
    // Sur toute la prochaine journée (manches 16 à 20), puis le talent revient.
    expect(arc.gmEvents[0]).toMatchObject({ target: 'grok', day: 4, duration: 1 });
    expect(talentsAt(arc, 16, data).grok).toBeUndefined();
    expect(talentsAt(arc, 20, data).grok).toBeUndefined();
    expect(talentsAt(arc, 21, data).grok).toEqual(['t_onde']);
    expect(gmAnnouncements(arc, 18, data)).toHaveLength(1);
    expect(gmAnnouncements(arc, 21, data)).toHaveLength(0);
    // Pas de talent à perdre : refusé ; un événement pas encore joué se retire.
    expect(() => triggerGmEvent(sample(), 'malediction', 'bob', data)).toThrow(/aucun talent/);
    expect(cancelGmEvent(arc, 0).gmEvents).toEqual([]);
    expect(() => parseArc({ ...arc, gmEvents: [{ ...arc.gmEvents[0], target: 'morva' }] }, data)).toThrow(/pas dans l'arc/);
  });

  it('maître du jeu : un malus de statistiques affaiblit le héros sans changer les autres', () => {
    const arc = triggerGmEvent(sample(), 'gros_rhume', 'bob', data);
    const hp = (a: Arc) => {
      const s = episodeSetup(a, 16, '5', data);
      return new Battle(s.data, s.setup).units.find((u) => u.hero?.id === 'bob')!.maxHp;
    };
    expect(hp(arc)).toBeLessThan(hp(sample()));
  });
});
