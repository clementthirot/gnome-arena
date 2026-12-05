// Rendu automatique des vidéos d'une journée, son compris, sans fenêtre ni clic :
//
//   npm run render -- --arc arc1 --day 3            les 5 manches de la journée 3 (épisodes figés par « episode plan »)
//   npm run render -- --day 3 --manche 2            ne refait que la manche 2 (le reste du dossier est gardé)
//   npm run render -- --day 3 --figer               fige d'abord la journée si elle ne l'est pas (= npm run episode -- plan)
//   options : --out out (dossier de sortie), --jobs 2 (vidéos rendues en parallèle), --crf 20 et --maxrate 8M (H.264),
//             --sans-affiche (pas d'affiche de couverture)
//
// Fonctionnement : un serveur Vite local sert le jeu ; Chromium sans fenêtre (Playwright) ouvre chaque manche avec
// ?render=1. La page n'avance que sur ordre : une image toutes les 1/30 s de temps de jeu, quelle que soit la vitesse de
// la machine (src/capture/virtualTime.ts, renderDriver.ts). Chaque image part directement à ffmpeg (aucun PNG sur le
// disque). Le son est calculé hors ligne au même rythme puis collé à la vidéo : rien ne passe par la carte son.
//
// Sorties, dans out/<arc>-jourDD/ : jourDD-mancheN.mp4 (1080 x 1920, 30 i/s, H.264 yuv420p, AAC 48 kHz, faststart),
// publication.json (une entrée par vidéo, textes remplis depuis src/data/publication.json, url vide), descriptions.txt
// jourDD-mancheN-affiche.png (affiche de couverture 1080 x 1920 faite par affiche.html, champ cover de publication.json)
// et <arc>-jourDD.zip (vidéos, affiches et les deux fichiers de texte).
//
// Une fois : npx playwright install chromium (ffmpeg est fourni par la dépendance ffmpeg-static).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { loadGameData } from '../src/data';
import { dayEpisodes, dayOf, parseArc, roundOf, type Arc } from '../src/data/arc';
import type { TeamId } from '../src/data/schema';
import { descriptionsText, publicationEntries, type PublicationEntry, type RenderedVideo } from '../src/regie/publication';
import { writeZip } from './lib/zip';

const ROOT = resolve(import.meta.dirname, '..');
const ARCS_DIR = join(ROOT, 'src/data/arcs');
const FPS = 30;
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  const value = i >= 0 ? args[i + 1] : undefined;
  return value === undefined || value.startsWith('--') ? undefined : value;
};
const pad = (n: number) => String(n).padStart(2, '0');
const data = loadGameData();

function loadArc(): Arc {
  const arcs = readdirSync(ARCS_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => parseArc(JSON.parse(readFileSync(join(ARCS_DIR, f), 'utf8')), data));
  const wanted = opt('arc');
  if (wanted) {
    const arc = arcs.find((a) => a.id === wanted);
    if (!arc) throw new Error(`arc introuvable : ${wanted} (connus : ${arcs.map((a) => a.id).join(', ')})`);
    return arc;
  }
  const open = arcs.filter((a) => a.status === 'open');
  if (open.length !== 1) throw new Error('préciser --arc (aucun ou plusieurs arcs ouverts)');
  return open[0];
}

function teamNames(arc: Arc): Record<TeamId, string> {
  const path = arc.theme && join(ROOT, `src/render/themes/${arc.theme}.json`);
  const teams = path && existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as { teams?: Partial<Record<TeamId, { label?: string }>> }).teams : undefined;
  const cap = (x: string) => x.charAt(0) + x.slice(1).toLowerCase();
  return { gnomes: cap(teams?.gnomes?.label ?? 'GNOMES'), goblins: cap(teams?.goblins?.label ?? 'GOBELINS') };
}

/** ffmpeg : variable FFMPEG, sinon celui de ffmpeg-static, sinon celui du système. */
function ffmpegPath(): string {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  try {
    const p = createRequire(import.meta.url)('ffmpeg-static') as string | null;
    if (p && existsSync(p)) return p;
  } catch {
    /* pas installé */
  }
  return 'ffmpeg';
}

type Chromium = typeof import('playwright').chromium;
async function loadChromium(): Promise<Chromium> {
  try {
    return (await import('playwright')).chromium;
  } catch {
    throw new Error('Playwright manque : npm install, puis npx playwright install chromium');
  }
}

