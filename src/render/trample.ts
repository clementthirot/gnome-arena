// Neige piétinée (brief « Lot hook, DA et lisibilité », chantier 4).
//
// Purement visuel : la simulation ne lit jamais cette carte, les résultats des combats ne changent pas.
// La neige est propre au départ ; toute unité, quel que soit son camp, la tasse en passant. La neige tassée est
// légèrement gris bleuté, avec un petit bourrelet de neige plus claire sur le bord des zones piétinées ; plus une zone
// est foulée, plus elle se creuse (trois paliers de plus en plus bleutés, ombre portée sur le bord du haut).
// En fin de combat, on voit d'un coup d'œil où les combats se sont concentrés.
// Une grille par pixel monde, `depth` (0 = neige fraîche, croît avec chaque passage, plafonnée) ; chaque pixel
// compare `depth` à un seuil bruité : bords ondulés, sans moucheture.
import type { FieldRect, Unit } from '../sim/types';

/** Teinte des bandes sombres de la tonte. */
const STRIPE = 0.97;
/** Profondeur maximale (en paliers). */
const MAX_DEPTH = 3.2;

export interface TrampleConfig {
  /** Tassement déposé par px parcouru, au centre de l'empreinte. */
  rate: number;
  /** Rayon de l'empreinte, en multiple du rayon de collision (hitbox) de l'unité. */
  radius: number;
  /** Nombre de bandes de tonte sur la longueur du terrain (0 = aucune). */
  stripes: number;
  /** Multiplicateur RVB de la neige tassée au premier palier (gris bleuté léger). */
  packed: [number, number, number];
  /** Assombrissement supplémentaire par palier creusé (0-1). */
  deepen: number;
  /** Éclaircissement du bourrelet au bord des traces (0-1, vers le blanc). */
  rim: number;
}

