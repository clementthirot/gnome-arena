// Unités mortes (brief du 29/11, chantier 2) : silhouettes grisées. La transparence seule ne suffit pas sur des
// sprites sombres : le corps passe sur une copie désaturée de sa feuille de sprites (mêmes images, mêmes noms),
// créée une fois par feuille, puis devient plus transparent (charte : corpse).
import type Phaser from 'phaser';
import { CHARTE } from './charte';

/** Clé de la copie grisée d'une texture (créée au besoin, avec les mêmes images que l'originale). */
export function greyTexture(scene: Phaser.Scene, key: string): string | undefined {
  const grey = `${key}__grey`;
  if (scene.textures.exists(grey)) return grey;
  const src = scene.textures.get(key);
  const img = src?.getSourceImage() as HTMLImageElement | HTMLCanvasElement | undefined;
  if (!img || !img.width) return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = data.data;
  const k = CHARTE.corpse.grey;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    // Gris un peu relevé : les sprites sombres deviennent des silhouettes grises, pas des taches noires.
    const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
    const g = 70 + l * 0.6;
    d[i] = d[i] + (g - d[i]) * k;
    d[i + 1] = d[i + 1] + (g - d[i + 1]) * k;
    d[i + 2] = d[i + 2] + (g - d[i + 2]) * k;
  }
  ctx.putImageData(data, 0, 0);
  const t = scene.textures.addCanvas(grey, canvas);
  if (!t) return undefined;
  for (const name of src.getFrameNames()) {
    const f = src.get(name);
    t.add(name, 0, f.cutX, f.cutY, f.cutWidth, f.cutHeight);
  }
  return grey;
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
}
