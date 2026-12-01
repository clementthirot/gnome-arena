// « Juice » cartoon : étoiles au-dessus des étourdis, gouttes de sueur des fuyards, débris,
// objets perdus qui restent au sol, flaques qui sèchent. Uniquement visuel ; le hasard vient de
// random.ts (tiré de la seed), donc la même seed donne la même vidéo.
import type Phaser from 'phaser';
import type { Unit } from '../sim/types';
import type { Particle } from './animations';
import type { Staging } from './manifest';
import { DARK_OUTLINE } from './pixels';
import { rand } from './random';

const hex = (c: string) => parseInt(c.slice(1), 16);

/** Flaque en pixel art : une tache irrégulière dont le bord est tramé, pour se fondre dans le sable. */
function puddleCanvas(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const bumps = Array.from({ length: 6 }, () => 0.75 + rand() * 0.35);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = (x - cx) / (w / 2);
      const dy = (y - cy) / (h / 2);
      const a = Math.atan2(dy, dx);
      const edge = bumps[Math.floor(((a + Math.PI) / (Math.PI * 2)) * bumps.length) % bumps.length];
      const d = Math.hypot(dx, dy) / edge;
      if (d > 1) continue;
      // Bord tramé (un pixel sur deux), cœur plein.
      if (d > 0.75 && (x + y) % 2 === 1) continue;
      ctx.fillStyle = d < 0.45 ? '#ffffff' : '#d8d8d8';
      ctx.fillRect(x, y, 1, 1);
    }
  return canvas;
}

function hatCanvas(color: string): HTMLCanvasElement {
  const art = ['..o..', '.oco.', '.occo', 'occco', 'ooooo'];
  const canvas = document.createElement('canvas');
  canvas.width = 5;
  canvas.height = 5;
  const ctx = canvas.getContext('2d')!;
  art.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      ctx.fillStyle = ch === 'o' ? DARK_OUTLINE : color;
      ctx.fillRect(x, y, 1, 1);
    }),
  );
  return canvas;
}

/** Variantes dessinées de chaque débris de tir. */
const SHARD_VARIANTS = 3;

/**
 * Petite toile en pixels de jeu (agrandie par l'échelle du rendu), dessinée pixel par pixel, avec le contour noir
 * unique de la charte autour de chaque morceau (toile agrandie d'un pixel de chaque côté).
 */
function pixelCanvas(w: number, h: number, pixels: [number, number, string][]): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w + 2;
  canvas.height = h + 2;
  const ctx = canvas.getContext('2d')!;
  const filled = new Set(pixels.map(([x, y]) => `${x},${y}`));
  ctx.fillStyle = '#000000';
  for (const [x, y] of pixels)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]])
      if (!filled.has(`${x + dx},${y + dy}`)) ctx.fillRect(x + dx + 1, y + dy + 1, 1, 1);
  for (const [x, y, c] of pixels) {
    ctx.fillStyle = c;
    ctx.fillRect(x + 1, y + 1, 1, 1);
  }
  return canvas;
}

/** Éclats d'une boule de Noël brisée : morceaux rouges, calotte dorée, un reflet blanc (variante i). */
function baubleShards(i: number): HTMLCanvasElement {
  const red = '#d8282e';
  const dark = '#8a1820';
  const gold = '#ffe14a';
  const sets: [number, number, string][][] = [
    [[1, 2, red], [2, 2, red], [2, 3, dark], [4, 1, red], [5, 4, red], [5, 5, dark], [0, 5, red], [3, 5, gold], [4, 5, gold], [2, 1, '#ffffff']],
    [[0, 1, red], [1, 1, dark], [3, 3, red], [4, 3, red], [4, 4, dark], [6, 2, red], [1, 4, gold], [2, 4, gold], [6, 5, red], [3, 2, '#ffffff']],
    [[2, 0, red], [1, 3, red], [2, 3, red], [5, 2, red], [5, 3, dark], [3, 5, red], [6, 4, gold], [5, 4, gold], [0, 2, dark], [1, 2, '#ffffff']],
  ];
  return pixelCanvas(7, 6, sets[i % sets.length]);
}

