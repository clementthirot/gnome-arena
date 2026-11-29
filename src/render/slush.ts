// Sol partagé entre neige propre (côté lutins, en bas) et neige sale (côté vilains, en haut).
//
// Purement visuel : la simulation ne lit jamais cette carte, les résultats des combats ne changent pas.
// Une grille de « saleté » (0 = propre, 1 = sale) couvre le terrain par cases de CELL px monde. Au départ, la frontière
// est une ligne irrégulière et un peu asymétrique qui passe par le rond central ; ensuite, à chaque pas de simulation,
// les vilains qui marchent salissent la neige sous leurs pieds et les lutins la nettoient. Chaque pixel compare la
// saleté de sa case à un seuil bruité : la frontière reste déchiquetée et une case à moitié sale se mouchette.
import type { FieldRect, Unit } from '../sim/types';

const CELL = 1;
/** Assombrissement du liseré de la neige sale. */
const EDGE = 0.8;

export interface SlushConfig {
  /** Côté qui salit (en haut au départ). */
  dirtyTeam: string;
  /** Décalage de la frontière (px monde, + = vers le bas) au bord gauche et au bord droit : l'asymétrie. */
  tilt: [number, number];
  /** Amplitude des vagues de la frontière (px monde). */
  wobble: number;
  /** Saleté déposée (ou retirée) par px parcouru, au centre de l'empreinte. */
  rate: number;
  /** Rayon de l'empreinte, en multiple du rayon de collision (hitbox) de l'unité. */
  radius: number;
}

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Bruit de valeur lissé (grain `scale` px), entre 0 et 1. */
function valueNoise(x: number, y: number, scale: number, seed: number): number {
  const gx = x / scale;
  const gy = y / scale;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, seed);
  const b = hash(x0 + 1, y0, seed);
  const c = hash(x0, y0 + 1, seed);
  const d = hash(x0 + 1, y0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Ordonnée (px monde, relative au terrain) de la frontière de départ à l'abscisse x. */
export function splitLine(x: number, field: FieldRect, cfg: SlushConfig): number {
  const t = x / field.width;
  const base = field.height / 2 + cfg.tilt[0] + (cfg.tilt[1] - cfg.tilt[0]) * t;
  // Vagues lentes + petites festons : déterministes, identiques d'un combat à l'autre.
  const waves = Math.sin(t * 7.1 + 0.6) * 0.55 + Math.sin(t * 15.3 + 2.1) * 0.3 + Math.sin(t * 31 + 4.4) * 0.15;
  const scallop = (valueNoise(x, 0, 5, 91) - 0.5) * 0.6;
  return base + (waves + scallop) * cfg.wobble;
}

export class SlushMap {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cols: number;
  private readonly rows: number;
  private readonly dirt: Float32Array;
  /** Seuil par pixel du terrain. */
  private readonly threshold: Float32Array;
  private readonly clean: Uint8ClampedArray;
  private readonly dirty: Uint8ClampedArray;
  private readonly out: ImageData;
  /** Rectangle de cases à recomposer (vide si minX > maxX). */
  private minX = 0;
  private minY = 0;
  private maxX: number;
  private maxY: number;

  constructor(
    private readonly field: FieldRect,
    cleanImage: CanvasImageSource,
    dirtyImage: CanvasImageSource,
    private readonly cfg: SlushConfig,
  ) {
    const w = field.width;
    const h = field.height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
    this.clean = this.paint(cleanImage);
    this.dirty = this.paint(dirtyImage);
    this.out = this.ctx.createImageData(w, h);
    this.cols = Math.ceil(w / CELL);
    this.rows = Math.ceil(h / CELL);
    this.maxX = this.cols - 1;
    this.maxY = this.rows - 1;
    this.dirt = new Float32Array(this.cols * this.rows);
    for (let cx = 0; cx < this.cols; cx++) {
      const line = splitLine(cx * CELL + CELL / 2, field, cfg);
      for (let cy = 0; cy < this.rows; cy++) {
        // Bande de 6 px en dégradé de part et d'autre de la ligne : le seuil bruité la déchiquette.
        const d = (line - (cy * CELL + CELL / 2)) / 2;
        this.dirt[cy * this.cols + cx] = Math.max(0, Math.min(1, 0.5 + d));
      }
    }
    this.threshold = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // Seuil presque constant : bords nets et ronds, à peine ondulés.
        this.threshold[y * w + x] = 0.42 + valueNoise(x, y, 6, 17) * 0.16;
      }
    }
    this.compose();
  }

  /** Remplit le terrain avec une tuile répétée et rend ses pixels. */
  private paint(image: CanvasImageSource): Uint8ClampedArray {
    const { width, height } = this.canvas;
    this.ctx.clearRect(0, 0, width, height);
    const pattern = this.ctx.createPattern(image, 'repeat');
    if (pattern) {
      this.ctx.fillStyle = pattern;
      this.ctx.fillRect(0, 0, width, height);
    }
    return this.ctx.getImageData(0, 0, width, height).data;
  }

  /**
   * Un pas de simulation : chaque unité vivante qui a bougé depuis `prev` laisse une empreinte le long de son pas.
   * Les vilains poussent la saleté vers 1, les lutins vers 0.
   */
  step(units: readonly Unit[], prev: readonly { x: number; y: number }[]): void {
    const { field, cfg } = this;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.state === 'dead' || u.z > 2) continue;
      const p = prev[i];
      if (!p) continue;
      const moved = Math.hypot(u.x - p.x, u.y - p.y);
      if (moved < 0.02 || moved > 12) continue; // immobile, ou téléporté (entrée en scène, saut)
      const target = u.team === cfg.dirtyTeam ? 1 : 0;
      // Cercle autour de l'unité, comme sa hitbox : plein au centre, bord adouci sur le dernier quart.
      const radius = u.radius * cfg.radius;
      const amount = Math.min(1, cfg.rate * moved);
      const fx = u.x - field.x;
      const fy = u.y - field.y;
      const x0 = Math.max(0, Math.floor((fx - radius) / CELL));
      const x1 = Math.min(this.cols - 1, Math.floor((fx + radius) / CELL));
      const y0 = Math.max(0, Math.floor((fy - radius) / CELL));
      const y1 = Math.min(this.rows - 1, Math.floor((fy + radius) / CELL));
      if (x0 > x1 || y0 > y1) continue;
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          const dx = cx * CELL + CELL / 2 - fx;
          const dy = cy * CELL + CELL / 2 - fy;
          const r = Math.sqrt(dx * dx + dy * dy) / radius;
          if (r >= 1) continue;
          const k = cy * this.cols + cx;
          const w = r < 0.75 ? 1 : (1 - r) * 4;
          this.dirt[k] += (target - this.dirt[k]) * amount * w;
        }
      }
      if (this.minX > this.maxX) {
        this.minX = x0;
        this.maxX = x1;
        this.minY = y0;
        this.maxY = y1;
      } else {
        this.minX = Math.min(this.minX, x0);
        this.maxX = Math.max(this.maxX, x1);
        this.minY = Math.min(this.minY, y0);
        this.maxY = Math.max(this.maxY, y1);
      }
    }
  }

  /** Recompose les pixels modifiés depuis le dernier appel ; vrai si le canvas a changé. */
  compose(): boolean {
    if (this.minX > this.maxX) return false;
    const w = this.canvas.width;
    const h = this.canvas.height;
    // Une marge d'un pixel : le liseré dépend des voisins.
    const px0 = Math.max(0, this.minX * CELL - 1);
    const py0 = Math.max(0, this.minY * CELL - 1);
    const px1 = Math.min(w, (this.maxX + 1) * CELL + 1);
    const py1 = Math.min(h, (this.maxY + 1) * CELL + 1);
    const out = this.out.data;
    const isDirty = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return true;
      return this.dirt[Math.floor(y / CELL) * this.cols + Math.floor(x / CELL)] > this.threshold[y * w + x];
    };
    for (let y = py0; y < py1; y++) {
      for (let x = px0; x < px1; x++) {
        const p = y * w + x;
        const o = p * 4;
        if (!isDirty(x, y)) {
          out[o] = this.clean[o];
          out[o + 1] = this.clean[o + 1];
          out[o + 2] = this.clean[o + 2];
          out[o + 3] = this.clean[o + 3];
          continue;
        }
        // Liseré de gadoue plus sombre au bord de la neige sale : la frontière et les traces ressortent sur le blanc.
        const edge = !isDirty(x - 1, y) || !isDirty(x + 1, y) || !isDirty(x, y - 1) || !isDirty(x, y + 1);
        const k = edge ? EDGE : 1;
        out[o] = this.dirty[o] * k;
        out[o + 1] = this.dirty[o + 1] * k;
        out[o + 2] = this.dirty[o + 2] * k;
        out[o + 3] = this.dirty[o + 3];
      }
    }
    this.ctx.putImageData(this.out, 0, 0, px0, py0, px1 - px0, py1 - py0);
    this.minX = 1;
    this.maxX = 0;
    return true;
  }

  /** Part du terrain salie (0-1), pour les tests et le réglage. */
  dirtShare(): number {
    let s = 0;
    for (const d of this.dirt) s += d;
    return s / this.dirt.length;
  }
}

