// Pluie de confettis et de rubans de la victoire (brief du 01/12/2026) : à la fin du ralenti du dernier K.O., deux
// canons tirent une salve depuis les coins bas de l'arène, puis une vraie pluie tombe du haut de l'écran jusqu'au gong.
// Les confettis papillonnent et se retournent (deux trames en pixel art), les rubans serpentent en tombant.
// Avancé au rythme des ticks de simulation (tick) avec le rand() du rendu : même pluie à chaque lecture, quel que soit
// le framerate ; dessiné à chaque image (draw), au-dessus de tout, rideau compris : la pluie continue pendant que le
// rideau se ferme sur « VOTE DE 1 À 6 EN COMMENTAIRE ».
import Phaser from 'phaser';
import { rand } from './random';

export interface ConfettiConfig {
  /** Couleurs des confettis : la moitié dans la couleur du camp vainqueur, puis or, puis blanc. */
  colors: number[];
  /** Couleurs des rubans. */
  ribbons: number[];
}

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  omega: number;
  spin: number;
  spinRate: number;
  color: number;
  /** Largeur et hauteur d'un confetti à plat (px écran). */
  w: number;
  h: number;
}

interface Ribbon {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  color: number;
  /** Nombre de segments (longueur = segments × 8 px). */
  segments: number;
  sway: number;
}

/** Pluie en cours, passée de l'arène à l'écran de vote. */
export interface ConfettiSnapshot {
  cfg: ConfettiConfig;
  bits: Bit[];
  ribbons: Ribbon[];
}

const PIXEL = 4;
const GRAVITY = 300;
/** Vitesse limite de chute (frottement de l'air) des confettis et des rubans. */
const TERMINAL = 170;
const RIBBON_TERMINAL = 110;

export class ConfettiRain {
  private readonly g: Phaser.GameObjects.Graphics;
  private bits: Bit[] = [];
  private ribbons: Ribbon[] = [];
  private rainLeft = 0;
  private bitDebt = 0;
  private ribbonDebt = 0;
  private cfg: ConfettiConfig = { colors: [0xffffff], ribbons: [0xffe14a] };
  /** Confettis et rubans lancés par seconde pendant la pluie. */
  private rate = { bits: 120, ribbons: 4 };

  constructor(
    private readonly scene: Phaser.Scene,
    depth: number,
  ) {
    this.g = scene.add.graphics().setDepth(depth);
  }