/** Miettes de charbon : un morceau, quelques grains, une braise orange et une trace de suie (variante i). */
function coalCrumbs(i: number): HTMLCanvasElement {
  const coal = '#2a2630';
  const hi = '#4a4652';
  const soot = '#8a8494';
  const ember = '#ff7a2a';
  const sets: [number, number, string][][] = [
    [[1, 3, soot], [2, 3, soot], [3, 3, soot], [4, 3, soot], [2, 2, coal], [3, 2, coal], [2, 1, hi], [3, 1, coal], [0, 1, coal], [5, 2, coal], [3, 3, ember]],
    [[0, 4, soot], [1, 4, soot], [2, 4, soot], [3, 4, soot], [3, 3, coal], [4, 3, coal], [4, 2, hi], [3, 2, coal], [1, 1, coal], [6, 3, coal], [4, 4, ember]],
    [[2, 4, soot], [3, 4, soot], [4, 4, soot], [5, 4, soot], [1, 3, coal], [2, 3, coal], [2, 2, coal], [1, 2, hi], [5, 1, coal], [6, 3, coal], [2, 4, ember]],
  ];
  return pixelCanvas(7, 5, sets[i % sets.length]);
}

/**
 * Petits objets de Noël tombés au sol (shotLitter « trinkets », Clément 01/12/2026) : mini bonnets, brin de houx,
 * étoile, sucre d'orge, nœud, miette de charbon. 4 à 5 pixels de jeu, posés en transparence (juice.litterAlpha)
 * pour ne pas encombrer le terrain. Les lutins (boules) sèment plutôt bonnets, houx et étoiles ; les vilains
 * (charbon) des miettes, des sucres d'orge cassés et des nœuds.
 */
const TRINKETS: Record<'gnomes' | 'goblins', [number, number, string][][]> = (() => {
  const R = '#d8282e';
  const W = '#f4f8ff';
  const G = '#2f9a48';
  const Y = '#ffe14a';
  const O = '#ffb020';
  const C = '#2a2630';
  const bonnet = (c: string): [number, number, string][] => [[3, 0, W], [2, 1, c], [1, 2, c], [2, 2, c], [0, 3, W], [1, 3, W], [2, 3, W]];
  const holly: [number, number, string][] = [[0, 1, G], [1, 0, G], [1, 1, G], [3, 1, G], [4, 0, G], [3, 0, G], [2, 2, R]];
  const star: [number, number, string][] = [[2, 0, Y], [0, 1, Y], [1, 1, Y], [2, 1, O], [3, 1, Y], [4, 1, Y], [1, 2, Y], [3, 2, Y]];
  const cane: [number, number, string][] = [[1, 0, W], [2, 0, R], [0, 1, R], [3, 1, W], [0, 2, W], [0, 3, R]];
  const bow: [number, number, string][] = [[0, 0, R], [0, 1, R], [1, 1, Y], [2, 0, R], [2, 1, R], [1, 2, R]];
  const coal: [number, number, string][] = [[1, 0, C], [0, 1, C], [1, 1, '#4a4652'], [2, 1, C], [3, 2, C]];
  return { gnomes: [bonnet(R), bonnet(G), holly, star], goblins: [coal, cane, bow, bonnet(G)] };
})();

