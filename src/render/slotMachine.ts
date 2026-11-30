// Machine à sous : un rouleau qui fait défiler des icônes d'accessoires, ralentit et s'arrête
// sur une option imposée. Le résultat ne doit rien au hasard : il sort du vote (ou de la carte),
// et le défilement lui-même est réglé d'avance (même seed = même vidéo).
// Partagée par la révélation d'ouverture (reveal.ts) et la carte de vote de fin (ResultScene).
import type Phaser from 'phaser';
import { sound } from './audio';
import { FRAME_INSET, goldFrame } from './frame';
import { manifest } from './manifest';
import { drawAccessory } from './placeholders';
import { textStyle } from './text';

/** Texture d'un accessoire du manifeste : l'image si elle a chargé, sinon son dessin de secours. */
export function accessoryTexture(scene: Phaser.Scene, visual: string): string | undefined {
  const entry = manifest.accessories[visual];
  if (!entry) return undefined;
  if (entry.type === 'image' && scene.textures.exists(`acc_img_${visual}`)) return `acc_img_${visual}`;
  const shape = entry.type === 'placeholder' ? entry : entry.placeholder;
  if (!shape) return undefined;
  const key = `acc_tex_${visual}`;
  if (!scene.textures.exists(key)) scene.textures.addCanvas(key, drawAccessory(shape.kind, shape.color, shape.accent));
  return key;
}

/** Toutes les icônes d'accessoires du manifeste, dans l'ordre du fichier (pour faire défiler un rouleau). */
export function accessoryReel(scene: Phaser.Scene): string[] {
  return Object.keys(manifest.accessories).flatMap((k) => accessoryTexture(scene, k) ?? []);
}

/** Met une icône à la taille voulue (px écran), quelle que soit la résolution de sa texture. */
export function fitIcon(img: Phaser.GameObjects.Image, size: number): void {
  const frame = img.frame;
  img.setScale(size / Math.max(frame.width, frame.height, 1));
}

export interface ReelOptions {
  x: number;
  y: number;
  /** Côté de la fenêtre du rouleau (px écran). */
  size: number;
  depth: number;
  /** Icônes qui défilent, dans l'ordre. */
  pool: string[];
  /** Icône finale, imposée. */
  target: string;
  /** Départ du défilement, après l'apparition (ms). */
  delay?: number;
  /** Nombre d'icônes qui défilent avant l'arrêt. */
  spins?: number;
  /** Durée du premier pas (ms) et allongement à chaque pas (ms) : le rouleau ralentit. */
  firstStep?: number;
  stepGrowth?: number;
  /** Décalage du défilement dans pool (deux rouleaux côte à côte ne montrent pas la même icône). */
  offset?: number;
  /** Tic à chaque icône et « ding » à l'arrêt. */
  sound?: boolean;
  onStop?: () => void;
  /** Image des textures à planche (portraits de héros : image 0 = vue de face) ; absent = texture entière. */
  frame?: number;
  /** false : pas d'étiquette de rareté sous l'objet (portraits de héros). */
  tag?: boolean;
  /** Cadeaux : rareté de l'objet (lueur, rayons, étincelles, étiquette) ; absent = commun. */
  rarity?: Rarity;
}

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
const RARITY_COLOR: Record<Rarity, number> = { common: 0xc8c8d4, rare: 0x4aa8ff, epic: 0xb45cff, legendary: 0xffb02e };
const RARITY_RANK: Record<Rarity, number> = { common: 0, rare: 1, epic: 2, legendary: 3 };

export interface Reel {
  container: Phaser.GameObjects.Container;
  icon: Phaser.GameObjects.Image;
  /** Instant de l'arrêt, en ms depuis l'appel. */
  stopsAt: number;
}

