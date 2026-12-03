// Boucle des talents cachés (brief du 30/11/2026), partagée par la CLI et la régie (src/data/arc.ts).
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import {
  powerOfDay,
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
const heroes = ['dj_grelot', 'carl', 'triple_t', 'glacon', 'patate', 'gobbo'];
const empty = (): Arc => parseArc({ id: 'loop', title: 'Boucle', heroes, episodes: [] }, data);
const lost = (hero: string): DaySpec => ({ winners: ['dj_grelot', 'carl', 'triple_t'].includes(hero) ? GOBLINS_WIN : GNOMES_WIN, unlocked: hero });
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
    expect(voteCandidates(empty(), 1, 'gnomes', data).map((c) => c.hero)).toEqual(['dj_grelot', 'carl', 'triple_t']);
    expect(voteCandidates(empty(), 1, 'goblins', data)[0]).toEqual({ hero: 'glacon', talent: talentList(data, 'glacon')[0] });
  });

  it('le camp qui perd la série reçoit le talent, pour son héros le plus cité ; égalité : le plus de K.O. de la journée', () => {
    const a = arc([{ winners: GNOMES_WIN }]);
    // Les gobelins perdent 2–3 : les voix des gnomes ne comptent pas.
    expect(dayAttribution(a, 1, { dj_grelot: 50, patate: 4, gobbo: 9 }, data)).toMatchObject({ team: 'goblins', winner: 'gobbo' });
    const kills = structuredClone(a);
    kills.episodes[0].heroKills = { patate: 3, gobbo: 1 };
    expect(dayAttribution(kills, 1, { patate: 5, gobbo: 5 }, data).winner).toBe('patate');
    // Aucune voix : départage aux K.O., signalé.
    expect(dayAttribution(kills, 1, {}, data)).toMatchObject({ winner: 'patate', noVotes: true });
  });

  it('celui qui vient de débloquer un talent passe son tour : le suivant de son camp le reçoit', () => {
    const a = arc([lost('gobbo'), { winners: GNOMES_WIN }]);
    const att = dayAttribution(a, 2, { gobbo: 30, glacon: 2 }, data);
    expect(att.ranking[0]).toMatchObject({ hero: 'gobbo', excluded: 'justUnlocked' });
    expect(att.winner).toBe('glacon');
    // Une journée plus tard, il revient.
    const later = arc([lost('gobbo'), lost('dj_grelot'), { winners: GNOMES_WIN }]);
    expect(dayAttribution(later, 3, { gobbo: 30 }, data).winner).toBe('gobbo');
    expect(nextTalent(later, 3, 'gobbo', data)).toBe(talentList(data, 'gobbo')[1]);
  });

  it('un héros qui a tout débloqué, réserve comprise, n’est plus récompensé', () => {
    const n = talentList(data, 'glacon').length;
    // glacon gagne un jour sur deux (l'exclusion du lendemain l'empêcherait sinon).
    const days: DaySpec[] = [];
    for (let k = 0; k < n; k++) days.push(lost('glacon'), lost('dj_grelot'));
    const almost = arc(days.slice(0, -2).concat([lost('dj_grelot')]));
    expect(nextTalent(almost, almost.days.length + 1, 'glacon', data)).toBe(talentList(data, 'glacon')[n - 1]);
    const done = arc([...days, { winners: GNOMES_WIN }]);
    expect(voteCandidates(done, done.days.length, 'goblins', data).find((c) => c.hero === 'glacon')?.excluded).toBe('noTalentLeft');
    expect(dayAttribution(done, done.days.length, { glacon: 99, patate: 1 }, data).winner).toBe('patate');
  });

  it('match nul : une manche doit avoir un vainqueur', () => {
    expect(voteCandidates(empty(), 1, undefined, data)).toEqual([]);
    expect(() => parseArc({ id: 'loop', title: 'B', heroes, episodes: [{ number: 1, seed: '1', winner: 'draw', duration: 40 }], days: [{ number: 1, score: { gnomes: 0, goblins: 0 } }] }, data)).toThrow(/match nul/);
  });

  it('valider puis annuler un vote, tant que la journée suivante n’a pas commencé ; rien avant les 5 manches', () => {
    expect(() => recordDayVote(arc([{ winners: ['gnomes', 'gnomes'] }]), 1, { glacon: 1 }, data)).toThrow(/pas terminée/);
    const a = arc([{ winners: GNOMES_WIN }]);
    const { arc: voted, attribution } = recordDayVote(a, 1, { glacon: 2, patate: 7 }, data, { tiktok: { glacon: 2, patate: 7 } });
    expect(attribution.winner).toBe('patate');
    expect(voted.days[0]).toMatchObject({ votes: { glacon: 2, patate: 7 }, unlocked: 'patate', closed: true, byPlatform: { tiktok: { glacon: 2, patate: 7 } } });
    expect(() => recordDayVote(voted, 1, { glacon: 9 }, data)).toThrow(/déjà validé/);
    expect(canCancelVote(voted, 1)).toBe(true);
    expect(cancelVote(voted, 1).days[0]).toMatchObject({ votes: null, unlocked: null, closed: false });
    const started = arc([lost('glacon'), { winners: ['gnomes'] }]);
    expect(() => cancelVote(started, 1)).toThrow(/non annulable/);
  });

  it('révélation : le vote de la veille, seulement en manche 1, avec le talent et le score de la série', () => {
    const a = arc([lost('glacon'), { winners: ['gnomes', 'goblins'] }]);
    expect(previousVote(a, 1, data)).toBeNull();
    expect(previousVote(a, 6, data)).toEqual({ recipient: 'glacon', team: 'goblins', talent: talentList(data, 'glacon')[0], score: { gnomes: 3, goblins: 2 }, votes: {} });
    expect(previousVote(a, 7, data)).toBeNull();
  });

  it('pouvoir du jour (écran concept) : le talent de la veille dans les cinq manches de la journée, avec les voix', () => {
    const a = arc([lost('glacon'), { winners: ['gnomes', 'goblins'] }]);
    expect(powerOfDay(a, 3, data)).toBeNull();
    for (const n of [6, 7, 10]) expect(powerOfDay(a, n, data)).toMatchObject({ recipient: 'glacon', talent: talentList(data, 'glacon')[0] });
    // Vote de la veille pas encore validé : on garde le dernier pouvoir reçu.
    expect(powerOfDay(a, 11, data)).toMatchObject({ recipient: 'glacon' });
    expect(previousVote(a, 11, data)).toBeNull();
  });

  it('upgrades saisies à la main : doublons retirés, identifiant inconnu refusé (B9)', () => {
    expect(normalizeUpgrades({ dj_grelot: ['grenades', 'grenades'] }, data)).toEqual({ dj_grelot: ['grenades'] });
    expect(() => normalizeUpgrades({ dj_grelot: ['lazer_goggles'] }, data)).toThrow(/lazer_goggles/);
    expect(() => normalizeUpgrades({ bobo: ['grenades'] }, data)).toThrow(/bobo/);
  });
});
