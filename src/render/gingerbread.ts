// Matière « pain d'épice » du rideau (thème Noël, art.menu.curtainStyle « gingerbread ») : pâte et glaçage dessinés
// en pixels par code, aux couleurs des cartes du thème (art.menu.card), posés à l'échelle de la charte (1 px d'art = 4 px).
// Rien n'est tiré au hasard à l'exécution : le motif est le même à chaque lecture.
import type Phaser from 'phaser';

/** 1 pixel d'art = 4 px écran (CHARTE.pixelScale). */
export const GINGER_SCALE = 4;

/** Couleurs relevées sur la carte pain d'épice du thème (ui/card.png). */
const DOUGH = '#c87634';
const DOUGH_LIGHT = '#d68b48';
const DOUGH_DARK = '#a2541c';
const DOUGH_PORE = '#843a0c';
const ICING = '#fdfefe';
const ICING_SHADE = '#d3d2d2';
const INK = '#000000';

/** Hachage entier → [0, 1) (même famille que les confettis de l'écran de fin). */
function hash01(n: number): number {
  let t = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35) >>> 0;
  return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
}

function canvas(scene: Phaser.Scene, key: string, w: number, h: number, draw: (px: (x: number, y: number, c: string) => void) => void): string {
  if (scene.textures.exists(key)) return key;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw((x, y, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 1, 1);
  });
  scene.textures.addCanvas(key, c);
  return key;
}

/** Pâte : aplat cuit, reflets plus clairs et petits trous de cuisson plus sombres (tuile de 32 × 32 px d'art). */
export function doughTexture(scene: Phaser.Scene): string {
  return canvas(scene, 'ginger_dough', 32, 32, (px) => {
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) px(x, y, DOUGH);
    for (let i = 0; i < 26; i++) {
      // Reflets en petits traits de 2 px, pores d'un pixel avec leur ombre portée.
      const x = Math.floor(hash01(i * 3 + 1) * 32);
      const y = Math.floor(hash01(i * 3 + 2) * 32);
      if (i % 2) {
        px(x, y, DOUGH_LIGHT);
        px((x + 1) % 32, y, DOUGH_LIGHT);
      } else {
        px(x, y, DOUGH_PORE);
        px(x, (y + 1) % 32, DOUGH_DARK);
      }
    }
  });
}

/** Trait de glaçage en zigzag, comme le pourtour des cartes (tuile de 12 × 7 px d'art, fond transparent). */
export function icingZigzagTexture(scene: Phaser.Scene): string {
  return canvas(scene, 'ginger_icing_zigzag', 12, 7, (px) => {
    for (let x = 0; x < 12; x++) {
      const k = x < 6 ? x / 6 : (12 - x) / 6;
      const y = 1 + Math.round(k * 3);
      px(x, y, ICING);
      px(x, y + 1, ICING);
      px(x, y + 2, ICING_SHADE);
    }
  });
}

/**
 * Bord en glaçage épais (tuile de 16 × 12 px d'art) : bande blanche cernée de noir, coulures vers le bas (« drip »,
 * bas du pan haut) ou bosses vers le haut (« cap », haut du pan bas, comme la neige au sommet des cartes).
 */
export function icingEdgeTexture(scene: Phaser.Scene, kind: 'drip' | 'cap'): string {
  return canvas(scene, `ginger_icing_${kind}`, 16, 12, (px) => {
    // Profondeur du glaçage par colonne, mesurée depuis le bord du pan.
    const depth = [5, 5, 6, 8, 9, 8, 6, 5, 5, 5, 6, 7, 10, 7, 6, 5];
    for (let x = 0; x < 16; x++) {
      const d = kind === 'drip' ? depth[x] : depth[(x + 8) % 16] - 2;
      for (let k = 0; k < 12; k++) {
        if (kind === 'drip') {
          // Haut de la tuile = intérieur du pan : le glaçage couvre les rangées 0..d-1 (coulures comprises), bord noir dessous.
          if (k < d) px(x, k, k === d - 1 ? ICING_SHADE : ICING);
          else if (k === d) px(x, k, INK);
        } else {
          // Bas de la tuile = intérieur du pan : le glaçage monte depuis le bas sur d + 2 rangées, bord noir au-dessus.
          const top = 11 - (d + 2);
          if (k > top) px(x, k, k === 11 ? ICING_SHADE : ICING);
          else if (k === top) px(x, k, INK);
        }
      }
    }
  });
}
