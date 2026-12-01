// Sapins qui sortent de terre (obstacles de la simulation, effet « obstacle ») : un mur de sapins jaillit en une vague
// rapide (≈ 0,6 s pour tout le mur) avec une gerbe de neige, reste planté (trié en profondeur avec les unités, comme
// elles par y), puis, quand la simulation le fait tomber, rentre sous la neige dans le même ordre (Clément, 01/12/2026). Image fx_img_<visual> du manifeste ; sans image, un sapin dessiné en triangles.
import Phaser from 'phaser';
import type { EventOf } from './events';
import { SCALE } from './constants';

export class Obstacles {
  private readonly items = new Map<number, Phaser.GameObjects.Image | Phaser.GameObjects.Graphics>();

  /** Pousses d'une même haie (même instant) : décalées pour une vague de gauche à droite. */
  private wave = 0;
  private waveAt = -1e9;
  private sink = 0;
  private sinkAt = -1e9;

  constructor(private readonly scene: Phaser.Scene) {}

  event(e: EventOf<'obstacle'>): void {
    if (e.phase === 'grow') this.grow(e);
    else this.fall(e.id);
  }

  private grow(e: EventOf<'obstacle'>): void {
    const s = this.scene;
    const x = e.x * SCALE;
    // Le pied du sapin un peu sous le centre de l'obstacle : le feuillage couvre le disque bloqué.
    const y = (e.y + e.radius * 0.6) * SCALE;
    const key = `fx_img_${e.visual}`;
    const height = e.radius * 4.5 * SCALE;
    let item: Phaser.GameObjects.Image | Phaser.GameObjects.Graphics;
    if (s.textures.exists(key)) {
      // Échelle de la charte : 1 pixel d'art = 4 px écran.
      const img = s.add.image(x, y, key).setOrigin(0.5, 0.95).setScale(SCALE);
      item = img;
    } else {
      const g = s.add.graphics({ x, y });
      const w = height * 0.7;
      g.fillStyle(0x000000, 1).fillTriangle(-w / 2 - 4, -height * 0.2 + 4, w / 2 + 4, -height * 0.2 + 4, 0, -height - 4);
      g.fillStyle(0x2a6a3a, 1).fillTriangle(-w / 2, -height * 0.2, w / 2, -height * 0.2, 0, -height);
      g.fillStyle(0x6a4a2a, 1).fillRect(-6, -height * 0.2, 12, height * 0.2);
      item = g;
    }
    item.setDepth(y * 0.01);
    // Les sapins d'une même haie poussent l'un après l'autre, de gauche à droite : ils sortent du sol.
    const now = s.time.now;
    this.wave = now - this.waveAt < 50 ? this.wave + 1 : 0;
    this.waveAt = now;
    const delay = this.wave * 35;
    const base = item.scaleY;
    item.setScale(item.scaleX, 0.001);
    s.tweens.add({ targets: item, scaleY: base, duration: 260, delay, ease: 'Back.easeOut' });
    this.clods(x, y, delay);
    if (this.wave === 0) s.cameras.main.shake(260, 0.005);
    this.items.set(e.id, item);
  }

  /** Mottes de neige soulevées au pied. */
  private clods(x: number, y: number, delay: number): void {
    const s = this.scene;
    for (let k = 0; k < 6; k++) {
      const clod = s.add.rectangle(x, y, 8, 8, 0xffffff).setStrokeStyle(2, 0x000000).setDepth(y * 0.01 + 0.001).setAlpha(0);
      const a = -Math.PI / 2 + (k - 2.5) * 0.45;
      s.tweens.add({
        targets: clod,
        alpha: { from: 1, to: 0 },
        x: x + Math.cos(a) * 60,
        y: { from: y, to: y + Math.sin(a) * 40 + 20 },
        duration: 500,
        delay,
        ease: 'Quad.easeOut',
        onComplete: () => clod.destroy(),
      });
    }
  }

  private fall(id: number): void {
    const item = this.items.get(id);
    if (!item) return;
    this.items.delete(id);
    // Le mur rentre sous la neige, sapin après sapin, dans l'ordre où il a poussé.
    const now = this.scene.time.now;
    this.sink = now - this.sinkAt < 50 ? this.sink + 1 : 0;
    this.sinkAt = now;
    const delay = this.sink * 40;
    this.scene.tweens.add({ targets: item, scaleY: 0.001, duration: 280, delay, ease: 'Back.easeIn', onComplete: () => item.destroy() });
    this.clods(item.x, item.y, delay + 180);
  }
}
