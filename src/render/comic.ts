// Onomatopées de bande dessinée (AÏE !, SPLOTCH !, BOUM !…) : très petites, très brèves, et jamais plus de
// CHARTE.comic.maxLive à l'écran en même temps (brief du 29/11) ; au-delà, la nouvelle est simplement omise.
// Taille : staging.comic du manifeste ; durées et plafond : charte.
import type Phaser from 'phaser';
import { CHARTE } from './charte';
import { manifest } from './manifest';
import { rand } from './random';
import { textStyle } from './text';

const live = new Set<Phaser.GameObjects.Text>();

/** Onomatopée qui jaillit puis s'efface, en coordonnées écran ; undefined si l'écran en montre déjà assez. */
export function comicWord(scene: Phaser.Scene, x: number, y: number, text: string, color: string, rnd: () => number = rand, tilt = 10): Phaser.GameObjects.Text | undefined {
  // Le tirage d'inclinaison a lieu même quand le mot est omis : le flux aléatoire ne dépend pas du plafond.
  const angle = tilt > 0 ? rnd() * tilt * 2 - tilt : 0;
  for (const t of live) if (!t.active || t.scene !== scene) live.delete(t);
  if (live.size >= CHARTE.comic.maxLive) return undefined;
  const c = CHARTE.comic;
  const t = scene.add
    .text(x, y, text, textStyle(manifest.staging.comic.size, color))
    .setOrigin(0.5)
    .setDepth(9850)
    .setAngle(angle)
    .setScale(0.3);
  live.add(t);
  // Jamais sous le rail des boutons ni hors de l'écran (plan large).
  t.x = Math.min(Math.max(t.x, 60 + t.width / 2), 880 - t.width / 2);
  scene.tweens.add({ targets: t, scale: 1, duration: c.popMs, ease: 'Back.easeOut' });
  scene.tweens.add({
    targets: t,
    alpha: 0,
    y: t.y - 12,
    delay: c.popMs + c.holdMs,
    duration: c.fadeMs,
    onComplete: () => {
      live.delete(t);
      t.destroy();
    },
  });
  return t;
}
