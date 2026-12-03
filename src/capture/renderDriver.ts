// Pilote du rendu hors écran (?render=1) : la page n'avance que sur ordre du script de rendu (scripts/render.ts),
// une image à la fois, à pas fixe. Le son est calculé hors ligne au même rythme (contexte audio hors ligne arrêté à
// chaque image) : aucun son ne passe par la carte son, et il reste calé à l'image près sur l'action.
import type Phaser from 'phaser';
import { sound } from '../render/audio';
import type { ArenaParams } from '../render/scenes/ArenaScene';
import { advance, realSetTimeout, virtualNow } from './virtualTime';

export const RENDER_FPS = 30;
const FRAME_MS = 1000 / RENDER_FPS;

export interface RenderInfo {
  seed: string;
  day?: number;
  round?: number;
  episode?: number;
}

/** Commandes exposées au script de rendu (window.__render). */
export interface RenderApi {
  /** Se résout quand la première image (scène de combat) est dessinée ; rend la description de l'épisode. */
  ready: Promise<RenderInfo>;
  /** Image courante : PNG en base64 (sans l'en-tête data:). */
  frame(): string;
  /** Avance d'une image ; true quand l'épisode est terminé (cette image ne fait plus partie de la vidéo). */
  step(): Promise<boolean>;
  /** Termine le son : piste WAV 16 bits en base64, coupée à `frames` images, et journal des sons joués. */
  audio(frames: number): Promise<{ wav: string; log: { t: number; kind: string }[] }>;
  /** Erreur de la page (paramètre invalide, exception du jeu), pour l'afficher dans le terminal. */
  error?: string;
}

export function installRenderDriver(game: Phaser.Game, arena: ArenaParams): void {
  let arenaReady = false;
  let finished = false;
  let frame = 0;
  game.events.once('arena-ready', () => (arenaReady = true));
  game.events.once('episode-finished', () => (finished = true));

  /** Un pas du jeu à l'heure virtuelle courante. */
  const tick = (delta: number) => {
    const loop = game.loop as unknown as { time: number; now: number; delta: number; rawDelta: number; frame: number };
    loop.time = loop.now = virtualNow();
    loop.delta = loop.rawDelta = delta;
    loop.frame++;
    game.step(virtualNow(), delta);
  };

  const ready = (async () => {
    // Démarrage (textures, scènes) : le jeu avance sans que le temps passe, en laissant le navigateur charger.
    const deadline = 2000;
    for (let i = 0; !arenaReady; i++) {
      if (i > deadline) throw new Error("la scène de combat n'a pas démarré");
      await new Promise((r) => realSetTimeout(r, i < 50 ? 0 : 20));
      if ((game as unknown as { isRunning: boolean }).isRunning) tick(0);
    }
    const r = arena.episode?.round;
    return { seed: arena.seed, day: r?.day, round: r?.round, episode: arena.episode?.number };
  })();

  const api: RenderApi = {
    ready,
    frame: () => game.canvas.toDataURL('image/png').slice('data:image/png;base64,'.length),
    async step() {
      if (finished) return true;
      frame++;
      // Son jusqu'à cette image, puis minuteries de la page, puis le jeu (logique et dessin).
      await sound.renderTo(frame / RENDER_FPS);
      advance(FRAME_MS);
      tick(FRAME_MS);
      return finished;
    },
    async audio(frames) {
      const buffer = await sound.finishRender();
      if (!buffer) throw new Error('pas de contexte audio hors ligne');
      return { wav: wavBase64(buffer, Math.round((frames / RENDER_FPS) * buffer.sampleRate)), log: sound.log };
    },
  };
  ready.catch((e) => (api.error = (e as Error).message));
  (window as unknown as { __render: RenderApi }).__render = api;
}

/** WAV PCM 16 bits stéréo des `length` premiers échantillons, en base64. */
function wavBase64(buffer: AudioBuffer, length: number): string {
  const n = Math.min(length, buffer.length);
  const channels = Math.min(2, buffer.numberOfChannels);
  const bytes = new Uint8Array(44 + n * channels * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((ch, i) => view.setUint8(at + i, ch.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + n * channels * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, n * channels * 2, true);
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));
  let at = 44;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < channels; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      view.setInt16(at, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      at += 2;
    }
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}