/** Rouleau dans son cadre (placeholder dessiné, ou image `staging.reveal.slot.frame` du manifeste). */
export function spinReel(scene: Phaser.Scene, o: ReelOptions): Reel {
  const cfg = manifest.staging.reveal.slot;
  const { size } = o;
  const spins = o.spins ?? 14;
  const first = o.firstStep ?? 45;
  const growth = o.stepGrowth ?? 11;
  const delay = o.delay ?? 0;
  const container = scene.add.container(o.x, o.y).setDepth(o.depth);
  // Le cadre doré commun des écrans de fin, de côté size.
  const frame = goldFrame(scene, 0, 0, size, size);
  // L'icône tient dans le fond sombre du cadre, sans toucher le liseré.
  const iconSize = frame ? size - 2 * FRAME_INSET.x - 4 : size * 0.72;
  if (frame) {
    container.add(frame);
  } else {
    const pad = Math.round(size * 0.12);
    const g = scene.add.graphics();
    g.fillStyle(0x000000, 1).fillRect(-size / 2 - pad - 6, -size / 2 - pad - 6, size + 2 * pad + 12, size + 2 * pad + 12);
    g.fillStyle(hex(cfg.frame), 1).fillRect(-size / 2 - pad, -size / 2 - pad, size + 2 * pad, size + 2 * pad);
    g.fillStyle(0x000000, 1).fillRect(-size / 2 - 6, -size / 2 - 6, size + 12, size + 12);
    g.fillStyle(hex(cfg.window), 1).fillRect(-size / 2, -size / 2, size, size);
    // Reflet : bande claire en haut de la fenêtre.
    g.fillStyle(0xffffff, 0.08).fillRect(-size / 2, -size / 2, size, size * 0.18);
    container.add(g);
    // Ampoules aux quatre coins du cadre : elles clignotent à l'arrêt.
    const lights = [-1, 1].flatMap((sx) => [-1, 1].map((sy) => scene.add.rectangle((sx * (size + pad)) / 2, (sy * (size + pad)) / 2, pad * 0.6, pad * 0.6, hex(cfg.light)).setStrokeStyle(3, 0x000000)));
    container.add(lights);
    container.setData('lights', lights);
  }
  const pool = o.pool.length ? o.pool : [o.target];
  const offset = o.offset ?? 0;
  const icon = scene.add.image(0, 0, pool[offset % pool.length], o.frame);
  fitIcon(icon, iconSize);
  container.add(icon);

  // Défilement réglé sur l'horloge de la scène (et non une icône par image) : même rythme
  // et même instant d'arrêt quelle que soit la cadence d'affichage.
  const starts: number[] = [];
  let total = 0;
  for (let n = 0; n < spins; n++) {
    starts.push(total);
    total += first + n * growth;
  }
  const show = (n: number) => {
    // L'icône suivante descend dans la fenêtre : impression de défilement sans masque.
    let k = (offset + n + 1) % pool.length;
    // La dernière icône avant l'arrêt n'est jamais la cible (l'arrêt doit se voir).
    if (n === spins - 1 && pool[k] === o.target && pool.length > 1) k = (k + 1) % pool.length;
    const ms = first + n * growth;
    icon.setTexture(pool[k], o.frame);
    fitIcon(icon, iconSize);
    icon.setY(-size * 0.28).setAlpha(0.55);
    scene.tweens.add({ targets: icon, y: 0, alpha: 1, duration: Math.max(20, ms * 0.8) });
    if (o.sound !== false) sound.play('tick');
  };
  // Temps écoulé compté avec le même delta que les minuteries de la scène (time.now peut s'en écarter
  // quand l'affichage rame) : l'arrêt programmé tombe toujours après la dernière icône.
  let elapsed = 0;
  let shown = -1;
  // Une fois l'arrêt joué, plus aucun pas de défilement ne doit changer l'icône (les deux horloges peuvent diverger).
  let stopped = false;
  const roll = (_time?: number, delta = 0) => {
    if (stopped || !icon.active) return;
    elapsed += delta;
    let n = shown;
    while (n + 1 < spins && starts[n + 1] <= elapsed) n++;
    if (n !== shown) show((shown = n));
  };
  const off = () => scene.events.off('update', roll);
  scene.events.once('shutdown', off);
  scene.time.delayedCall(delay, () => {
    roll();
    scene.events.on('update', roll);
  });
  scene.time.delayedCall(delay + total, () => {
    stopped = true;
    off();
    if (!icon.active) return;
    scene.tweens.killTweensOf(icon);
    icon.setTexture(o.target, o.frame).setY(0).setAlpha(1);
    fitIcon(icon, iconSize);
    const s = icon.scale;
    scene.tweens.add({ targets: icon, scale: { from: s * 1.35, to: s }, duration: 220, ease: 'Back.easeOut' });
    const lights = container.getData('lights') as Phaser.GameObjects.Rectangle[] | undefined;
    if (lights) scene.tweens.add({ targets: lights, alpha: { from: 1, to: 0.2 }, duration: 90, yoyo: true, repeat: 4 });
    if (o.sound !== false) sound.play('ding');
    o.onStop?.();
  });
  return { container, icon, stopsAt: delay + total };
}

function hex(color: string): number {
  return Number.parseInt(color.replace('#', ''), 16);
}

