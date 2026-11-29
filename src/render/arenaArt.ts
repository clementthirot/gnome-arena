// Décor de l'arène dessiné en pixel art à la résolution monde (270 x 480), aux couleurs du biome.
import type { BiomeDef } from '../data/schema';
import type { FieldRect } from '../sim/types';

/** Petit aléa déterministe propre au décor, pour que l'arène ne change pas d'un combat à l'autre. */
function decorRandom(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Ordonnée des pieds des supporters d'une rangée (0 = bord du terrain) : partagée par la foule et les marches des gradins. */
export function standRowY(field: FieldRect, stand: 'top' | 'bottom', row: number): number {
  return stand === 'top' ? field.y - 8 - row * 9 : field.y + field.height + 14 + row * 9;
}

/** Habillage facultatif du décor (manifeste art.steps, art.wallStripes). */
export interface ArenaStyle {
  /**
   * Gradins en marches : la texture art.stands (sans teinte) fait le dessus de chaque marche, un liseré de glaçage
   * à gouttes borde son nez, la contremarche est assombrie et des bonbons sont posés sur le glaçage.
   */
  steps?: { icing: string; candies: string[]; riser: string };
  /** Muret rayé en diagonale (sucre d'orge) au lieu de la pierre. */
  wallStripes?: [string, string];
  /** Gradins et muret salis (suie, gadoue) au-dessus de cette ordonnée de coupure : côté vilains du sol partagé. */
  dirtyStands?: { splitY: number };
}

/**
 * groundTile : tuile PixelLab facultative (manifeste art.grounds) répétée sur le terrain à la place des mouchetures.
 * standsTile : texture PixelLab des gradins (art.stands), teintée à la couleur des gradins du biome (sauf en marches).
 */
export function drawArenaBackground(
  width: number,
  height: number,
  field: FieldRect,
  biome: BiomeDef,
  groundTile?: CanvasImageSource,
  standsTile?: CanvasImageSource,
  style: ArenaStyle = {},
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const rnd = decorRandom(7);
  const p = biome.palette;

  // Gradins : rangées de pierre.
  ctx.fillStyle = p.backdrop;
  ctx.fillRect(0, 0, width, height);
  for (let y = 0; y < height; y += 9) {
    ctx.fillStyle = (y / 9) % 2 ? p.stands[0] : p.stands[1];
    ctx.fillRect(0, y, width, 8);
    ctx.fillStyle = p.standsLine;
    ctx.fillRect(0, y + 8, width, 1);
  }
  const stands = standsTile && ctx.createPattern(standsTile, 'repeat');
  if (stands && style.steps) {
    ctx.fillStyle = stands;
    ctx.fillRect(0, 0, width, height);
    drawSteps(ctx, width, field, p.standsLine, style.steps);
  } else if (stands) {
    // La pierre garde son relief (luminosité) et prend la teinte des gradins du biome.
    ctx.fillStyle = p.stands[0];
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'luminosity';
    ctx.fillStyle = stands;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
  }

  // Muret autour du terrain.
  const wall = 4;
  ctx.fillStyle = p.wall;
  ctx.fillRect(field.x - wall, field.y - wall, field.width + wall * 2, field.height + wall * 2);
  if (style.wallStripes) {
    // Sucre d'orge : bandes diagonales de 3 px, liseré sombre côté gradins.
    for (let y = field.y - wall; y < field.y + field.height + wall; y++) {
      for (let x = field.x - wall; x < field.x + field.width + wall; x++) {
        const inside = x >= field.x && x < field.x + field.width && y >= field.y && y < field.y + field.height;
        if (inside) continue;
        ctx.fillStyle = style.wallStripes[Math.floor((x + y) / 3) % 2];
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.strokeStyle = p.wallDark;
    ctx.lineWidth = 1;
    ctx.strokeRect(field.x - wall - 0.5, field.y - wall - 0.5, field.width + wall * 2 + 1, field.height + wall * 2 + 1);
  } else {
    ctx.fillStyle = p.wallDark;
    for (let x = field.x - wall; x < field.x + field.width + wall; x += 6) {
      ctx.fillRect(x, field.y - wall, 1, wall);
      ctx.fillRect(x + 3, field.y + field.height, 1, wall);
    }
  }

  if (style.dirtyStands) soilStands(ctx, width, field, style.dirtyStands.splitY, rnd);

  // Sol du terrain : tuile répétée si fournie, sinon mouchetures et quelques cailloux.
  ctx.fillStyle = p.ground;
  ctx.fillRect(field.x, field.y, field.width, field.height);
  const pattern = groundTile && ctx.createPattern(groundTile, 'repeat');
  if (pattern) {
    pattern.setTransform?.(new DOMMatrix().translate(field.x, field.y));
    ctx.fillStyle = pattern;
    ctx.fillRect(field.x, field.y, field.width, field.height);
  } else {
    for (let i = 0; i < field.width * field.height * 0.08; i++) {
      ctx.fillStyle = p.speckles[Math.floor(rnd() * p.speckles.length)];
      ctx.fillRect(field.x + Math.floor(rnd() * field.width), field.y + Math.floor(rnd() * field.height), 1, 1);
    }
    for (let i = 0; i < 40; i++) {
      const x = field.x + Math.floor(rnd() * (field.width - 2));
      const y = field.y + Math.floor(rnd() * (field.height - 2));
      ctx.fillStyle = p.pebble;
      ctx.fillRect(x, y, 2, 1);
      ctx.fillStyle = p.pebbleLight;
      ctx.fillRect(x, y - 1, 1, 1);
    }
    // Volcan : fissures de lave ; neige : plaques de glace.
    if (biome.ambient === 'embers' || biome.ambient === 'snow') {
      ctx.fillStyle = biome.ambient === 'embers' ? '#ff6a2a' : '#c8e0f8';
      for (let i = 0; i < 14; i++) {
        let x = field.x + Math.floor(rnd() * field.width);
        let y = field.y + Math.floor(rnd() * field.height);
        for (let k = 0; k < 8; k++) {
          ctx.fillRect(x, y, biome.ambient === 'snow' ? 3 : 1, 1);
          x += Math.floor(rnd() * 3) - 1;
          y += 1;
        }
      }
    }
  }
  // Ligne médiane discrète.
  ctx.fillStyle = p.line;
  const mid = Math.round(field.y + field.height / 2);
  for (let x = field.x + 2; x < field.x + field.width - 2; x += 4) ctx.fillRect(x, mid, 2, 1);
  return canvas;
}

/**
 * Marches des gradins, calées sur les rangées de supporters (standRowY) : dessus en biscuit (la texture déjà posée),
 * nez de marche glacé avec des gouttes, contremarche sombre, bonbons sur le glaçage. Les côtés gardent le biscuit,
 * bordé d'un glaçage vertical le long du muret.
 */
function drawSteps(ctx: CanvasRenderingContext2D, width: number, field: FieldRect, line: string, steps: NonNullable<ArenaStyle['steps']>): void {
  const wall = 4;
  const row = (y: number, index: number) => {
    // y : nez de marche juste sous les pieds de la rangée.
    ctx.fillStyle = steps.riser;
    ctx.fillRect(0, y + 1, width, 2);
    ctx.fillStyle = line;
    ctx.fillRect(0, y + 2, width, 1);
    ctx.fillStyle = steps.icing;
    ctx.fillRect(0, y, width, 1);
    // Gouttes de glaçage qui coulent sur la contremarche, irrégulières mais fixes.
    for (let x = (index * 5) % 7; x < width; x += 7) {
      const drop = 1 + ((x * 7 + index * 3) % 3 === 0 ? 1 : 0);
      ctx.fillRect(x, y + 1, 2, drop);
    }
    // Bonbons posés sur le nez de la marche (2 x 2, reflet clair).
    steps.candies.forEach((color, k) => {
      for (let x = 6 + index * 11 + k * 13; x < width; x += 13 * steps.candies.length + 5) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y - 1, 2, 2);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y - 1, 1, 1);
      }
    });
  };
  // Haut : rangées vers le haut depuis le bord du terrain ; bas : vers le bas.
  for (let i = 0, y = standRowY(field, 'top', 0) + 1; y > -3; i++, y -= 9) row(y, i);
  for (let i = 0, y = standRowY(field, 'bottom', 0) + 1; y < field.y + field.height + 200; i++, y += 9) row(y, i + 3);
  // Côtés : glaçage vertical le long du muret entre les deux tribunes, et sous le muret du bas.
  ctx.fillStyle = steps.icing;
  const top = standRowY(field, 'top', 0) + 3;
  const bottom = field.y + field.height + wall;
  ctx.fillRect(field.x - wall - 2, top, 1, bottom - top + 2);
  ctx.fillRect(field.x + field.width + wall + 1, top, 1, bottom - top + 2);
  ctx.fillRect(field.x - wall - 2, bottom + 1, field.width + wall * 2 + 4, 1);
}

