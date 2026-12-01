// Manifeste audio : un emplacement pour chaque son du jeu, des fichiers qui existent, une surcharge par thème ;
// briques pures du mixage (hasard du son, variantes, limiteur de voix).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import raw from '../src/render/audio.manifest.json';
import { audioSlots, parseAudioManifest } from '../src/render/audioManifest';
import { DEFAULT_MAX, MAX_VOICES, pickVariant, pitchRate, SOUND_CATEGORIES, soundRng, VoiceLimiter } from '../src/render/audioMix';

const source = readFileSync('src/render/audio.ts', 'utf8');
const union = (name: string) => [...source.match(new RegExp(`type ${name} =([^;]+);`))![1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
const m = parseAudioManifest(raw);

describe('manifeste audio', () => {
  it('chaque bruitage du code a son emplacement, et inversement', () => {
    expect(Object.keys(m.sfx).sort()).toEqual(union('SoundKind').sort());
  });

  it('chaque musique du code a son emplacement', () => {
    expect(Object.keys(m.music).sort()).toEqual(union('MusicSlot').sort());
  });

  it('chaque bruitage a un repli synthétisé et est joué quelque part (aucun son inutilisé)', () => {
    const render = ['src/render', 'src/render/arena', 'src/render/scenes'].flatMap((dir) =>
      readdirSync(dir)
        .filter((f) => f.endsWith('.ts') && f !== 'audio.ts')
        .map((f) => readFileSync(`${dir}/${f}`, 'utf8')),
    );
    const all = render.join('\n');
    for (const kind of union('SoundKind')) {
      expect(source, `repli de ${kind}`).toMatch(new RegExp(`case '${kind}':`));
      expect(all.includes(`'${kind}'`), `${kind} joué depuis le rendu`).toBe(true);
    }
  });

  it('chaque fichier déclaré existe dans public/', () => {
    for (const s of audioSlots(m)) for (const f of s.files) expect(existsSync(`public/${m.base}${f}`), f).toBe(true);
  });

  it('catégories valides, valeurs par défaut par section', () => {
    for (const s of audioSlots(m)) expect(SOUND_CATEGORIES, s.key).toContain(s.category);
    const d = parseAudioManifest({ music: { a: {} }, sfx: { b: {} } });
    expect(d.music.a).toMatchObject({ category: 'music', pitch: 0, max: DEFAULT_MAX, source: '', loop: true });
    expect(d.sfx.b).toMatchObject({ category: 'sfx', pitch: 0.05, max: DEFAULT_MAX, source: '' });
    expect(d.mix).toMatchObject({ voice: 1, ui: 1, duck: -6 });
    expect(() => parseAudioManifest({ sfx: { b: { category: 'bruit' } } })).toThrow();
  });

  it('les combats et la boîte à musique sont des musiques, les cris des voix', () => {
    expect(m.music.combat_chip.category).toBe('music');
    expect(m.music.music_box.category).toBe('music');
    expect(m.sfx.cry_elf.category).toBe('voice');
    expect(m.sfx.cry_villain.category).toBe('voice');
  });

  it('un thème remplace un emplacement sans toucher aux autres', () => {
    const t = parseAudioManifest(raw, { music: { combat_metal: { files: ['noel/riff.mp3'] } } });
    expect(t.music.combat_metal.files).toEqual(['noel/riff.mp3']);
    expect(t.music.combat_metal.loop).toBe(true);
    expect(t.music.combat_chip.files).toEqual(m.music.combat_chip.files);
    expect(Object.keys(t.sfx)).toEqual(Object.keys(m.sfx));
  });
});

describe('mixage', () => {
  it('hasard du son : même seed, même suite ; valeurs dans [0, 1)', () => {
    const a = soundRng(42);
    const b = soundRng(42);
    const xs = Array.from({ length: 50 }, () => a());
    expect(xs).toEqual(Array.from({ length: 50 }, () => b()));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(soundRng(43)()).not.toBe(xs[0]);
  });

  it('variante : jamais deux fois la même de suite, toutes atteignables', () => {
    const r = soundRng(7);
    let last: number | undefined;
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const v = pickVariant(3, last, r());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(3);
      expect(v).not.toBe(last);
      seen.add(v);
      last = v;
    }
    expect(seen.size).toBe(3);
    expect(pickVariant(1, 0, 0.9)).toBe(0);
  });

  it('hauteur dans [1 - amplitude, 1 + amplitude]', () => {
    expect(pitchRate(0.06, 0)).toBeCloseTo(0.94);
    expect(pitchRate(0.06, 0.5)).toBeCloseTo(1);
    expect(pitchRate(0.06, 0.999999)).toBeCloseTo(1.06);
    expect(pitchRate(0, 0.3)).toBe(1);
  });

  it('limiteur : écart minimal, plafond par clé, groupe, plafond global', () => {
    const l = new VoiceLimiter();
    let id = 0;
    const play = (key: string, now: number, o = {}, len = 1) => {
      const evict = l.admit(key, now, o);
      if (evict) l.add(++id, key, now + len, (o as { priority?: boolean }).priority);
      return evict;
    };
    // Écart minimal.
    expect(play('hit', 0, { gap: 0.05 })).toEqual([]);
    expect(play('hit', 0.02, { gap: 0.05 })).toBeNull();
    // Plafond par clé (max 2) : la troisième est refusée tant que les deux premières jouent.
    expect(play('cheer', 0, { max: 2 })).toEqual([]);
    expect(play('cheer', 0.1, { max: 2 })).toEqual([]);
    expect(play('cheer', 0.2, { max: 2 })).toBeNull();
    expect(play('cheer', 1.05, { max: 2 })).toEqual([]);
    // Groupe : un cri toutes les 0,5 s, quel que soit le camp.
    expect(play('cry_elf', 2, { group: 'cry', groupGap: 0.5 }, 0.2)).toEqual([]);
    expect(play('cry_villain', 2.3, { group: 'cry', groupGap: 0.5 }, 0.2)).toBeNull();
    expect(play('cry_villain', 2.6, { group: 'cry', groupGap: 0.5 }, 0.2)).toEqual([]);
  });

  it('plafond global : 8 bruitages ; un son prioritaire coupe le plus vieux bruitage ordinaire', () => {
    const l = new VoiceLimiter();
    for (let i = 0; i < MAX_VOICES; i++) {
      expect(l.admit(`k${i}`, i * 0.01)).toEqual([]);
      l.add(i + 1, `k${i}`, 10);
    }
    expect(l.active(0.5)).toBe(MAX_VOICES);
    expect(l.admit('hit', 0.5)).toBeNull();
    expect(l.admit('announce', 0.5, { priority: true })).toEqual([1]);
    l.add(99, 'announce', 1, true);
    expect(l.active(0.6)).toBe(MAX_VOICES);
    // Les voix finies libèrent leur place.
    expect(l.active(10.5)).toBe(0);
    expect(l.admit('hit', 10.5)).toEqual([]);
  });
});