/** Cadeau dessiné (rouge, ruban doré) quand art.menu.gift manque : 16 × 16, couvercle sur les 5 premières lignes. */
function drawGift(): HTMLCanvasElement {
  const rows = [
    '....yy..yy......',
    '.....yyyy.......',
    'oooooooyyooooooo',
    'orrrrrryyrrrrrro',
    'orrrrrryyrrrrrro',
    'oooooooyyooooooo',
    '.orrrrryyrrrrro.',
    '.orrrrryyrrrrro.',
    '.oyyyyyyyyyyyyo.',
    '.orrrrryyrrrrro.',
    '.orrrrryyrrrrro.',
    '.orrrrryyrrrrro.',
    '.orrrrryyrrrrro.',
    '.orrrrryyrrrrro.',
    '.oooooooooooooo.',
    '................',
  ];
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d')!;
  const pal: Record<string, string> = { o: '#1a0e14', r: '#d83b3b', y: '#ffd23a' };
  rows.forEach((row, y) => [...row].forEach((ch, x) => pal[ch] && ((ctx.fillStyle = pal[ch]), ctx.fillRect(x, y, 1, 1))));
  return canvas;
}

/** Texture du cadeau : l'image du thème si elle a chargé, sinon le cadeau dessiné. */
export function giftTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists('ui_gift')) return 'ui_gift';
  if (!scene.textures.exists('ui_gift_drawn')) scene.textures.addCanvas('ui_gift_drawn', drawGift());
  return 'ui_gift_drawn';
}

/**
 * Cadeau qui s'ouvre sur une option imposée : il tremble, le couvercle saute, l'icône sort de la boîte.
 * Même contrat que spinReel (rien au hasard, instant d'arrêt connu d'avance).
 */
