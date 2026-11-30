// Boucle des talents cachés (brief du 30/11/2026), partagée par la CLI et la régie (src/data/arc.ts).
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import {
  cancelVote,
  canCancelVote,
  dayAttribution,
  nextTalent,
  normalizeUpgrades,
  parseArc,
  previousVote,
  recordDayVote,
  talentList,
  voteCandidates,
  type Arc,
} from '../src/data/arc';
import { dayArc, GNOMES_WIN, GOBLINS_WIN, type DaySpec } from './fixtures/days';

const data = loadGameData();
// Six héros, trois par camp : le camp qui perd la série reçoit le talent, pour son héros le plus cité.
const heroes = ['bob', 'kevin', 'gertrude', 'grok', 'snik', 'morva'];
const empty = (): Arc => parseArc({ id: 'loop', title: 'Boucle', heroes, episodes: [] }, data);
const lost = (hero: string): DaySpec => ({ winners: ['bob', 'kevin', 'gertrude'].includes(hero) ? GOBLINS_WIN : GNOMES_WIN, unlocked: hero });
const arc = (days: DaySpec[]) => dayArc(data, days, heroes);

describe('talents cachés : vote de la journée', () => {
  it('chaque héros a une liste ordonnée de 4 talents et 1 ou 2 en réserve, tous marqués talent', () => {
    for (const [hero, t] of Object.entries(data.talents)) {
      expect(t.talents, hero).toHaveLength(4);
      expect(t.reserve.length, hero).toBeGreaterThanOrEqual(1);
      expect(t.reserve.length, hero).toBeLessThanOrEqual(2);
      for (const id of talentList(data, hero)) expect(data.equipment.find((e) => e.id === id)?.talent, id).toBe(true);
    }
  });

  it('candidats : les héros d’un camp, dans l’ordre de l’arc, avec le talent qu’ils débloqueraient', () => {
    expect(voteCandidates(empty(), 1, 'gnomes', data).map((c) => c.hero)).toEqual(['bob', 'kevin', 'gertrude']);
    expect(voteCandidates(empty(), 1, 'goblins', data)[0]).toEqual({ hero: 'grok', talent: talentList(data, 'grok')[0] });
  });

  it('le camp qui perd la série reçoit le talent, pour son héros le plus cité ; égalité : le plus de K.O. de la journée', () => {
    const a = arc([{ winners: GNOMES_WIN }]);
    // Les gobelins perdent 2–3 : les voix des gnomes ne comptent pas.
    expect(dayAttribution(a, 1, { bob: 50, snik: 4, morva: 9 }, data)).toMatchObject({ team: 'goblins', winner: 'morva' });
    const kills = structuredClone(a);
    kills.episodes[0].heroKills = { snik: 3, morva: 1 };
    expect(dayAttribution(kills, 1, { snik: 5, morva: 5 }, data).winner).toBe('snik');
    // Aucune voix : départage aux K.O., signalé.
    expect(dayAttribution(kills, 1, {}, data)).toMatchObject({ winner: 'snik', noVotes: true });
  });

  it('celui qui vient de débloquer un talent passe son tour : le suivant de son camp le reçoit', () => {
    const a = arc([lost('morva'), { winners: GNOMES_WIN }]);
    const att = dayAttribution(a, 2, { morva: 30, grok: 2 }, data);
    expect(att.ranking[0]).toMatchObject({ hero: 'morva', excluded: 'justUnlocked' });
    expect(att.winner).toBe('grok');
    // Une journée plus tard, il revient.
    const later = arc([lost('morva'), lost('bob'), { winners: GNOMES_WIN }]);
    expect(dayAttribution(later, 3, { morva: 30 }, data).winner).toBe('morva');
    expect(nextTalent(later, 3, 'morva', data)).toBe(talentList(data, 'morva')[1]);
  });

  it('un héros qui a tout débloqué, réserve comprise, n’est plus récompensé', () => {
    const n = talentList(data, 'grok').length;
    // grok gagne un jour sur deux (l'exclusion du lendemain l'empêcherait sinon).
    const days: DaySpec[] = [];
    for (let k = 0; k < n; k++) days.push(lost('grok'), lost('bob'));
    const almost = arc(days.slice(0, -2).concat([lost('bob')]));
    expect(nextTalent(almost, almost.days.length + 1, 'grok', data)).toBe(talentList(data, 'grok')[n - 1]);
    const done = arc([...days, { winners: GNOMES_WIN }]);
    expect(voteCandidates(done, done.days.length, 'goblins', data).find((c) => c.hero === 'grok')?.excluded).toBe('noTalentLeft');
    expect(dayAttribution(done, done.days.length, { grok: 99, snik: 1 }, data).winner).toBe('snik');
  });

  it('match nul : une manche doit avoir un vainqueur', () => {
    expect(voteCandidates(empty(), 1, undefined, data)).toEqual([]);
    expect(() => parseArc({ id: 'loop', title: 'B', heroes, episodes: [{ number: 1, seed: '1', winner: 'draw', duration: 40 }], days: [{ number: 1, score: { gnomes: 0, goblins: 0 } }] }, data)).toThrow(/match nul/);
  });

  it('valider puis annuler un vote, tant que la journée suivante n’a pas commencé ; rien avant les 5 manches', () => {
    expect(() => recordDayVote(arc([{ winners: ['gnomes', 'gnomes'] }]), 1, { grok: 1 }, data)).toThrow(/pas terminée/);
    const a = arc([{ winners: GNOMES_WIN }]);
    const { arc: voted, attribution } = recordDayVote(a, 1, { grok: 2, snik: 7 }, data, { tiktok: { grok: 2, snik: 7 } });
    expect(attribution.winner).toBe('snik');
    expect(voted.days[0]).toMatchObject({ votes: { grok: 2, snik: 7 }, unlocked: 'snik', closed: true, byPlatform: { tiktok: { grok: 2, snik: 7 } } });
    expect(() => recordDayVote(voted, 1, { grok: 9 }, data)).toThrow(/déjà validé/);
    expect(canCancelVote(voted, 1)).toBe(true);
    expect(cancelVote(voted, 1).days[0]).toMatchObject({ votes: null, unlocked: null, closed: false });
    const started = arc([lost('grok'), { winners: ['gnomes'] }]);
    expect(() => cancelVote(started, 1)).toThrow(/non annulable/);
  });

  it('révélation : le vote de la veille, seulement en manche 1, avec le talent et le score de la série', () => {
    const a = arc([lost('grok'), { winners: ['gnomes', 'goblins'] }]);
    expect(previousVote(a, 1, data)).toBeNull();
    expect(previousVote(a, 6, data)).toEqual({ recipient: 'grok', team: 'goblins', talent: talentList(data, 'grok')[0], score: { gnomes: 3, goblins: 2 } });
    expect(previousVote(a, 7, data)).toBeNull();
  });

  it('upgrades saisies à la main : doublons retirés, identifiant inconnu refusé (B9)', () => {
    expect(normalizeUpgrades({ bob: ['grenades', 'grenades'] }, data)).toEqual({ bob: ['grenades'] });
    expect(() => normalizeUpgrades({ bob: ['lazer_goggles'] }, data)).toThrow(/lazer_goggles/);
    expect(() => normalizeUpgrades({ bobo: ['grenades'] }, data)).toThrow(/bobo/);
  });
});
