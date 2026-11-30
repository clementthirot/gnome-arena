// Unités mortes (brief du 29/11, chantier 2) : silhouettes grisées. La transparence seule ne suffit pas sur des
// sprites sombres : le corps passe sur une copie désaturée de sa feuille de sprites (mêmes images, mêmes noms),
// créée une fois par feuille, puis devient plus transparent (charte : corpse).
import type Phaser from 'phaser';
import { CHARTE } from './charte';
import { derivedTexture } from './recolor';

/** Clé de la copie grisée d'une texture (créée au besoin, avec les mêmes images que l'originale). */
export function greyTexture(scene: Phaser.Scene, key: string): string | undefined {
  const k = CHARTE.corpse.grey;
  return derivedTexture(scene, key, `${key}__grey`, (d) => {
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      // Gris un peu relevé : les sprites sombres deviennent des silhouettes grises, pas des taches noires.
      const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
      const g = 70 + l * 0.6;
      d[i] = d[i] + (g - d[i]) * k;
      d[i + 1] = d[i + 1] + (g - d[i + 1]) * k;
      d[i + 2] = d[i + 2] + (g - d[i + 2]) * k;
    }
  });
}

/** Le corps devient une silhouette grisée et plus transparente (sans toucher à sa pose). */
export function greyCorpse(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, fadeMs = 250): void {
  if (!sprite.active) return;
  sprite.anims.stop();
  sprite.clearTint();
  const key = sprite.texture.key;
  if (!key.endsWith('__grey')) {
    const grey = greyTexture(scene, key);
    if (grey) sprite.setTexture(grey, sprite.frame.name);
  }
  scene.tweens.add({ targets: sprite, alpha: CHARTE.corpse.alpha, duration: fadeMs });
  // Audit de lisibilité : après quelques secondes, le corps fond dans la neige (plus de tapis de cadavres en fin de combat).
  const { meltAfterMs, meltMs } = CHARTE.corpse;
  scene.time.delayedCall(fadeMs + meltAfterMs, () => {
    if (!sprite.active) return;
    sprite.setData('melt', true);
    scene.tweens.add({ targets: sprite, alpha: 0, duration: meltMs, ease: 'Quad.easeIn', onComplete: () => sprite.setVisible(false) });
  });
}