  /** Salve des deux canons (coins bas de l'arène), puis pluie depuis le haut pendant `rain` secondes. */
  start(cfg: ConfettiConfig, cannonY: number, rain = 1.8): void {
    this.cfg = cfg;
    const w = this.scene.scale.width;
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? 40 : w - 40;
      for (let i = 0; i < 90; i++) {
        // 60 à 80° vers l'intérieur, 900 à 1300 px/s : la salve monte jusqu'au haut de l'écran.
        const a = ((50 + rand() * 25) * Math.PI) / 180;
        const v = 900 + rand() * 400;
        this.bits.push(this.bit(x0, cannonY, -side * Math.cos(a) * v, -Math.sin(a) * v));
      }
      for (let i = 0; i < 6; i++) {
        const a = ((55 + rand() * 20) * Math.PI) / 180;
        const v = 850 + rand() * 300;
        this.ribbons.push(this.ribbon(x0, cannonY, -side * Math.cos(a) * v, -Math.sin(a) * v));
      }
    }
    this.rainLeft = rain;
  }

  private bit(x: number, y: number, vx: number, vy: number): Bit {
    const c = this.cfg.colors;
    const big = rand() < 0.3;
    return {
      x,
      y,
      vx,
      vy,
      phase: rand() * Math.PI * 2,
      omega: 4 + rand() * 4,
      spin: rand() * Math.PI * 2,
      spinRate: 5 + rand() * 7,
      color: c[Math.floor(rand() * c.length)],
      w: big ? 16 : 12,
      h: big ? 12 : 8,
    };
  }

  private ribbon(x: number, y: number, vx: number, vy: number): Ribbon {
    const c = this.cfg.ribbons;
    return { x, y, vx, vy, t: rand() * 10, color: c[Math.floor(rand() * c.length)], segments: 8 + Math.floor(rand() * 4), sway: 20 + rand() * 20 };
  }

  /** État de la pluie, pour qu'elle continue telle quelle sur l'écran de vote (ResultScene). */
  snapshot(): ConfettiSnapshot {
    return { cfg: this.cfg, bits: this.bits.map((b) => ({ ...b })), ribbons: this.ribbons.map((r) => ({ ...r })) };
  }

  /** Reprend une pluie commencée dans l'arène, et la fait durer encore `rain` secondes. */
  resume(snap: ConfettiSnapshot, rain: number, rate = { bits: 40, ribbons: 1.5 }): void {
    this.cfg = snap.cfg;
    this.rate = rate;
    this.bits = snap.bits.map((b) => ({ ...b }));
    this.ribbons = snap.ribbons.map((r) => ({ ...r }));
    this.rainLeft = rain;
  }

  /** Arrête d'en lancer : ceux qui tombent encore finissent leur chute avant de disparaître. */
  stopRain(): void {
    this.rainLeft = 0;
  }

  get active(): boolean {
    return this.bits.length > 0 || this.ribbons.length > 0 || this.rainLeft > 0;
  }

  /** Avance la pluie d'un tick (secondes de combat). */
  tick(dt: number): void {
    if (dt <= 0 || !this.active) return;
    const { width: w, height: h } = this.scene.scale;
    if (this.rainLeft > 0) {
      this.rainLeft -= dt;
      this.bitDebt += dt * this.rate.bits;
      this.ribbonDebt += dt * this.rate.ribbons;
      while (this.bitDebt >= 1) {
        this.bitDebt--;
        this.bits.push(this.bit(rand() * w, -20 - rand() * 180, (rand() - 0.5) * 60, 40 + rand() * 80));
      }
      while (this.ribbonDebt >= 1) {
        this.ribbonDebt--;
        this.ribbons.push(this.ribbon(rand() * w, -100 - rand() * 100, (rand() - 0.5) * 40, 40 + rand() * 40));
      }
    }
    const drag = Math.exp(-dt * 1.2);
    for (const b of this.bits) {
      b.vy = Math.min(TERMINAL, b.vy + GRAVITY * dt);
      b.vx *= drag;
      if (b.vy < 0) b.vy *= Math.exp(-dt * 1.2);
      b.phase += b.omega * dt;
      b.spin += b.spinRate * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    for (const r of this.ribbons) {
      r.vy = Math.min(RIBBON_TERMINAL, r.vy + GRAVITY * 0.8 * dt);
      r.vx *= drag;
      if (r.vy < 0) r.vy *= Math.exp(-dt * 1.2);
      r.t += dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
    }
    this.bits = this.bits.filter((b) => b.y < h + 30);
    this.ribbons = this.ribbons.filter((r) => r.y - r.segments * 8 < h + 30);
  }

  /** Plan de dessin (au-dessus du rideau pendant qu'il s'ouvre, puis derrière les cartes de vote). */
  setDepth(depth: number): void {
    this.g.setDepth(depth);
  }

  /** Dessin à chaque image, sur la grille de pixels du jeu. */
  draw(): void {
    const g = this.g;
    g.clear();
    if (!this.active) return;
    const snap = (v: number) => Math.round(v / PIXEL) * PIXEL;
    for (const b of this.bits) {
      // Papillonnement latéral et retournement : à plat, de biais, puis par la tranche.
      const x = b.x + Math.sin(b.phase) * 30;
      const c = Math.abs(Math.cos(b.spin));
      const hh = c > 0.66 ? b.h : c > 0.33 ? Math.max(PIXEL, Math.round(b.h / 2 / PIXEL) * PIXEL) : PIXEL;
      const shade = c > 0.33 ? b.color : darken(b.color);
      g.fillStyle(shade, 1).fillRect(snap(x - b.w / 2), snap(b.y - hh / 2), b.w, hh);
    }
    for (const r of this.ribbons) {
      // Ruban serpentin : segments de 8 px qui ondulent, la tête tombe la première.
      for (let i = 0; i < r.segments; i++) {
        const sx = r.x + Math.sin(r.t * 6 + i * 0.8) * r.sway * 0.4;
        const sy = r.y - i * 8 + Math.sin(r.t * 5 + i * 0.8) * 6;
        g.fillStyle(i % 3 === 2 ? darken(r.color) : r.color, 1).fillRect(snap(sx) - 4, snap(sy), 8, 8);
      }
    }
  }
}

/** Couleur un peu plus sombre (revers d'un confetti, pli d'un ruban). */
function darken(c: number): number {
  const r = ((c >> 16) & 255) * 0.7;
  const g = ((c >> 8) & 255) * 0.7;
  const b = (c & 255) * 0.7;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}