export function openGift(scene: Phaser.Scene, o: ReelOptions): Reel {
  const { size } = o;
  const delay = o.delay ?? 0;
  const rarity = o.rarity ?? 'common';
  const rank = RARITY_RANK[rarity];
  const tint = RARITY_COLOR[rarity];
  const container = scene.add.container(o.x, o.y).setDepth(o.depth);
  const key = giftTexture(scene);
  const src = scene.textures.get(key).getSourceImage() as HTMLImageElement;
  const w = src.width || 16;
  const h = src.height || 16;
  const scale = size / Math.max(w, h);
  // Le couvercle : le tiers du haut de l'image ; la boîte : le reste (deux copies rognées de la même image).
  const lidH = Math.round(h * 0.34);
  const body = scene.add.image(0, 0, key).setScale(scale).setCrop(0, lidH, w, h - lidH);
  const lid = scene.add.image(0, 0, key).setScale(scale).setCrop(0, 0, w, lidH);
  // Lueur de rareté derrière la boîte (rien pour un objet commun), qui pulse pendant les secousses.
  const glow = scene.add.circle(0, -size * 0.16, size * 0.5, tint, 0);
  // Rayons de lumière derrière l'objet, à partir de rare : plus nombreux et plus larges avec la rareté.
  const rays = scene.add.graphics().setAlpha(0).setY(-size * 0.16);
  const count = 6 + rank * 3;
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2;
    const half = 0.12 + rank * 0.03;
    const r = size * (0.5 + rank * 0.04);
    rays.fillStyle(k % 2 ? tint : 0xffffff, k % 2 ? 0.55 : 0.3);
    rays.fillTriangle(0, 0, Math.cos(a - half) * r, Math.sin(a - half) * r, Math.cos(a + half) * r, Math.sin(a + half) * r);
  }
  const icon = scene.add.image(0, size * 0.1, o.target, o.frame).setAlpha(0);
  fitIcon(icon, size * 0.66);
  const iconScale = icon.scale;
  icon.setScale(iconScale * 0.3);
  const labels = manifest.staging.reveal.rarityLabels;
  const tag = scene.add
    .text(0, size * 0.3, labels[rarity], textStyle(rank >= 2 ? 22 : 18, '#' + tint.toString(16).padStart(6, '0')))
    .setOrigin(0.5)
    .setAlpha(0)
    .setScale(0.4);
  container.add([glow, rays, icon, body, lid, tag]);
  // Secousses de plus en plus fortes (anticipation), puis ouverture. Plus l'objet est rare, plus ça tremble.
  const shakeMs = 520 + (o.spins ?? 0) * 25 + rank * 120;
  scene.time.delayedCall(delay, () => {
    if (o.sound !== false) sound.play('tick');
    const amp = 6 + rank * 2;
    scene.tweens.add({ targets: container, angle: { from: -amp, to: amp }, duration: 70, yoyo: true, repeat: Math.max(1, Math.floor(shakeMs / 140) - 1), ease: 'Sine.easeInOut', onComplete: () => container.setAngle(0) });
    if (rank > 0) scene.tweens.add({ targets: glow, fillAlpha: { from: 0.1, to: 0.25 + rank * 0.1 }, scale: { from: 0.8, to: 1.05 }, duration: 160, yoyo: true, repeat: Math.max(1, Math.floor(shakeMs / 320)) });
  });
  const stopsAt = delay + shakeMs;
  scene.time.delayedCall(stopsAt, () => {
    if (!icon.active) return;
    // Le couvercle saute, la boîte s'écrase puis disparaît dans un petit nuage : il ne reste que l'objet.
    scene.tweens.add({ targets: lid, y: -size * 0.9, angle: -35, alpha: 0, duration: 380, ease: 'Cubic.easeOut' });
    scene.tweens.add({ targets: body, scaleX: scale * 1.25, scaleY: scale * 0.6, duration: 90, yoyo: true, ease: 'Quad.easeOut', onComplete: () => scene.tweens.add({ targets: body, scale: 0, alpha: 0, angle: 20, duration: 260, ease: 'Back.easeIn' }) });
    const bits = 10 + rank * 8;
    for (let k = 0; k < bits; k++) {
      const a = (k / bits) * Math.PI * 2 + k * 0.37;
      const d = size * (0.45 + ((k * 37) % 10) / 20 + rank * 0.1);
      const bit = scene.add.rectangle(0, size * 0.1, 8, 8, k % 3 === 0 ? 0xffffff : rank ? tint : 0xffe14a);
      container.add(bit);
      scene.tweens.add({ targets: bit, x: Math.cos(a) * d, y: size * 0.1 + Math.sin(a) * d, alpha: 0, angle: 180, scale: 0.4, duration: 520 + rank * 120, ease: 'Cubic.easeOut', onComplete: () => bit.destroy() });
    }
    // L'objet jaillit puis se pose au centre de la carte, avec rayons tournants et étiquette de rareté.
    icon.setAlpha(1);
    container.bringToTop(icon);
    container.bringToTop(tag);
    scene.tweens.add({ targets: icon, y: -size * 0.16, scale: { from: iconScale * 0.3, to: iconScale * (1 + rank * 0.06) }, duration: 360, ease: 'Back.easeOut' });
    if (o.tag !== false) scene.tweens.add({ targets: tag, alpha: 1, scale: 1, duration: 260, delay: 160, ease: 'Back.easeOut' });
    if (rank > 0) {
      glow.setFillStyle(tint, 0.3 + rank * 0.08);
      scene.tweens.add({ targets: glow, scale: { from: 1.3, to: 0.95 }, duration: 420, ease: 'Cubic.easeOut' });
      scene.tweens.add({ targets: glow, fillAlpha: { from: 0.3 + rank * 0.08, to: 0.12 + rank * 0.05 }, duration: 900, yoyo: true, repeat: -1, delay: 420, ease: 'Sine.easeInOut' });
      rays.setScale(0.2);
      scene.tweens.add({ targets: rays, alpha: 1, scale: 1, duration: 300, ease: 'Back.easeOut' });
      scene.tweens.add({ targets: rays, angle: 360, duration: 9000 - rank * 1500, repeat: -1 });
      // Étincelles qui scintillent autour de l'objet (épique et légendaire).
      for (let k = 0; k < rank * 3; k++) {
        const a = (k / (rank * 3)) * Math.PI * 2 + 0.5;
        const star = scene.add.star(Math.cos(a) * size * 0.44, -size * 0.16 + Math.sin(a) * size * 0.36, 4, 3, 10, 0xffffff).setAlpha(0);
        container.add(star);
        scene.tweens.add({ targets: star, alpha: { from: 0, to: 1 }, scale: { from: 0.4, to: 1.2 }, duration: 380, yoyo: true, repeat: -1, delay: 200 + k * 170, ease: 'Sine.easeInOut' });
      }
      // Légendaire : éclair blanc sur la carte.
      if (rank >= 3) {
        const flash = scene.add.circle(0, 0, size, 0xffffff, 0.85);
        container.add(flash);
        scene.tweens.add({ targets: flash, alpha: 0, scale: 1.6, duration: 380, ease: 'Quad.easeOut', onComplete: () => flash.destroy() });
      }
    }
    if (o.sound !== false) {
      sound.play('gift_open');
      sound.play(rank >= 2 ? 'cheer' : 'ding');
    }
    o.onStop?.();
  });
  return { container, icon, stopsAt };
}

/** Dévoilement d'une option selon le style du thème : rouleau de machine à sous ou cadeau qui s'ouvre. */
export function revealOption(scene: Phaser.Scene, o: ReelOptions): Reel {
  return manifest.staging.reveal.style === 'gifts' ? openGift(scene, o) : spinReel(scene, o);
}