/**
 * Moitié haute des gradins et du muret salie : teinte suie (multiply), traînées de gadoue et grains de charbon.
 * Le terrain est exclu (il a son propre sol partagé). Déterministe : même décor à chaque combat.
 */
function soilStands(ctx: CanvasRenderingContext2D, width: number, field: FieldRect, splitY: number, rnd: () => number): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, splitY);
  ctx.rect(field.x, field.y, field.width, field.height);
  ctx.clip('evenodd');
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = '#6c5e56';
  ctx.fillRect(0, 0, width, splitY);
  ctx.globalCompositeOperation = 'source-over';
  // Congères de gadoue grise posées sur les marches (ovales irréguliers, liseré sombre dessous).
  for (let i = 0; i < width * splitY * 0.0016; i++) {
    const x = Math.floor(rnd() * width);
    const y = Math.floor(rnd() * splitY);
    const w = 4 + Math.floor(rnd() * 7);
    ctx.fillStyle = '#3a332f';
    ctx.fillRect(x + 1, y + 2, w - 1, 1);
    ctx.fillStyle = rnd() < 0.5 ? '#8c847c' : '#7a7068';
    ctx.fillRect(x + 1, y, w - 2, 2);
    ctx.fillRect(x, y + 1, w, 1);
    ctx.fillStyle = '#a49b92';
    ctx.fillRect(x + 2, y, Math.max(1, w - 5), 1);
  }
  for (let i = 0; i < width * splitY * 0.012; i++) {
    ctx.fillStyle = rnd() < 0.7 ? '#1d1a1c' : '#3a332f';
    ctx.fillRect(Math.floor(rnd() * width), Math.floor(rnd() * splitY), 1, 1);
  }
  ctx.restore();
}