export class Juice {
  private readonly status: Phaser.GameObjects.Graphics;
  /** Halo rouge au sol sous les unités enragées (retournement « rage », ou camp mené de loin). */
  private readonly halo: Phaser.GameObjects.Graphics;
  /** Bulles de rage qui montent des unités enragées (px monde), comme si elles bouillaient. */
  private embers: { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; hot: boolean }[] = [];
  private emberAt = 0;
  /** Générateur à part : les bulles ne consomment pas le hasard du rendu (random.ts), tiré au tick. */
  private emberSeed = 0x2545f491;
  private readonly litterGfx: Phaser.GameObjects.Graphics;
  private litter = 0;
  /** Débris de tir posés (tampon circulaire, shotLitter « shards »). */
  private shotLitter: Phaser.GameObjects.Image[] = [];
  private puddleKeys: string[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly particles: Particle[],
    private readonly scale: number,
    private readonly config: Staging['juice'],
    private readonly gore: Staging['gore'],
  ) {
    this.status = scene.add.graphics().setDepth(9700);
    this.halo = scene.add.graphics().setDepth(-405);
    this.litterGfx = scene.add.graphics().setDepth(-415);
    for (let i = 0; i < 4; i++) {
      const key = `puddle_${i}`;
      if (scene.textures.exists(key)) scene.textures.remove(key);
      scene.textures.addCanvas(key, puddleCanvas(10 + i * 2, 6 + i));
      this.puddleKeys.push(key);
    }
    if (config.shotLitter === 'trinkets') {
      for (const team of ['gnomes', 'goblins'] as const)
        TRINKETS[team].forEach((px, i) => {
          const key = `litter_${team}_${i}`;
          if (scene.textures.exists(key)) scene.textures.remove(key);
          const w = Math.max(...px.map(([x]) => x)) + 1;
          const h = Math.max(...px.map(([, y]) => y)) + 1;
          scene.textures.addCanvas(key, pixelCanvas(w, h, px));
        });
    }
    if (config.shotLitter === 'shards') {
      for (let i = 0; i < SHARD_VARIANTS; i++) {
        for (const kind of ['bauble', 'coal'] as const) {
          const key = `litter_${kind}_${i}`;
          if (scene.textures.exists(key)) scene.textures.remove(key);
          scene.textures.addCanvas(key, (kind === 'bauble' ? baubleShards : coalCrumbs)(i));
        }
      }
    }
    for (const [team, color] of [['gnomes', '#d83b3b'], ['goblins', '#a8b0bc']] as const) {
      const key = `lost_hat_${team}`;
      if (!scene.textures.exists(key)) scene.textures.addCanvas(key, hatCanvas(color));
    }
  }

  /**
   * Cratère d'un gros impact (météore) : il se creuse d'un coup sous l'explosion, couché dans la perspective du sol,
   * puis s'efface au bout de `seconds` s. Sans image (thème de base), rien.
   */
  crater(x: number, y: number, visual: string): void {
    const c = this.config.crater;
    if (!c || !c.on.includes(visual) || !this.scene.textures.exists('crater')) return;
    const S = this.scale;
    const img = this.scene.add.image(x * S, y * S, 'crater').setDepth(-416);
    const k = (c.size * S) / img.width;
    img.setScale(k * 0.4, k * 0.25);
    this.scene.tweens.add({ targets: img, scaleX: k, scaleY: k * 0.62, duration: 180, ease: 'Quad.easeOut' });
    this.scene.tweens.add({ targets: img, alpha: 0, delay: c.seconds * 1000, duration: 1500, onComplete: () => img.destroy() });
  }

  /** Flaque qui s'étale puis sèche et vire au brun. */
  puddle(x: number, y: number, radius: number, big: boolean): void {
    if (!this.gore.enabled) return;
    const S = this.scale;
    const key = this.puddleKeys[Math.floor(rand() * this.puddleKeys.length)];
    const size = (radius * this.gore.puddle * (big ? 1.5 : 1)) / 6;
    const img = this.scene.add.image(x * S, (y + 1) * S, key).setDepth(-420).setScale(0.1).setFlipX(rand() < 0.5);
    const wet = hex(this.gore.color);
    const dry = hex(this.gore.dryColor);
    img.setTint(wet);
    this.scene.tweens.add({ targets: img, scale: S * size, duration: 900, ease: 'Quad.easeOut' });
    const fade = { k: 0 };
    this.scene.tweens.add({
      targets: fade,
      k: 1,
      delay: 1200,
      duration: this.gore.dryAfter * 1000,
      onUpdate: () => {
        const mix = (a: number, b: number, s: number) => Math.round(((a >> s) & 255) * (1 - fade.k) + ((b >> s) & 255) * fade.k) << s;
        img.setTint(mix(wet, dry, 16) | mix(wet, dry, 8) | mix(wet, dry, 0));
        img.setAlpha(1 - 0.35 * fade.k);
      },
    });
  }

  /** Débris éphémères projetés en cloche : dents, mottes de terre. */
  debris(x: number, y: number, count: number): void {
    const n = Math.min(count, Math.max(0, this.config.maxParticles - this.particles.length));
    for (let i = 0; i < n; i++) {
      const tooth = rand() < 0.35;
      const a = -Math.PI / 2 + (rand() - 0.5) * 2.2;
      const v = 50 + rand() * 60;
      this.particles.push({ x, y: y - 3, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.7, maxLife: 0.7, color: tooth ? 0xf8f4e8 : 0x8a6a40, size: tooth ? 1 : 2 });
    }
  }

