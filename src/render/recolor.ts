// Recoloration d'une sheet au chargement (règle d'économie d'assets : recolorer avant de générer).
// Une règle vise une plage de teintes (degrés) parmi les pixels assez saturés ; les blancs, gris et noirs
// (contour, barbe, glaçage) ne bougent pas. La première règle qui s'applique gagne.
import type Phaser from 'phaser';

export interface RecolorRule {
  /** Plage de teintes visée, en degrés ; [330, 30] passe par 0 (les rouges). */
  hue: [number, number];
  /** Teinte imposée (degrés), sinon décalage. */
  to?: number;
  shift?: number;
  sat?: number;
  light?: number;
  /** Saturation minimale d'un pixel pour être recoloré (défaut 0.15). */
  minSat?: number;
  /** Plage de luminosité visée (0-1). */
  minLight?: number;
  maxLight?: number;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
}

/** Applique les règles à des pixels RGBA (en place). */
export function recolorPixels(d: Uint8ClampedArray, rules: readonly RecolorRule[]): void {
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    let [h, s, l] = rgbToHsl(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
    const rule = rules.find((r) => s >= (r.minSat ?? 0.15) && l >= (r.minLight ?? 0) && l <= (r.maxLight ?? 1) && (r.hue[0] <= r.hue[1] ? h >= r.hue[0] && h <= r.hue[1] : h >= r.hue[0] || h <= r.hue[1]));
    if (!rule) continue;
    if (rule.to !== undefined) h = rule.to;
    h = (((h + (rule.shift ?? 0)) % 360) + 360) % 360;
    s = Math.min(1, s * (rule.sat ?? 1));
    l = Math.min(1, l * (rule.light ?? 1));
    const [r, g, b] = hslToRgb(h, s, l);
    d[i] = r * 255;
    d[i + 1] = g * 255;
    d[i + 2] = b * 255;
  }
}

/** Copie d'une texture passée par `paint` (mêmes images, mêmes noms), créée une fois sous la clé `out`. */
export function derivedTexture(scene: Phaser.Scene, key: string, out: string, paint: (d: Uint8ClampedArray) => void): string | undefined {
  if (scene.textures.exists(out)) return out;
  const src = scene.textures.get(key);
  const img = src?.getSourceImage() as HTMLImageElement | HTMLCanvasElement | undefined;
  if (!img || !img.width) return undefined;
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
  paint(data.data);
  ctx.putImageData(data, 0, 0);
  const t = scene.textures.addCanvas(out, canvas);
  if (!t) return undefined;
  for (const name of src.getFrameNames()) {
    const f = src.get(name);
    t.add(name, 0, f.cutX, f.cutY, f.cutWidth, f.cutHeight);
  }
  return out;
}

/** Recolore une sheet chargée en place : la texture garde sa clé et ses images (les animations la retrouvent). */
export function recolorInPlace(scene: Phaser.Scene, key: string, rules: readonly RecolorRule[]): void {
  const tmp = derivedTexture(scene, key, `${key}__recolor`, (d) => recolorPixels(d, rules));
  if (!tmp) return;
  const canvas = scene.textures.get(tmp).getSourceImage() as HTMLCanvasElement;
  const frames = scene.textures.get(key).getFrameNames().map((n) => {
    const f = scene.textures.get(key).get(n);
    return { n, x: f.cutX, y: f.cutY, w: f.cutWidth, h: f.cutHeight };
  });
  scene.textures.remove(key);
  scene.textures.remove(tmp);
  const t = scene.textures.addCanvas(key, canvas)!;
  for (const f of frames) t.add(f.n, 0, f.x, f.y, f.w, f.h);
}

/**
 * Noir et blanc contrasté (mode Giga de Chad) : mêmes images, en niveaux de gris poussés vers le noir et le blanc,
 * contour noir intact.
 */
export function monoTexture(scene: Phaser.Scene, key: string): string | undefined {
  return derivedTexture(scene, key, `${key}__mono`, (d) => {
    for (let i = 0; i < d.length; i += 4) {
      if (!d[i + 3]) continue;
      const l = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) / 255;
      // Courbe en S : les ombres plongent, les lumières éclatent.
      const c = l < 0.5 ? 2 * l * l : 1 - 2 * (1 - l) * (1 - l);
      const g = Math.round(Math.min(1, c * 1.15) * 255);
      d[i] = d[i + 1] = d[i + 2] = g;
    }
  });
}
