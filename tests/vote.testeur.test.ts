// Cas limites du vote relevés par le testeur, repris pour le vote de la journée (noms des héros, plus de numéros).
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { countDayVotes, dayAttribution, heroNames, recordDayVote, talentList, voteRoster } from '../src/data/arc';
import { dayArc, GNOMES_WIN, GOBLINS_WIN, type DaySpec } from './fixtures/days';

const data = loadGameData();
const roster = ['glacon', 'patate'].map((id) => ({ id, names: heroNames(data, id) }));

describe('vote : cas limites (bugs testeur)', () => {
  it('B1 un vote sans aucune voix ne récompense pas en silence : le départage est signalé', () => {
    const a = dayArc(data, [{ winners: GNOMES_WIN }]);
    expect(dayAttribution(a, 1, {}, data).noVotes).toBe(true);
  });

  it('B2 des voix pour un héros hors de l’arc, ou négatives, sont refusées', () => {
    const a = dayArc(data, [{ winners: GNOMES_WIN }]);
    expect(() => recordDayVote(a, 1, { gobbo: 3 }, data)).toThrow(/inconnu/);
    expect(() => recordDayVote(a, 1, { glacon: -1 }, data)).toThrow(/invalides/);
  });

  it('B3 export multi-colonnes : seule la colonne du texte compte (pas le pseudo ni les likes)', () => {
    expect(countDayVotes([{ platform: 'yt', text: 'alice\ttrop bien la vidéo\t3\n' }], roster).recognized).toBe(0);
    expect(countDayVotes([{ platform: 'yt', text: 'grok_fan\tbravo\t12\n' }], roster).recognized).toBe(0);
    expect(countDayVotes([{ platform: 'yt', text: 'alice\tpatate\t3\n' }], roster).totals).toEqual({ glacon: 0, patate: 1 });
  });

  it('B4 un héros à qui il ne reste qu’un talent peut encore le débloquer', () => {
    const n = talentList(data, 'dj_grelot').length;
    const days: DaySpec[] = [];
    for (let k = 0; k < n - 1; k++) days.push({ winners: GOBLINS_WIN, unlocked: 'dj_grelot' }, { winners: GOBLINS_WIN, unlocked: 'carl' });
    days.push({ winners: GOBLINS_WIN });
    const a = dayArc(data, days);
    expect(dayAttribution(a, a.days.length, { dj_grelot: 4 }, data).winner).toBe('dj_grelot');
  });
});

describe('vote par numéro (carte de vote 1 à 6)', () => {
  const ids = ['carl', 'triple_t', 'dj_grelot', 'patate', 'glacon', 'gobbo'].filter((id) => data.heroes.some((h) => h.id === id));
  const roster6 = voteRoster(data, ids);

  it('numérote les vilains d’abord (rang du haut de la carte), puis les lutins', () => {
    expect(roster6.map((r) => r.number)).toEqual(ids.map((_, i) => i + 1));
    const teams = roster6.map((r) => data.units.find((u) => u.id === data.heroes.find((h) => h.id === r.id)!.base)!.id.split('_')[0]);
    expect(teams.indexOf('gnome')).toBeGreaterThan(teams.lastIndexOf('goblin'));
  });

  it('compte un chiffre seul, pas une note ni un nombre', () => {
    const third = roster6[2].id;
    const text = ['a\t3', 'b\t#3 !!', 'c\tle n°3 évidemment', 'd\t10/10', 'e\tnote 3,5', 'f\t33'].join('\n');
    const c = countDayVotes([{ platform: 'tt', text }], roster6);
    expect(c.totals[third]).toBe(3);
    expect(c.recognized).toBe(3);
  });
});