  /** Bonnet ou casque qui tombe et reste au sol. */
  dropItem(u: Unit, x: number, y: number): void {
    if (this.litter >= this.config.maxLitter || rand() > this.config.itemChance) return;
    this.litter++;
    const S = this.scale;
    const img = this.scene.add.image(x * S, (y - 4) * S, `lost_hat_${u.team}`).setScale(S).setDepth(9600);
    const tx = x + (rand() - 0.5) * 16;
    const ty = y + 2 + (rand() - 0.5) * 6;
    this.scene.tweens.add({ targets: img, x: tx * S, duration: 450 });
    this.scene.tweens.add({
      targets: img,
      y: [(y - 14) * S, ty * S],
      angle: (rand() < 0.5 ? -1 : 1) * (90 + rand() * 120),
      duration: 450,
      ease: 'Sine.easeIn',
      onComplete: () => {
        img.setDepth(-414);
        this.scene.tweens.add({ targets: img, alpha: this.config.litterAlpha, duration: 300 });
      },
    });
  }

  /**
   * Débris d'un tir raté : flèche plantée (thème de base) ou, en thème Noël, un petit objet de Noël en transparence
   * (« trinkets ») ou des éclats de boule / miettes de charbon (« shards »), avec une bouffée de neige. Les débris de tir ont leur propre plafond : les bonnets gardent le leur.
   */
  shotDebris(x: number, y: number, dirX: number, dirY: number, team: 'gnomes' | 'goblins'): void {
    if (this.config.shotLitter === 'arrow') return this.plantArrow(x, y, dirX, dirY);
    const S = this.scale;
    // Bouffée de neige éphémère (particules, hors plafond des débris).
    const n = Math.min(4, Math.max(0, this.config.maxParticles - this.particles.length));
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (rand() - 0.5) * 2.4;
      const v = 25 + rand() * 30;
      this.particles.push({ x, y: y - 1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0.45, maxLife: 0.45, color: 0xffffff, size: 1 });
    }
    if (this.config.maxShotLitter <= 0) return;
    const kind = team === 'gnomes' ? 'bauble' : 'coal';
    const key =
      this.config.shotLitter === 'trinkets'
        ? `litter_${team}_${Math.floor(rand() * TRINKETS[team].length)}`
        : `litter_${kind}_${Math.floor(rand() * SHARD_VARIANTS)}`;
    const img = this.scene.add
      .image(Math.round(x) * S, Math.round(y) * S, key)
      .setScale(S)
      .setDepth(-414)
      .setAlpha(this.config.litterAlpha)
      .setFlipX(rand() < 0.5);
    this.shotLitter.push(img);
    // Le plus ancien s'enfonce dans la neige.
    if (this.shotLitter.length > this.config.maxShotLitter) {
      const old = this.shotLitter.shift()!;
      this.scene.tweens.add({ targets: old, alpha: 0, duration: 500, onComplete: () => old.destroy() });
    }
  }

  /** Flèche plantée dans le sable. */
  plantArrow(x: number, y: number, dirX: number, dirY: number): void {
    if (this.litter >= this.config.maxLitter) return;
    this.litter++;
    const S = this.scale;
    const g = this.litterGfx;
    const l = Math.hypot(dirX, dirY) || 1;
    g.lineStyle(S, 0x6a4a2a, 1).lineBetween(x * S, y * S, (x - (dirX / l) * 3) * S, (y - (dirY / l) * 3 - 2) * S);
    g.fillStyle(0xf4f0e0, 1).fillRect((x - (dirX / l) * 3) * S - S / 2, (y - (dirY / l) * 3 - 2) * S - S / 2, S, S);
  }

  /**
   * Rage du camp mené (brief des retournements, 01/12/2026) : halo rouge qui pulse au sol sous chaque unité du camp,
   * et petites braises qui montent, dès que son bonus de dégâts atteint `haloAt` (plus vif pendant un retournement).
   */
  drawRage(units: readonly Unit[], views: { sprite: Phaser.GameObjects.Sprite }[], now: number, fury: Readonly<Record<'gnomes' | 'goblins', number>>, haloAt: number, color: number, burst: 'gnomes' | 'goblins' | null): void {
    const g = this.halo;
    const S = this.scale;
    g.clear();
    // Pas de temps des bulles (horloge de la scène), et nombre de bulles à semer par unité ce frame-ci (≈ 10/s).
    const dt = this.emberAt ? Math.min(0.1, (now - this.emberAt) / 1000) : 0;
    this.emberAt = now;
    const spawn = Math.floor(dt * 18 + this.emberRand());
    for (const team of ['gnomes', 'goblins'] as const) {
      const on = burst === team || (haloAt > 0 && fury[team] >= haloAt);
      if (!on) continue;
      const strong = burst === team;
      for (const u of units) {
        if (u.team !== team || u.state === 'dead' || !views[u.index]) continue;
        const sp = views[u.index].sprite;
        const pulse = 0.5 + 0.5 * Math.sin(now / 140 + u.index);
        const r = u.radius * S * (1.5 + 0.25 * pulse);
        g.fillStyle(color, (strong ? 0.38 : 0.2) + 0.12 * pulse).fillEllipse(sp.x, sp.y, r * 2, r);
        g.lineStyle(S / 2, color, strong ? 0.9 : 0.5).strokeEllipse(sp.x, sp.y, r * 2, r);
        // Bouillonnement : des bulles rouges et orange montent du corps (Clément, 01/12/2026).
        if (strong && spawn > 0) {
          for (let k = 0; k < spawn; k++) {
            if (this.emberRand() > 0.7) continue;
            this.embers.push({
              x: u.x + (this.emberRand() - 0.5) * u.radius * 2.2,
              y: u.y - this.emberRand() * u.radius * 1.5,
              vx: (this.emberRand() - 0.5) * 6,
              vy: -(22 + this.emberRand() * 22),
              age: 0,
              life: 0.5 + this.emberRand() * 0.5,
              size: this.emberRand() < 0.6 ? 2 : 1,
              hot: this.emberRand() < 0.5,
            });
          }
        }
      }
    }
    this.drawEmbers(dt);
  }

  /** Bulles de rage : elles montent en ondulant, rapetissent et s'effacent (dessinées au-dessus des unités). */
  private drawEmbers(dt: number): void {
    const S = this.scale;
    for (let i = this.embers.length - 1; i >= 0; i--) {
      const e = this.embers[i];
      e.age += dt;
      if (e.age >= e.life) {
        this.embers.splice(i, 1);
        continue;
      }
      e.x += (e.vx + Math.sin(e.age * 18 + i) * 8) * dt;
      e.y += e.vy * dt;
      const k = 1 - e.age / e.life;
      const size = Math.max(1, Math.round(e.size * (0.5 + k))) * S;
      this.status.fillStyle(0x000000, 0.6 * k).fillRect(Math.round(e.x * S) - S / 2, Math.round(e.y * S) - S / 2, size + S, size + S);
      this.status.fillStyle(e.hot ? 0xff8a2a : 0xff2a2a, Math.min(1, k * 1.4)).fillRect(Math.round(e.x * S), Math.round(e.y * S), size, size);
    }
  }

  private emberRand(): number {
    this.emberSeed = (Math.imul(this.emberSeed, 1664525) + 1013904223) >>> 0;
    return this.emberSeed / 4294967296;
  }

  /** Étoiles au-dessus des étourdis, goutte de sueur sur les fuyards. */
  drawStatus(units: readonly Unit[], views: { sprite: Phaser.GameObjects.Sprite }[], now: number): void {
    const g = this.status;
    const S = this.scale;
    g.clear();
    for (const u of units) {
      if (u.state === 'dead' || !views[u.index]) continue;
      const s = views[u.index].sprite;
      const top = s.y - s.displayHeight * 0.8;
      if (this.config.stars && u.stunTimer > 0) {
        for (let k = 0; k < 3; k++) {
          const a = now / 160 + (k * Math.PI * 2) / 3;
          const px = s.x + Math.cos(a) * u.radius * S * 1.2;
          const py = top + Math.sin(a) * S * 1.5;
          g.fillStyle(0xffe14a, 1).fillRect(px - S, py, S * 2, S / 2 + 1).fillRect(px - S / 4, py - S / 2 - 1, S / 2 + 1, S * 1.5);
        }
      }
      if (this.config.sweat && u.state === 'flee' && Math.floor(now / 250 + u.index) % 3 !== 0) {
        const px = s.x - u.facing * u.radius * S;
        const py = top + ((now / 8 + u.index * 37) % 20);
        g.fillStyle(0x8ad0ff, 1).fillRect(px, py, S, S * 1.5).fillRect(px - S / 2, py + S, S * 2, S);
      }
    }
  }
}
