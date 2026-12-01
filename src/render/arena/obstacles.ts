// Sapins qui sortent de terre (obstacles de la simulation, effet « obstacle ») : le sapin jaillit en 0,4 s avec une
// gerbe de neige, reste planté (trié en profondeur avec les unités, comme elles par y), puis bascule et s'efface quand
// la simulation le fait tomber. Image fx_img_<visual> du manifeste ; sans image, un sapin dessiné en triangles.
import Phaser from 'phaser';
import type { EventOf } from './events';
import { SCALE } from './constants';

export class Obstacles {
  private readonly items = new Map<number, Phaser.GameObjects.Image | Phaser.GameObjects.Graphics>();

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
    const base = item.scaleY;
    item.setScale(item.scaleX, base * 0.1);
    s.tweens.add({ targets: item, scaleY: base, duration: 400, ease: 'Back.easeOut' });
    s.cameras.main.shake(140, 0.004);
    this.items.set(e.id, item);
  }

  private fall(id: number): void {
    const item = this.items.get(id);
    if (!item) return;
    this.items.delete(id);
    const dir = id % 2 ? 1 : -1;
    this.scene.tweens.add({ targets: item, angle: dir * 80, alpha: 0, duration: 650, ease: 'Quad.easeIn', onComplete: () => item.destroy() });
  }
}