function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Bruit de valeur lissé (grain `scale` px), entre 0 et 1. */
export function valueNoise(x: number, y: number, scale: number, seed: number): number {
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

export class TrampleMap {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly w: number;
  private readonly h: number;
  private readonly depth: Float32Array;
  /** Seuil par pixel du terrain. */
  private readonly threshold: Float32Array;
  private readonly base: Uint8ClampedArray;
  private readonly out: ImageData;
  /** Rectangle de pixels à recomposer (vide si minX > maxX). */
  private minX = 0;
  private minY = 0;
  private maxX: number;
  private maxY: number;

  constructor(
    private readonly field: FieldRect,
    baseImage: CanvasImageSource,
    private readonly cfg: TrampleConfig,
  ) {
    this.w = field.width;
    this.h = field.height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
    this.base = this.paint(baseImage);
    this.out = this.ctx.createImageData(this.w, this.h);
    this.maxX = this.w - 1;
    this.maxY = this.h - 1;
    this.depth = new Float32Array(this.w * this.h);
    this.threshold = new Float32Array(this.w * this.h);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        // Seuil bruité à deux échelles : bords ondulés, traces irrégulières sans moucheture.
        this.threshold[y * this.w + x] = 0.3 + valueNoise(x, y, 5, 17) * 0.3 + valueNoise(x, y, 2, 23) * 0.1;
      }
    }
    this.compose();
  }

  /** Remplit le terrain avec une tuile répétée et rend ses pixels, bandes de tonte comprises. */
  private paint(image: CanvasImageSource): Uint8ClampedArray {
    const { width, height } = this.canvas;
    this.ctx.clearRect(0, 0, width, height);
    const pattern = this.ctx.createPattern(image, 'repeat');
    if (pattern) {
      this.ctx.fillStyle = pattern;
      this.ctx.fillRect(0, 0, width, height);
    }
    const data = this.ctx.getImageData(0, 0, width, height).data;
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

  /** Un pas de simulation : chaque unité vivante au sol qui a bougé depuis `prev` tasse un cercle autour d'elle. */
  step(units: readonly Unit[], prev: readonly { x: number; y: number }[]): void {
    const { field, cfg, w, h } = this;
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.state === 'dead' || u.z > 2) continue;
      const p = prev[i];
      if (!p) continue;
      const moved = Math.hypot(u.x - p.x, u.y - p.y);
      if (moved < 0.02 || moved > 12) continue; // immobile, ou téléporté (entrée en scène, saut)
      const radius = u.radius * cfg.radius;
      const amount = Math.min(0.5, cfg.rate * moved);
      const fx = u.x - field.x;
      const fy = u.y - field.y;
      const x0 = Math.max(0, Math.floor(fx - radius));
      const x1 = Math.min(w - 1, Math.floor(fx + radius));
      const y0 = Math.max(0, Math.floor(fy - radius));
      const y1 = Math.min(h - 1, Math.floor(fy + radius));
      if (x0 > x1 || y0 > y1) continue;
      for (let cy = y0; cy <= y1; cy++) {
        for (let cx = x0; cx <= x1; cx++) {
          const dx = cx + 0.5 - fx;
          const dy = cy + 0.5 - fy;
          // Bord du cercle cabossé (bruit fixe sur le sol) : les traces ne sont pas des tubes réguliers.
          const r = Math.sqrt(dx * dx + dy * dy) / (radius * (0.7 + 0.6 * valueNoise(cx, cy, 4, 41)));
          if (r >= 1) continue;
          const k = cy * w + cx;
          this.depth[k] = Math.min(MAX_DEPTH, this.depth[k] + amount * (r < 0.75 ? 1 : (1 - r) * 4));
        }
      }
      // Le bourrelet et l'ombre débordent d'un pixel autour de l'empreinte : on recompose un peu plus large.
      this.grow(x0 - 2, y0 - 2, x1 + 2, y1 + 2);
    }
  }

  private grow(x0: number, y0: number, x1: number, y1: number): void {
    x0 = Math.max(0, x0);
    y0 = Math.max(0, y0);
    x1 = Math.min(this.w - 1, x1);
    y1 = Math.min(this.h - 1, y1);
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

  /** Palier de tassement d'un pixel : 0 = neige fraîche, 1-3 = tassée de plus en plus creusée. */
  private level(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    const p = y * this.w + x;
    const d = this.depth[p];
    const t = this.threshold[p];
    if (d <= t) return 0;
    return d > t + 1.6 ? 3 : d > t + 0.7 ? 2 : 1;
  }

  /** Recompose les pixels modifiés depuis le dernier appel ; vrai si le canvas a changé. */
  compose(): boolean {
    if (this.minX > this.maxX) return false;
    const { w, cfg } = this;
    const out = this.out.data;
    const src = this.base;
    const [pr, pg, pb] = cfg.packed;
    for (let y = this.minY; y <= this.maxY; y++) {
      for (let x = this.minX; x <= this.maxX; x++) {
        const o = (y * w + x) * 4;
        const lv = this.level(x, y);
        let r = src[o];
        let g = src[o + 1];
        let b = src[o + 2];
        if (lv > 0) {
          // Neige tassée : gris bleuté, un peu plus sombre à chaque palier (elle reste claire : les unités sombres ressortent).
          const k = 1 - cfg.deepen * (lv - 1);
          r *= pr * k;
          g *= pg * k;
          b *= pb * Math.min(1, k + cfg.deepen * 0.5);
          // Creux : ombre portée sur le bord du haut (le pixel au-dessus est moins creusé).
          if (this.level(x, y - 1) < lv) {
            r *= 0.9;
            g *= 0.9;
            b *= 0.94;
          }
        } else if (this.level(x, y + 1) > 0 || this.level(x - 1, y) > 0 || this.level(x + 1, y) > 0 || this.level(x, y - 1) > 0) {
          // Bourrelet : la neige repoussée au bord des traces, plus claire que la neige fraîche.
          r += (255 - r) * cfg.rim;
          g += (255 - g) * cfg.rim;
          b += (255 - b) * cfg.rim;
        }
        out[o] = r;
        out[o + 1] = g;
        out[o + 2] = b;
        out[o + 3] = src[o + 3];
      }
    }
    this.ctx.putImageData(this.out, 0, 0, this.minX, this.minY, this.maxX - this.minX + 1, this.maxY - this.minY + 1);
    this.minX = 1;
    this.maxX = 0;
    return true;
  }

  /** Part du terrain piétinée (0-1) et profondeur moyenne des zones piétinées, pour les tests et le réglage. */
  stats(): { trampled: number; depth: number } {
    let n = 0;
    let d = 0;
    for (let i = 0; i < this.depth.length; i++) {
      if (this.depth[i] > this.threshold[i]) {
        n++;
        d += this.depth[i];
      }
    }
    return { trampled: n / this.depth.length, depth: n ? d / n : 0 };
  }
}

/** Couleur et opacité des lignes du terrain, à demi effacées par la neige. */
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
