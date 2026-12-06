/**
 * Musiques de Clément : chaque fichier déposé dans scripts/audio/sources/ sous un nom connu (MUSICS ci-dessous)
 * est préparé comme la première musique de combat (« christmas arena », 01/12/2026) puis branché dans
 * src/render/audio.manifest.json :
 *   - stéréo, 44,1 kHz, MP3 CBR 160 kb/s sans métadonnées ;
 *   - silence de tête et de queue coupé (seuil −50 dB), fondus très courts pour éviter le clic de boucle ;
 *   - sonie intégrée ramenée à −18,7 LUFS par un gain linéaire (mesure loudnorm), crête vraie ≤ −2 dBTP :
 *     même niveau que la première musique, donc l'équilibre du mix (docs/audio.md, Mixage) ne bouge pas.
 *
 *   npm run audio:music               # toutes les musiques présentes dans sources/
 *   npm run audio:music -- musique-victoire-lutins   # seulement celle-ci
 *
 * Extensions acceptées pour la source : .mp3, .wav, .ogg, .m4a, .flac.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { FFMPEG, SAMPLE_RATE } from './convert';
import { PUBLIC_AUDIO, ROOT } from './library';

const SOURCES = join(ROOT, 'scripts/audio/sources');
const MANIFEST = join(ROOT, 'src/render/audio.manifest.json');
const EXTENSIONS = ['.mp3', '.wav', '.ogg', '.m4a', '.flac'];
const TARGET_LUFS = -18.7;
const TRUE_PEAK = -2;

interface MusicSpec {
  /** Fichier produit, relatif à public/audio/. */
  out: string;
  /** Emplacements du manifeste qui jouent ce fichier. */
  slots: string[];
  source: string;
}

/** Nom de la source (sans extension) → fichier produit et emplacements. */
export const MUSICS: Record<string, MusicSpec> = {
  'musique-combat': {
    out: 'music/combat_fond.mp3',
    slots: ['combat_chip', 'combat_metal'],
    source: 'Composée et fournie par Clément (03/12/2026, « music fond 2 »), droits du projet. Normalisée −18,7 LUFS, silences de tête et de queue coupés (npm run audio:music).',
  },
  'musique-victoire-lutins': {
    out: 'music/victoire_lutins.mp3',
    slots: ['victory_gnomes'],
    source: 'Composée et fournie par Clément (03/12/2026, « victory theme lutin »), droits du projet. Normalisée −18,7 LUFS, silences de tête et de queue coupés (npm run audio:music).',
  },
  'musique-victoire-vilains': {
    out: 'music/victoire_vilains.mp3',
    slots: ['victory_goblins'],
    source: 'Composée et fournie par Clément (03/12/2026, « victory theme vilain »), droits du projet. Normalisée −18,7 LUFS, silences de tête et de queue coupés (npm run audio:music).',
  },
  'triple-t-theme': {
    out: 'music/triple_t_theme.mp3',
    slots: ['hero_theme_triple_t'],
    source: 'Fourni par Clément (06/12/2026, thème de Triple T, instrumental), droits du projet. Normalisé −18,7 LUFS, silences de tête (0,33 s) et de queue coupés (npm run audio:music).',
  },
};

function ffmpeg(args: string[]): string {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`ffmpeg introuvable (${FFMPEG}) : ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg a échoué : ${r.stderr.slice(-1500)}`);
  return r.stderr;
}

/** Coupe du silence aux deux bouts (inversion pour la queue), à 44,1 kHz stéréo. */
const TRIM =
  `aresample=${SAMPLE_RATE},aformat=channel_layouts=stereo,` +
  'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02,' +
  'areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.02,areverse';

function prepare(name: string, spec: MusicSpec, input: string): void {
  // Passe 1 : mesure après coupe du silence.
  const log = ffmpeg(['-i', input, '-af', `${TRIM},loudnorm=I=${TARGET_LUFS}:TP=${TRUE_PEAK}:LRA=20:print_format=json`, '-f', 'null', '-']);
  const json = JSON.parse(log.slice(log.lastIndexOf('{'), log.lastIndexOf('}') + 1)) as Record<string, string>;
  const duration = Number(/Duration: (\d+):(\d+):([\d.]+)/.exec(log)?.slice(1).reduce((t, v) => t * 60 + Number(v), 0) ?? 0);
  const fade = `afade=t=in:d=0.01,areverse,afade=t=in:d=0.04,areverse`;
  // Gain linéaire (la dynamique du morceau est gardée), plafonné pour que la crête vraie reste sous TRUE_PEAK.
  // L'encodage MP3 (passe-bas vers 16-17 kHz) enlève un peu de sonie aux morceaux brillants : on mesure le résultat
  // et on corrige une fois.
  const out = join(PUBLIC_AUDIO, spec.out);
  mkdirSync(dirname(out), { recursive: true });
  const encode = (gain: number) =>
    ffmpeg(['-y', '-i', input, '-map', '0:a:0', '-af', `${TRIM},${fade},volume=${gain.toFixed(2)}dB,aresample=${SAMPLE_RATE}`, '-ar', String(SAMPLE_RATE), '-ac', '2', '-b:a', '160k', '-map_metadata', '-1', '-id3v2_version', '0', '-write_xing', '0', out]);
  const measure = () => {
    const check = ffmpeg(['-i', out, '-af', 'ebur128=peak=true', '-f', 'null', '-']);
    const summary = check.slice(check.lastIndexOf('Summary'));
    return { lufs: Number(/I:\s+(-?[\d.]+) LUFS/.exec(summary)?.[1]), peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(summary)?.[1]) };
  };
  const cap = TRUE_PEAK - Number(json.input_tp);
  let gain = Math.min(TARGET_LUFS - Number(json.input_i), cap);
  encode(gain);
  let { lufs, peak } = measure();
  if (Math.abs(lufs - TARGET_LUFS) > 0.15 && gain < cap) {
    gain = Math.min(gain + TARGET_LUFS - lufs, cap);
    encode(gain);
    ({ lufs, peak } = measure());
  }
  console.log(`${name} : ${relative(ROOT, input)} (${duration.toFixed(1)} s, ${json.input_i} LUFS) → public/audio/${spec.out} (${lufs} LUFS, crête ${peak} dBTP, gain ${gain.toFixed(2)} dB)`);
}

function main(): void {
  const only = new Set(process.argv.slice(2));
  const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as { music: Record<string, { files: string[]; source?: string }> };
  let done = 0;
  for (const [name, spec] of Object.entries(MUSICS)) {
    if (only.size && !only.has(name) && !only.has(name.replace('musique-', ''))) continue;
    const input = EXTENSIONS.map((e) => join(SOURCES, name + e)).find(existsSync);
    if (!input) {
      if (only.size) console.error(`${name} : aucune source dans scripts/audio/sources/ (${EXTENSIONS.map((e) => name + e).join(', ')})`);
      continue;
    }
    prepare(name, spec, input);
    for (const slot of spec.slots) {
      const m = manifest.music[slot];
      if (!m) throw new Error(`audio.manifest.json : emplacement music.${slot} introuvable`);
      m.files = [spec.out];
      m.source = spec.source;
    }
    done++;
  }
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2) + '\n');
  if (!done) console.log(`Aucune musique à préparer : déposer ${Object.keys(MUSICS).map((n) => n + '.mp3').join(' ou ')} dans scripts/audio/sources/.`);
}

main();
