// Manifeste audio : un emplacement pour chaque son du jeu, des fichiers qui existent, une surcharge par thème.
import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import raw from '../src/render/audio.manifest.json';
import { audioSlots, parseAudioManifest } from '../src/render/audioManifest';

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

  it('chaque fichier déclaré existe dans public/', () => {
    for (const s of audioSlots(m)) for (const f of s.files) expect(existsSync(`public/${m.base}${f}`), f).toBe(true);
  });

  it('un thème remplace un emplacement sans toucher aux autres', () => {
    const t = parseAudioManifest(raw, { music: { combat_metal: { files: ['noel/riff.mp3'] } } });
    expect(t.music.combat_metal.files).toEqual(['noel/riff.mp3']);
    expect(t.music.combat_metal.loop).toBe(true);
    expect(t.music.combat_chip.files).toEqual([]);
    expect(Object.keys(t.sfx)).toEqual(Object.keys(m.sfx));
  });
});
