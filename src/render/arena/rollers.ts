// Bûches qui dévalent (rouleaux de la simulation, effet « roller ») : l'image suit la position simulée à chaque tick,
// couchée en travers de sa course, avec un léger roulis, une ombre et une traînée de neige. Le terrain tremble à
// l'entrée. Image fx_img_<visual> à l'échelle de la charte (×4) ; sans image, un rondin dessiné.
import Phaser from 'phaser';
import type { Particle } from '../animations';
import { rand } from '../random';
import type { ArenaScene } from '../scenes/ArenaScene';
import { SCALE } from './constants';

interface View {
  body: Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle;
  shadow: Phaser.GameObjects.Ellipse;
  base: number;
}

export class Rollers {
  private readonly views = new Map<number, View>();

  constructor(
    private readonly s: ArenaScene,
    private readonly particles: Particle[],
  ) {}

  /** Appelé à chaque tick : crée, place et retire les bûches selon la simulation. */
  tick(): void {
    const s = this.s;
    const live = new Set<number>();
    for (const r of s.battle.rollers) {
      live.add(r.id);
      let v = this.views.get(r.id);
      if (!v) {
        const key = `fx_img_${r.effect.visual}`;
        const body = s.textures.exists(key)
          ? s.add.image(0, 0, key).setScale(SCALE)
          : s.add.rectangle(0, 0, r.effect.radius * 2 * SCALE, r.effect.radius * SCALE, 0x7a4a24).setStrokeStyle(4, 0x000000);
        // Couchée en travers de sa course : elle roule sur sa longueur.
        body.setRotation(Math.atan2(r.dy, r.dx) + Math.PI / 2);
        const shadow = s.add.ellipse(0, 0, r.effect.radius * 2.2 * SCALE, r.effect.radius * 0.9 * SCALE, 0x000000, 0.25);
        v = { body, shadow, base: body.scaleY };
        this.views.set(r.id, v);
        s.cameras.main.shake(220, 0.006);
      }
      const x = r.x * SCALE;
      const y = r.y * SCALE;
      // Roulis : petit rebond au rythme de la distance parcourue.
      const bob = Math.abs(Math.sin(r.travelled / (r.effect.radius * 0.8))) * 2 * SCALE;
      v.shadow.setPosition(x, y + r.effect.radius * 0.5 * SCALE).setDepth(y * 0.01 - 0.001);
      v.body.setPosition(x, y - bob).setDepth(y * 0.01 + 0.002);
      // Traînée de neige soulevée derrière elle.
      if (this.particles.length < 380 && rand() < 0.7) {
        const side = (rand() - 0.5) * 2 * r.effect.radius;
        this.particles.push({
          x: r.x - r.dx * r.effect.radius * 0.6 - r.dy * side,
          y: r.y - r.dy * r.effect.radius * 0.6 + r.dx * side,
          vx: (rand() - 0.5) * 30 - r.dx * 20,
          vy: -20 - rand() * 30,
          life: 0.6,
          maxLife: 0.6,
          color: 0xffffff,
          size: rand() < 0.5 ? 2 : 1,
        });
      }
    }
    for (const [id, v] of this.views) {
      if (live.has(id)) continue;
      this.views.delete(id);
      this.s.tweens.add({ targets: [v.body, v.shadow], alpha: 0, duration: 300, onComplete: () => (v.body.destroy(), v.shadow.destroy()) });
    }
  }
}
