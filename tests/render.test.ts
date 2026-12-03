// Rendu automatique des vidéos (brief du 03/12/2026) : manifeste de publication, gabarit, archive zip, horloge virtuelle.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameData } from '../src/data';
import { descriptionsText, fill, publicationEntries, publicationTemplate } from '../src/regie/publication';
import { crc32, writeZip } from '../scripts/lib/zip';
import { dayArc, GNOMES_WIN } from './fixtures/days';

const data = loadGameData();
const teams = { gnomes: 'Lutins', goblins: 'Vilains' };

describe('manifeste de publication', () => {
  const arc = dayArc(data, [{ winners: GNOMES_WIN, unlocked: 'patate' }, { winners: ['gnomes', 'goblins', 'gnomes', 'goblins'] }]);
  const videos = [6, 7, 8, 9, 10].map((n) => ({ number: n, file: `jour02-manche${n - 5}.mp4`, duration: 81.4333 }));
  const entries = publicationEntries(arc, videos, data, teams);

  it('une entrée par vidéo : jour, manche, durée, héros du pouvoir, question, heure, url vide', () => {
    expect(entries).toHaveLength(5);
    const e = entries[1];
    expect(e).toMatchObject({ file: 'jour02-manche2.mp4', day: 2, round: 2, episode: 7, seed: '70', duration: 81.43, url: '', heure: '12:00' });
    expect(e.hero).toBe(data.heroes.find((h) => h.id === 'patate')!.name);
    expect(e.question).toBe(publicationTemplate.question);
  });

  it('textes remplis depuis le gabarit, score avant le combat, match décisif annoncé', () => {
    expect(entries[2].texts.tiktok).toContain('Jour 2, manche 3/5 — Lutins 1 · Vilains 1');
    expect(entries[4].texts.youtubeTitle).toMatch(/^MATCH DÉCISIF ! Jour 2, manche 5\/5/);
    for (const e of entries) for (const text of Object.values(e.texts)) expect(text).not.toMatch(/\{[a-z_]+\}/);
    expect(entries[0].texts.instagram).toContain(arc.publishing.hashtags);
  });

  it('descriptions.txt reprend les mêmes textes', () => {
    const txt = descriptionsText(entries);
    for (const e of entries) {
      expect(txt).toContain(e.file);
      expect(txt).toContain(e.texts.youtubeDescription);
    }
  });

  it('un champ inconnu reste visible', () => {
    expect(fill('{jour} {inconnu}', { jour: 3 })).toBe('3 {inconnu}');
  });
});

describe('archive zip', () => {
  it('crc32 de référence', () => {
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926);
  });

  it('fichiers stockés, lisibles depuis le répertoire central', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zip-'));
    writeFileSync(join(dir, 'a.txt'), 'bonjour');
    writeFileSync(join(dir, 'é.json'), '{"x":1}');
    const zip = join(dir, 'out.zip');
    writeZip(zip, [join(dir, 'a.txt'), join(dir, 'é.json')]);
    const buf = readFileSync(zip);
    const end = buf.length - 22;
    expect(buf.readUInt32LE(end)).toBe(0x06054b50);
    expect(buf.readUInt16LE(end + 10)).toBe(2);
    const names: string[] = [];
    let at = buf.readUInt32LE(end + 16);
    for (let i = 0; i < 2; i++) {
      const len = buf.readUInt16LE(at + 28);
      names.push(buf.subarray(at + 46, at + 46 + len).toString('utf8'));
      const local = buf.readUInt32LE(at + 42);
      const size = buf.readUInt32LE(at + 20);
      const nameLen = buf.readUInt16LE(local + 26);
      const content = buf.subarray(local + 30 + nameLen, local + 30 + nameLen + size);
      expect(crc32(content)).toBe(buf.readUInt32LE(at + 16));
      at += 46 + len;
    }
    expect(names).toEqual(['a.txt', 'é.json']);
  });
});

describe('vote : héros imposé par l’auteur (03/12/2026)', () => {
  it('le public choisit la Patate alors que les lutins ont perdu : elle débloque son talent et porte le pouvoir du lendemain', async () => {
    const { recordDayVote, dayAttribution, powerOfDay, talentsAt } = await import('../src/data/arc');
    const arc = dayArc(data, [{ winners: ['goblins', 'gnomes', 'goblins', 'gnomes', 'goblins'] }], ['carl', 'triple_t', 'dj_grelot', 'patate', 'glacon', 'gobbo']);
    const votes = { patate: 2, triple_t: 1 };
    // Règle du 03/12/2026 : le plus voté, tous camps confondus, sans rien imposer.
    expect(dayAttribution(arc, 1, votes, data).winner).toBe('patate');
    expect(recordDayVote(arc, 1, votes, data, undefined, 'triple_t').attribution).toMatchObject({ winner: 'triple_t', chosen: true });
    const { arc: next, attribution } = recordDayVote(arc, 1, votes, data, undefined, 'patate');
    expect(attribution).toMatchObject({ winner: 'patate', chosen: true });
    expect(next.days[0].unlocked).toBe('patate');
    expect(powerOfDay(next, 6, data)?.recipient).toBe('patate');
    expect(talentsAt(next, 6, data).patate?.length).toBe(1);
    // L'arc enregistré reste valide (relu comme par la régie et la CLI), et l'annulation efface le choix.
    const { parseArc, cancelVote } = await import('../src/data/arc');
    const saved = parseArc(JSON.parse(JSON.stringify(next)), data);
    expect(saved.days[0]).toMatchObject({ unlocked: 'patate', chosen: true });
    expect(cancelVote(saved, 1).days[0].chosen).toBeUndefined();
    expect(() => dayAttribution(arc, 1, votes, data, 'inconnu')).toThrow();
  });
});

describe('retour en arrière (03/12/2026)', () => {
  it('défaire la journée figée puis annuler le vote de la veille', async () => {
    const { unfreezeDay, undoableDay, cancelVote, canCancelVote } = await import('../src/data/arc');
    const arc = dayArc(data, [{ winners: GNOMES_WIN, unlocked: 'patate' }, { winners: GNOMES_WIN }]);
    expect(undoableDay(arc)).toBe(2);
    expect(canCancelVote(arc, 1)).toBe(false);
    const back = unfreezeDay(arc);
    expect(back.episodes).toHaveLength(5);
    expect(back.days.map((d) => d.number)).toEqual([1]);
    expect(undoableDay(back)).toBeUndefined();
    expect(() => unfreezeDay(back)).toThrow();
    expect(cancelVote(back, 1).days[0].closed).toBe(false);
  });
});
