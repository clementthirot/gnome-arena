// Onomatopées de bande dessinée (AÏE !, SPLOTCH !, BOUM !…) : toutes en petit, à la même taille,
// pour ponctuer l'action sans la masquer. Taille et fréquence : staging.comic du manifeste.
import type Phaser from 'phaser';
import { manifest } from './manifest';
import { rand } from './random';
import { textStyle } from './text';

/** Onomatopée qui jaillit puis s'efface, en coordonnées écran. */
export function comicWord(scene: Phaser.Scene, x: number, y: number, text: string, color: string, rnd: () => number = rand, tilt = 10): Phaser.GameObjects.Text {
  const size = manifest.staging.comic.size;
  const t = scene.add
    .text(x, y, text, textStyle(size, color))
    .setOrigin(0.5)
    .setDepth(9850)
    .setAngle(rnd() * tilt * 2 - tilt)
    .setScale(0.3);
  // Jamais sous le rail des boutons ni hors de l'écran (plan large).
  t.x = Math.min(Math.max(t.x, 60 + t.width / 2), 880 - t.width / 2);
  scene.tweens.add({ targets: t, scale: 1, duration: 140, ease: 'Back.easeOut' });
  scene.tweens.add({ targets: t, alpha: 0, y: t.y - 16, delay: 520, duration: 300, onComplete: () => t.destroy() });
  return t;
}