/** Lance ffmpeg ; se résout à sa sortie (erreur avec la fin de son journal si le code n'est pas 0). */
function ffmpeg(argv: string[], stdin = false) {
  const proc = spawn(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...argv], { stdio: [stdin ? 'pipe' : 'ignore', 'ignore', 'pipe'] });
  let log = '';
  proc.stderr!.on('data', (d) => (log = (log + d).slice(-4000)));
  const done = new Promise<void>((ok, ko) => {
    proc.on('error', (e) => ko(new Error(`ffmpeg introuvable (${e.message}) : npm install, ou variable FFMPEG`)));
    proc.on('close', (code) => (code === 0 ? ok() : ko(new Error(`ffmpeg a échoué (${code}) :\n${log}`))));
  });
  return { proc, done };
}

/** Écrit dans l'entrée de ffmpeg en respectant sa cadence. */
function write(proc: ReturnType<typeof spawn>, chunk: Buffer): Promise<void> {
  return new Promise((ok, ko) => {
    if (proc.stdin!.write(chunk, (e) => e && ko(e))) ok();
    else proc.stdin!.once('drain', ok);
  });
}

/** Durée d'une vidéo déjà rendue (lue par ffmpeg). */
async function probeDuration(file: string): Promise<number> {
  const proc = spawn(ffmpegPath(), ['-hide_banner', '-i', file], { stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  proc.stderr!.on('data', (d) => (log += d));
  await new Promise((r) => proc.on('close', r));
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(log);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

/** Nombre d'images d'une vidéo (une ligne par paquet vidéo, sans décoder). */
async function countFrames(file: string): Promise<number> {
  const proc = spawn(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'framecrc', '-'], { stdio: ['ignore', 'pipe', 'ignore'] });
  let lines = 0;
  let rest = '';
  proc.stdout!.on('data', (d) => {
    const parts = (rest + d).split('\n');
    rest = parts.pop() ?? '';
    lines += parts.filter((l) => l && !l.startsWith('#')).length;
  });
  await new Promise((r) => proc.on('close', r));
  return lines;
}

interface Job {
  number: number;
  file: string;
}

interface Encoding {
  crf: string;
  maxrate: string;
}

async function renderEpisode(browser: Awaited<ReturnType<Chromium['launch']>>, base: string, arc: Arc, job: Job, encoding: Encoding): Promise<RenderedVideo> {
  const label = `manche ${roundOf(job.number)}`;
  const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
  const warnings: string[] = [];
  page.on('console', (m) => {
    const t = m.text();
    if (/ne se rejoue plus|\[son\]|\[rendu\]/.test(t) || m.type() === 'error') warnings.push(t);
  });
  page.on('pageerror', (e) => warnings.push(e.message));
  const tmpVideo = `${job.file}.video.mp4`;
  const tmpAudio = `${job.file}.wav`;
  try {
    await page.goto(`${base}?arc=${encodeURIComponent(arc.id)}&ep=${job.number}&render=1&scrub=0`);
    // Pas de waitForFunction : ses minuteries passent par l'horloge de la page, figée pendant le rendu.
    const start = Date.now();
    while (!(await page.evaluate(() => !!(window as unknown as { __render?: unknown }).__render))) {
      const failed = await page.evaluate(() => document.body.innerText.match(/✗.*/)?.[0]);
      if (failed) throw new Error(failed);
      if (Date.now() - start > 120_000) throw new Error('la page de rendu ne répond pas');
      await new Promise((r) => setTimeout(r, 200));
    }
    await page.evaluate(() => (window as unknown as { __render: { ready: Promise<unknown> } }).__render.ready);
    for (const w of warnings.filter((w) => w.includes('ne se rejoue plus'))) console.warn(`  ⚠ ${label} : ${w}`);

    const enc = ffmpeg(['-f', 'image2pipe', '-c:v', 'png', '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-tune', 'animation', '-crf', encoding.crf, '-maxrate', encoding.maxrate, '-bufsize', `${2 * parseFloat(encoding.maxrate)}M`, '-pix_fmt', 'yuv420p', '-r', String(FPS), tmpVideo], true);
    let frames = 0;
    let lastLog = Date.now();
    const t0 = Date.now();
    for (;;) {
      const [png, done] = await page.evaluate(async () => {
        const r = (window as unknown as { __render: { frame(): string; step(): Promise<boolean> } }).__render;
        const f = r.frame();
        return [f, await r.step()] as const;
      });
      await write(enc.proc, Buffer.from(png, 'base64'));
      frames++;
      if (done) break;
      if (frames > FPS * 600) throw new Error("plus de 10 minutes de vidéo : l'épisode ne se termine pas");
      if (Date.now() - lastLog > 15_000) {
        lastLog = Date.now();
        console.log(`  ${label} : ${(frames / FPS).toFixed(0)} s rendues (${((Date.now() - t0) / frames).toFixed(0)} ms par image)`);
      }
    }
    enc.proc.stdin!.end();
    await enc.done;

    const audio = await page.evaluate(
      (n) => (window as unknown as { __render: { audio(n: number): Promise<{ wav: string; log: { t: number; kind: string }[] }> } }).__render.audio(n),
      frames,
    );
    writeFileSync(tmpAudio, Buffer.from(audio.wav, 'base64'));
    await ffmpeg(['-i', tmpVideo, '-i', tmpAudio, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', job.file]).done;
    const counted = await countFrames(job.file);
    if (counted !== frames) throw new Error(`${label} : ${frames} images rendues mais ${counted} dans la vidéo`);
    for (const w of warnings.filter((w) => !w.includes('ne se rejoue plus'))) console.warn(`  ⚠ ${label} : ${w.slice(0, 200)}`);
    const duration = frames / FPS;
    console.log(`  ✓ ${label} : ${duration.toFixed(2)} s, ${frames} images, ${audio.log.length} sons, en ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    return { number: job.number, file: job.file, duration };
  } finally {
    rmSync(tmpVideo, { force: true });
    rmSync(tmpAudio, { force: true });
    await page.close();
  }
}

/**
 * Affiches de couverture (affiche.html?export=1) : une par vidéo, à côté d'elle (jourDD-mancheN-affiche.png).
 * Héros du pouvoir du jour en vedette, accroche de src/data/affiche.json. Un échec n'arrête pas le rendu.
 */
async function renderPosters(browser: Awaited<ReturnType<Chromium['launch']>>, base: string, arc: Arc, day: number, numbers: number[], fileOf: (n: number) => string): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 540, height: 960 } });
  try {
    for (const n of numbers) {
      const file = fileOf(n).replace(/\.mp4$/, '-affiche.png');
      try {
        await page.goto(`${base}affiche.html?export=1&arc=${encodeURIComponent(arc.id)}&day=${day}&manche=${roundOf(n)}`);
        await page.waitForFunction(() => (window as { __poster?: { done: boolean } }).__poster?.done, null, { timeout: 60_000 });
        const res = await page.evaluate(() => (window as { __poster?: { error?: string; png?: string } }).__poster!);
        if (res.error || !res.png) throw new Error(res.error ?? 'image vide');
        writeFileSync(file, Buffer.from(res.png.split(',')[1], 'base64'));
        console.log(`  ✓ affiche manche ${roundOf(n)}`);
      } catch (e) {
        console.warn(`  ⚠ affiche manche ${roundOf(n)} non faite : ${(e as Error).message}`);
      }
    }
  } finally {
    await page.close();
  }
}

/** Journées figées de l'arc, en clair (« 1, 2 »). */
const frozenDays = (arc: Arc) => [...new Set(arc.episodes.map((e) => dayOf(e.number)))].join(', ') || 'aucune';

/** --figer : fige la prochaine journée comme « npm run episode -- plan » (scout, puis gel vérifié). */
async function planNextDay(arcId: string): Promise<void> {
  console.log('Journée pas encore figée : npm run episode -- plan (--figer)…');
  const cli = join(ROOT, 'node_modules/tsx/dist/cli.mjs');
  const proc = spawn(process.execPath, [cli, join(ROOT, 'scripts/episode.ts'), 'plan', '--arc', arcId], { cwd: ROOT, stdio: 'inherit' });
  const code = await new Promise<number | null>((r) => proc.on('close', r));
  if (code !== 0) throw new Error('le gel de la journée a échoué (voir ci-dessus : vote de la veille à valider ?)');
}

async function main() {
  let arc = loadArc();
  const next = dayOf(arc.episodes.length + 1);
  const wanted = opt('day') ? Number(opt('day')) : undefined;
  const target = wanted ?? (arc.episodes.length ? dayOf(arc.episodes.at(-1)!.number) : next);
  if (args.includes('--figer') && !dayEpisodes(arc, target).length) {
    if (target !== next) throw new Error(`--figer ne peut figer que la prochaine journée (jour ${next}), pas le jour ${target}`);
    await planNextDay(arc.id);
    arc = loadArc();
  }
  if (!arc.episodes.length) throw new Error(`aucun épisode figé dans ${arc.id} : npm run episode -- plan, ou ajouter --figer`);
  const day = target;
  const episodes = dayEpisodes(arc, day);
  if (!episodes.length)
    throw new Error(
      `journée ${day} : aucun épisode figé (journées figées dans ${arc.id} : ${frozenDays(arc)}).\n` +
        (day === next
          ? `  Figer d'abord : régie, onglet Publication, « Composer la journée » puis « Figer la journée » (valider avant le vote de la veille s'il est demandé),\n  ou en une commande : npm run render -- --arc ${arc.id} --day ${day} --figer`
          : `  La prochaine journée à figer est le jour ${next}.`),
    );
  const only = opt('manche') ? Number(opt('manche')) : undefined;
  if (only !== undefined && !episodes.some((e) => roundOf(e.number) === only)) throw new Error(`journée ${day} : pas de manche ${only} figée`);
  const dir = resolve(ROOT, opt('out') ?? 'out', `${arc.id}-jour${pad(day)}`);
  mkdirSync(dir, { recursive: true });
  const fileOf = (n: number) => join(dir, `jour${pad(day)}-manche${roundOf(n)}.mp4`);
  const jobs = episodes.filter((e) => only === undefined || roundOf(e.number) === only).map((e) => ({ number: e.number, file: fileOf(e.number) }));
  const parallel = Math.max(1, Math.min(jobs.length, Number(opt('jobs') ?? Math.min(2, Math.max(1, Math.floor(cpus().length / 4))))));
  // Débit plafonné : une manche de 80 s fait environ 80 Mo (sous le seuil où Google Drive refuse le lien direct).
  const encoding = { crf: opt('crf') ?? '20', maxrate: opt('maxrate') ?? '8M' };

  console.log(`${arc.title} — journée ${day} : ${jobs.length} vidéo(s) vers ${dir} (${parallel} en parallèle)`);
  const server = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.ts'), server: { port: 5180, strictPort: false, hmr: false }, logLevel: 'error' });
  await server.listen();
  const base = server.resolvedUrls?.local[0] ?? 'http://localhost:5180/';
  const chromium = await loadChromium();
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  const rendered: RenderedVideo[] = [];
  try {
    const queue = [...jobs];
    await Promise.all(
      Array.from({ length: parallel }, async () => {
        for (let job = queue.shift(); job; job = queue.shift()) rendered.push(await renderEpisode(browser, base, arc, job, encoding));
      }),
    );
    if (!args.includes('--sans-affiche')) await renderPosters(browser, base, arc, day, jobs.map((j) => j.number), fileOf);
  } finally {
    await browser.close();
    await server.close();
  }

  // Manifeste : toutes les vidéos présentes de la journée (celles rendues avant, avec --manche, sont gardées).
  const previous: PublicationEntry[] = existsSync(join(dir, 'publication.json')) ? JSON.parse(readFileSync(join(dir, 'publication.json'), 'utf8')).videos ?? [] : [];
  const videos: RenderedVideo[] = [];
  for (const e of episodes) {
    const file = fileOf(e.number);
    const fresh = rendered.find((r) => r.number === e.number);
    if (fresh) videos.push(fresh);
    else if (existsSync(file)) videos.push({ number: e.number, file, duration: previous.find((p) => p.episode === e.number)?.duration ?? (await probeDuration(file)) });
  }
  const coverOf = (file: string) => file.replace(/\.mp4$/, '-affiche.png');
  const entries = publicationEntries(arc, videos.map((v) => ({ ...v, file: v.file.slice(dir.length + 1) })), data, teamNames(arc)).map((e) =>
    existsSync(join(dir, coverOf(e.file))) ? { ...e, cover: coverOf(e.file) } : e,
  );
  writeFileSync(join(dir, 'publication.json'), JSON.stringify({ arc: arc.id, title: arc.title, day, voteClose: arc.publishing.voteClose, videos: entries }, null, 2) + '\n');
  writeFileSync(join(dir, 'descriptions.txt'), descriptionsText(entries));
  const zip = join(dir, `${arc.id}-jour${pad(day)}.zip`);
  const covers = videos.map((v) => coverOf(v.file)).filter((f) => existsSync(f));
  writeZip(zip, [...videos.map((v) => v.file), ...covers, join(dir, 'publication.json'), join(dir, 'descriptions.txt')]);
  console.log(`\nTerminé : ${zip}`);
}

main().catch((e) => {
  console.error(`✗ ${(e as Error).message}`);
  process.exit(1);
});
