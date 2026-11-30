// Cas limites du vote relevés par le testeur, repris pour le vote de la journée (noms des héros, plus de numéros).
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { countDayVotes, dayAttribution, heroNames, recordDayVote, talentList } from '../src/data/arc';
import { dayArc, GNOMES_WIN, GOBLINS_WIN, type DaySpec } from './fixtures/days';

const data = loadGameData();
const roster = ['grok', 'snik'].map((id) => ({ id, names: heroNames(data, id) }));

describe('vote : cas limites (bugs testeur)', () => {
  it('B1 un vote sans aucune voix ne récompense pas en silence : le départage est signalé', () => {
    const a = dayArc(data, [{ winners: GNOMES_WIN }]);
    expect(dayAttribution(a, 1, {}, data).noVotes).toBe(true);
  });

  it('B2 des voix pour un héros hors de l’arc, ou négatives, sont refusées', () => {
    const a = dayArc(data, [{ winners: GNOMES_WIN }]);
    expect(() => recordDayVote(a, 1, { morva: 3 }, data)).toThrow(/inconnu/);
    expect(() => recordDayVote(a, 1, { grok: -1 }, data)).toThrow(/invalides/);
  });

  it('B3 export multi-colonnes : seule la colonne du texte compte (pas le pseudo ni les likes)', () => {
    expect(countDayVotes([{ platform: 'yt', text: 'alice\ttrop bien la vidéo\t3\n' }], roster).recognized).toBe(0);
    expect(countDayVotes([{ platform: 'yt', text: 'grok_fan\tbravo\t12\n' }], roster).recognized).toBe(0);
    expect(countDayVotes([{ platform: 'yt', text: 'alice\tsnik\t3\n' }], roster).totals).toEqual({ grok: 0, snik: 1 });
  });

  it('B4 un héros à qui il ne reste qu’un talent peut encore le débloquer', () => {
    const n = talentList(data, 'bob').length;
    const days: DaySpec[] = [];
    for (let k = 0; k < n - 1; k++) days.push({ winners: GOBLINS_WIN, unlocked: 'bob' }, { winners: GOBLINS_WIN, unlocked: 'kevin' });
    days.push({ winners: GOBLINS_WIN });
    const a = dayArc(data, days);
    expect(dayAttribution(a, a.days.length, { bob: 4 }, data).winner).toBe('bob');
  });
});
