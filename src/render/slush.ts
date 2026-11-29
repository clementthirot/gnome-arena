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
const EDGE = 0.94;
/** Teinte des bandes sombres de la tonte. */
const STRIPE = 0.94;

export interface SlushConfig {
  /** Côté qui salit (en haut au départ). */
  dirtyTeam: string;
  /** Décalage de la frontière (px monde, + = vers le bas) au bord gauche et au bord droit : l'asymétrie. */
  tilt: [number, number];
  /** Amplitude des vagues de la frontière (px monde). */
  wobble: number;
  /** Saleté déposée (ou retirée) par px parcouru, au centre de l'empreinte. */
  rate: number;
  /** Nombre de bandes de tonte sur la longueur du terrain (0 = aucune). */
  stripes: number;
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
        // Seuil bruité à deux échelles : bords ondulés, traces irrégulières sans moucheture.
        this.threshold[y * w + x] = 0.3 + valueNoise(x, y, 5, 17) * 0.3 + valueNoise(x, y, 2, 23) * 0.1;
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
    const data = this.ctx.getImageData(0, 0, width, height).data;
    // Bandes de tonte façon terrain de foot : une bande sur deux un peu plus sombre.
    const bands = this.cfg.stripes;
    if (bands > 0) {
      for (let y = 0; y < height; y++) {
        if (Math.floor((y / height) * bands) % 2 === 0) continue;
        for (let o = y * width * 4, end = o + width * 4; o < end; o += 4) {
          data[o] *= STRIPE;
          data[o + 1] *= STRIPE;
          data[o + 2] *= STRIPE;
        }
      }
    }
    return data;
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
          // Bord du cercle cabossé (bruit fixe sur le sol) : les traces ne sont pas des tubes réguliers.
          const r = Math.sqrt(dx * dx + dy * dy) / (radius * (0.7 + 0.6 * valueNoise(cx, cy, 4, 41)));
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

/** Couleur et opacité des lignes du terrain, à demi effacées par la neige (lisibles sur le blanc comme sur la gris). */
export const PITCH_LINE = 0xffffff;
export const PITCH_ALPHA = 0.7;

/** Terrain de foot réduit à l'essentiel : la ligne médiane qui sépare les deux camps et le rond central. */
export function drawPitchLines(g: Phaser.GameObjects.Graphics, field: FieldRect, scale: number, circle: number): void {
  const S = scale;
  const cx = field.x + field.width / 2;
  const cy = Math.round(field.y + field.height / 2);
  g.fillStyle(PITCH_LINE, PITCH_ALPHA).fillRect(field.x * S, cy * S, field.width * S, S);
  if (circle > 0) {
    g.lineStyle(S, PITCH_LINE, PITCH_ALPHA).strokeCircle(cx * S, (cy + 0.5) * S, circle * S);
    g.fillStyle(PITCH_LINE, PITCH_ALPHA).fillRect((cx - 1) * S, (cy - 0.5) * S, 2 * S, 2 * S);
  }
}
