// Invasion du public (événement final) : des spectateurs descendent des gradins et encerclent la zone
// qui se resserre ; ils cognent ceux qui traînent dehors (la simulation, elle, applique les dégâts hors zone).
// Rendu seulement : aucun effet sur le combat.
import Phaser from 'phaser';
import type { FieldRect } from '../sim/types';
import { directionOf } from './animations';
import { rand } from './random';

interface Invader {
  sprite: Phaser.GameObjects.Sprite;
  texture: string;
  /** Position sur le pourtour de la zone (0..1, dans le sens horaire depuis le coin haut-gauche). */
  t: number;
  x: number;
  y: number;
  speed: number;
  /** Délai avant de sauter des gradins (s). */
  wait: number;
  arrived: boolean;
  nextPunch: number;
  dir: number;
}

export class InvasionRing {
  private readonly invaders: Invader[] = [];
  private fade = 1;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly field: FieldRect,
    private readonly scale: number,
    /** Taille affichée (px de jeu) de chaque planche de supporters. */
    private readonly sizes: Record<string, number>,
  ) {}

  /** Lâche `count` spectateurs : supporters gnomes depuis les gradins du bas, gobelins depuis ceux du haut. */
  start(count: number): void {
    const f = this.field;
    const textures = ['unit_fan_gnome', 'unit_fan_goblin'].filter((k) => this.scene.textures.exists(k));
    if (!textures.length) return;
    for (let i = 0; i < count; i++) {
      const t = (i + rand() * 0.6) / count;
      const p = perimeter({ x: f.x, y: f.y, width: f.width, height: f.height }, t);
      // Chacun descend de la tribune la plus proche de sa place.
      const top = p.y < f.y + f.height / 2;
      const texture = textures.length === 2 ? textures[top ? 1 : 0] : textures[0];
      const x = p.x + (rand() - 0.5) * 10;
      const y = top ? f.y - 6 - rand() * 10 : f.y + f.height + 6 + rand() * 10;
      const sprite = this.scene.add.sprite(x * this.scale, y * this.scale, texture).setOrigin(0.5, 0.75);
      const frameH = sprite.frame.height || 32;
      sprite.setScale(((this.sizes[texture] ?? 14) * this.scale) / frameH);
      this.invaders.push({ sprite, texture, t, x, y, speed: 38 + rand() * 18, wait: rand() * 1.2, arrived: false, nextPunch: rand() * 1.5, dir: 0 });
    }
  }

  get active(): boolean {
    return this.invaders.length > 0;
  }

  /** Avance les spectateurs vers leur place autour de la zone ; `over` : le combat est fini, ils s'effacent. */
  update(dt: number, zone: FieldRect, over: boolean): void {
    if (!this.invaders.length) return;
    if (over) this.fade = Math.max(0, this.fade - dt * 1.5);
    const ring = { x: zone.x - 4, y: zone.y - 4, width: zone.width + 8, height: zone.height + 8 };
    const cx = zone.x + zone.width / 2;
    const cy = zone.y + zone.height / 2;
    for (const v of this.invaders) {
      v.sprite.setAlpha(this.fade);
      if (dt <= 0) continue;
      if (v.wait > 0) {
        v.wait -= dt;
        continue;
      }
      const goal = perimeter(ring, v.t);
      const dx = goal.x - v.x;
      const dy = goal.y - v.y;
      const d = Math.hypot(dx, dy);
      const step = v.speed * dt;
      let anim: string;
      if (d > 1.5) {
        v.x += (dx / d) * Math.min(step, d);
        v.y += (dy / d) * Math.min(step, d);
        v.dir = directionOf(dx, dy);
        anim = 'walk';
        v.arrived = d < 3;
      } else {
        // En place : face au centre, garde haute, un coup de poing de temps en temps.
        v.arrived = true;
        v.dir = directionOf(cx - v.x, cy - v.y);
        v.nextPunch -= dt;
        anim = 'guard';
        if (v.nextPunch <= 0) {
          v.nextPunch = 0.8 + rand() * 1.4;
          const punch = `${v.texture}_attack_${v.dir}`;
          if (this.scene.anims.exists(punch)) {
            v.sprite.play(punch);
            v.sprite.once('animationcomplete', () => v.sprite.active && v.sprite.play(`${v.texture}_guard_${v.dir}`, true));
          }
        }
      }
      v.sprite.setPosition(v.x * this.scale, v.y * this.scale).setDepth(v.y * 0.01);
      const busy = v.sprite.anims.currentAnim?.key.includes('_attack_') && v.sprite.anims.isPlaying;
      const key = `${v.texture}_${anim}_${v.dir}`;
      if (!busy && this.scene.anims.exists(key) && v.sprite.anims.currentAnim?.key !== key) v.sprite.play(key, true);
    }
  }
}

/** Point du pourtour d'un rectangle, t de 0 à 1 dans le sens horaire depuis le coin haut-gauche. */
function perimeter(r: FieldRect, t: number): { x: number; y: number } {
  const total = 2 * (r.width + r.height);
  let s = (((t % 1) + 1) % 1) * total;
  if (s < r.width) return { x: r.x + s, y: r.y };
  s -= r.width;
  if (s < r.height) return { x: r.x + r.width, y: r.y + s };
  s -= r.height;
  if (s < r.width) return { x: r.x + r.width - s, y: r.y + r.height };
  s -= r.width;
  return { x: r.x, y: r.y + r.height - s };
}