/** Couleur et opacité des lignes du terrain, à demi effacées par la neige (lisibles sur le blanc comme sur la gadoue). */
export const RUGBY_LINE = 0xa8c4dc;
export const RUGBY_ALPHA = 0.5;

/**
 * Lignes d'un terrain de rugby à la verticale (en-buts en haut et en bas), aux proportions d'un vrai terrain ramenées
 * à la longueur du terrain : 120 m = en-buts de 10 m + 100 m de jeu. Poteaux en H rayés sucre d'orge sur les lignes d'essai.
 */
export function drawRugbyLines(g: Phaser.GameObjects.Graphics, field: FieldRect, scale: number): void {
  const m = field.height / 120;
  const left = field.x + 3;
  const right = field.x + field.width - 3;
  const top = field.y + 3;
  const bottom = field.y + field.height - 3;
  const midX = field.x + field.width / 2;
  const S = scale;
  const hline = (y: number, dash = 0) => {
    if (!dash) {
      g.fillRect(left * S, Math.round(y) * S, (right - left) * S, S);
      return;
    }
    for (let x = left; x < right; x += dash * 2) g.fillRect(x * S, Math.round(y) * S, Math.min(dash, right - x) * S, S);
  };
  const vline = (x: number, y0: number, y1: number, dash = 0) => {
    if (!dash) {
      g.fillRect(Math.round(x) * S, y0 * S, S, (y1 - y0) * S);
      return;
    }
    for (let y = y0; y < y1; y += dash * 2) g.fillRect(Math.round(x) * S, y * S, S, Math.min(dash, y1 - y) * S);
  };
  g.fillStyle(RUGBY_LINE, RUGBY_ALPHA);
  // Lignes de touche et de ballon mort.
  vline(left, top, bottom);
  vline(right - 1, top, bottom);
  hline(top);
  hline(bottom - 1);
  for (const [end, dir] of [
    [field.y, 1],
    [field.y + field.height, -1],
  ] as const) {
    hline(end + dir * 10 * m); // ligne d'essai
    hline(end + dir * 15 * m, 4); // 5 m
    hline(end + dir * 32 * m); // 22 m
  }
  const mid = field.y + field.height / 2;
  hline(mid); // ligne médiane
  hline(mid - 10 * m, 4); // 10 m
  hline(mid + 10 * m, 4);
  // 5 m et 15 m des touches, en pointillés, entre les lignes d'essai.
  const y0 = field.y + 10 * m;
  const y1 = field.y + field.height - 10 * m;
  for (const off of [5, 15]) {
    vline(left + off * m, y0, y1, 4);
    vline(right - 1 - off * m, y0, y1, 4);
  }
  // Poteaux : deux montants (vus de dessus) et la barre, rayés rouge et blanc.
  const half = 2.8 * m;
  for (const y of [field.y + 10 * m, field.y + field.height - 10 * m]) {
    const yy = Math.round(y);
    for (let x = Math.round(midX - half); x <= Math.round(midX + half); x++) {
      g.fillStyle(Math.floor(x / 2) % 2 ? 0xd8282e : 0xf6f0e8, 1).fillRect(x * S, yy * S, S, S);
    }
    for (const px of [Math.round(midX - half) - 1, Math.round(midX + half)]) {
      g.fillStyle(0x5e3016, 1).fillRect(px * S, (yy - 1) * S, 2 * S, 3 * S);
      g.fillStyle(0xd8282e, 1).fillRect(px * S, (yy - 1) * S, 2 * S, 2 * S);
      g.fillStyle(0xf6f0e8, 1).fillRect(px * S, (yy - 1) * S, S, S);
    }
  }
}
