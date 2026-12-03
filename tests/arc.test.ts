import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { countDayVotes, episodeSetup, heroNames, parseArc, talentsAt, triggerGmEvent, cancelGmEvent, unlockedBefore, gmAnnouncements, type Arc } from '../src/data/arc';
import arc1 from '../src/data/arcs/arc1.json';
import { Battle } from '../src/sim';
import { dayArc, GNOMES_WIN, GOBLINS_WIN } from './fixtures/days';

const data = loadGameData();

// dj_grelot, carl : gnomes ; glacon, patate : gobelins. Le camp qui perd la série reçoit le talent.
// Jour 1 : gnomes 3–2, glacon récompensé ; jour 2 : gobelins 3–2, carl ; jour 3 : gnomes, patate. Jour 4 à venir (manches 16 à 20).
const sample = (): Arc => dayArc(data, [{ winners: GNOMES_WIN, unlocked: 'glacon' }, { winners: GOBLINS_WIN, unlocked: 'carl' }, { winners: GNOMES_WIN, unlocked: 'patate' }]);
const roster = (ids: string[]) => ids.map((id) => ({ id, names: heroNames(data, id) }));

describe('arcs et épisodes', () => {
  it("l'arc livré est valide", () => {
    expect(() => parseArc(arc1, data)).not.toThrow();
  });

  it('les talents se débloquent dans l’ordre de la liste du héros, une fois par journée', () => {
    const arc = sample();
    expect(unlockedBefore(arc, 1, data)).toEqual({});
    expect(unlockedBefore(arc, 5, data)).toEqual({});
    expect(unlockedBefore(arc, 6, data)).toEqual({ glacon: ['t_givre'] });
    expect(unlockedBefore(arc, 16, data)).toEqual({ glacon: ['t_givre'], carl: ['t_onde'], patate: ['t_mini_patates'] });
    // Manche figée : sa copie fait foi ; les cinq manches d'une journée ont les mêmes talents.
    expect(talentsAt(arc, 7, data)).toEqual({ glacon: ['t_givre'] });
    expect(talentsAt(arc, 10, data)).toEqual(talentsAt(arc, 6, data));
    expect(talentsAt(arc, 20, data)).toEqual({ glacon: ['t_givre'], carl: ['t_onde'], patate: ['t_mini_patates'] });
  });

  it("un épisode se rejoue à l'identique avec les talents de l'arc", () => {
    const arc = sample();
    const s = episodeSetup(arc, 16, '20', data);
    const a = new Battle(s.data, s.setup);
    const b = new Battle(s.data, s.setup);
    expect(a.units.filter((u) => u.hero).map((u) => u.hero!.id).sort()).toEqual(['carl', 'dj_grelot', 'glacon', 'patate']);
    expect(a.units.find((u) => u.hero?.id === 'glacon')!.abilities.some((x) => x.id === 't_givre' && x.talent)).toBe(true);
    expect(b.runToEnd()).toEqual(a.runToEnd());
  });

  it('un arc incohérent est refusé', () => {
    const wrongTeam = structuredClone(sample()) as Record<string, any>;
    wrongTeam.days[0].unlocked = 'dj_grelot';
    expect(() => parseArc(wrongTeam, data)).toThrow(/camp vainqueur/);
    const wrongScore = structuredClone(sample()) as Record<string, any>;
    wrongScore.days[1].score = { gnomes: 0, goblins: 5 };
    expect(() => parseArc(wrongScore, data)).toThrow(/score/);
    // Journée 2 commencée sans que le vote de la journée 1 soit validé.
    expect(() => dayArc(data, [{ winners: GNOMES_WIN }, { winners: ['gnomes'] }])).toThrow(/commencée avant la validation/);
  });

  it('un arc à l’ancien format (vote pour une upgrade) est refusé avec un message clair', () => {
    const old = { id: 'o', title: 'O', heroes: ['dj_grelot', 'glacon'], episodes: [{ number: 1, seed: '1', winner: 'gnomes', duration: 40, recipient: 'glacon', options: ['grenades'] }] };
    expect(() => parseArc(old, data)).toThrow(/ancien format/);
    const perEpisode = { id: 'o', title: 'O', heroes: ['dj_grelot', 'glacon'], episodes: [{ number: 1, seed: '1', winner: 'gnomes', duration: 40, candidates: ['glacon'], unlocked: 'glacon' }] };
    expect(() => parseArc(perEpisode, data)).toThrow(/un vote par épisode/);
  });

  it('comptage des votes : une voix par personne et par plateforme sur la journée, la dernière compte', () => {
    const tiktok = ['alice;Fridge !', 'dj_grelot;patate', 'alice;finalement Patate', 'carla\tfridge le boss', 'dan;super vidéo', 'eve;12 fois bravo'].join('\n');
    const youtube = ['alice\tFridge'].join('\n');
    const c = countDayVotes(
      [
        { platform: 'TikTok', text: tiktok },
        { platform: 'youtube', text: youtube },
      ],
      roster(['glacon', 'patate']),
    );
    expect(c.byPlatform.tiktok).toEqual({ glacon: 1, patate: 2 });
    expect(c.byPlatform.youtube).toEqual({ glacon: 1, patate: 0 });
    expect(c.totals).toEqual({ glacon: 2, patate: 2 });
    expect(c.comments).toBe(7);
    expect(c.recognized).toBe(5);
  });

  it('comptage des votes : noms sans majuscules ni accents, sans article, surnoms de heroes.json ; un numéro ne compte plus', () => {
    const names = [
      { id: 'carl', names: heroNames(data, 'carl', 'Chad') },
      { id: 'grunge', names: heroNames(data, 'glacon', 'Le Grunge') },
    ];
    const text = ['a;Allez CHAD !!', 'b;team grunge', 'c;LE GRUNGE', 'd;2', 'e;bravo à tous', 'f;grunge et carl'].join('\n');
    expect(countDayVotes([{ platform: 'tiktok', text }], names).totals).toEqual({ carl: 1, grunge: 3 });
    const alias = data.heroes.find((h) => h.aliases.length)!;
    expect(countDayVotes([{ platform: 'x', text: `z;${alias.aliases[0].toUpperCase()}` }], roster([alias.id])).totals[alias.id]).toBe(1);
  });

  it('maître du jeu : la malédiction retire le dernier talent pour sa durée, puis il revient', () => {
    const arc = triggerGmEvent(sample(), 'malediction', 'glacon', data);
    // Sur toute la prochaine journée (manches 16 à 20), puis le talent revient.
    expect(arc.gmEvents[0]).toMatchObject({ target: 'glacon', day: 4, duration: 1 });
    expect(talentsAt(arc, 16, data).glacon).toBeUndefined();
    expect(talentsAt(arc, 20, data).glacon).toBeUndefined();
    expect(talentsAt(arc, 21, data).glacon).toEqual(['t_givre']);
    expect(gmAnnouncements(arc, 18, data)).toHaveLength(1);
    expect(gmAnnouncements(arc, 21, data)).toHaveLength(0);
    // Pas de talent à perdre : refusé ; un événement pas encore joué se retire.
    expect(() => triggerGmEvent(sample(), 'malediction', 'dj_grelot', data)).toThrow(/aucun talent/);
    expect(cancelGmEvent(arc, 0).gmEvents).toEqual([]);
    expect(() => parseArc({ ...arc, gmEvents: [{ ...arc.gmEvents[0], target: 'gobbo' }] }, data)).toThrow(/pas dans l'arc/);
  });

  it('maître du jeu : un malus de statistiques affaiblit le héros sans changer les autres', () => {
    const arc = triggerGmEvent(sample(), 'gros_rhume', 'dj_grelot', data);
    const hp = (a: Arc) => {
      const s = episodeSetup(a, 16, '5', data);
      return new Battle(s.data, s.setup).units.find((u) => u.hero?.id === 'dj_grelot')!.maxHp;
    };
    expect(hp(arc)).toBeLessThan(hp(sample()));
  });
});
