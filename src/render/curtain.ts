// Rideau de transition. Il se ferme sur l'arène pour annoncer le MVP, puis se rouvre sur l'écran de fin
// (même composition rejouée dans les deux scènes, pour un passage continu à l'écran). En toute fin, un rideau
// sans titre se ferme sur la carte de vote et se rouvre sur la première image : la vidéo boucle.
import type Phaser from 'phaser';
import type { ArenaParams } from './scenes/ArenaScene';
import { goldFrame } from './frame';
import { doughTexture, GINGER_SCALE, icingEdgeTexture, icingZigzagTexture } from './gingerbread';
import { manifest } from './manifest';
import { drawAccessory } from './placeholders';
import { fitIcon, giftTexture } from './slotMachine';
import { textStyle } from './text';

const DEPTH = 9990;

export interface Curtain {
  parts: Phaser.GameObjects.GameObject[];
  /** Pans du rideau (fond + motif) qui glissent ensemble. */
  top: Phaser.GameObjects.GameObject[];
  bottom: Phaser.GameObjects.GameObject[];
  /** Titre, plaque, cadres et rouleaux qui apparaissent par fondu. */
  title: Phaser.GameObjects.GameObject[];
  reels: Phaser.GameObjects.Image[];
  /** Portrait masqué sous les rouleaux : il chevaucherait leurs cadres, il s'efface quand ils apparaissent. */
  hidden: Phaser.GameObjects.GameObject[];
}

/** Hauteur de la bande à double liseré du pan bas (croquis de Clément). */
const BAND = 88;
/** Nom des morceaux du portrait, pour les retrouver parmi ceux du pan haut. */
const PORTRAIT = 'curtain_portrait';
/** Agrandissement des pixels de la guirlande, puis du cadre du portrait. */
const ART_SCALE = 3;
const PORTRAIT_SCALE = 4;

/** Hauteur de la fenêtre du cadre (px de l'image) où se pose le portrait. */
const WINDOW = 28;

/** Portrait posé dans le cadre au milieu du rideau. */
export interface CurtainPortrait {
  /** Texture d'unité (sheet, image 0 = vue de face). */
  texture: string;
  /** Ombre chinoise noire : on devine le héros avant de le dévoiler. */
  silhouette?: boolean;
}

/**
 * Bordure du croquis de Clément : le pan haut finit sur un simple liseré doré, un cadre avec un portrait posé à cheval
 * au milieu ; le pan bas commence par une bande bordée d'un double liseré (guirlande du thème dedans, sinon bande unie).
 */
function border(scene: Phaser.Scene, y: number, w: number, h: number, side: 'top' | 'bottom', portrait?: CurtainPortrait | null): Phaser.GameObjects.GameObject[] {
  if (side === 'top') {
    // null : rideau sans cadre de portrait.
    if (!scene.textures.exists('ui_curtainPortrait') || portrait === null) return [];
    // Au-dessus du pan bas (le cadre déborde sur lui une fois fermé), sous la plaque du titre.
    const cy = y + h;
    const inner = WINDOW * PORTRAIT_SCALE;
    // Fond de neige pâle : l'ombre chinoise s'y découpe nettement.
    const parts: Phaser.GameObjects.GameObject[] = [scene.add.rectangle(w / 2, cy, inner + 8, inner + 8, 0xcfe3f2).setDepth(DEPTH + 0.5)];
    if (portrait && scene.textures.exists(portrait.texture)) {
      const face = scene.add.sprite(w / 2, cy + 6, portrait.texture, 0).setDepth(DEPTH + 0.5);
      fitIcon(face, inner * 1.15);
      if (portrait.silhouette) face.setTintFill(0x000000);
      parts.push(face);
    }
    parts.push(scene.add.image(w / 2, cy, 'ui_curtainPortrait').setScale(PORTRAIT_SCALE).setDepth(DEPTH + 0.5));
    parts.forEach((o) => o.setName(PORTRAIT));
    return parts;
  }
  const band: Phaser.GameObjects.GameObject[] = [scene.add.rectangle(0, y, w, BAND, 0x2a1020).setOrigin(0).setDepth(DEPTH)];
  if (scene.textures.exists('ui_curtainGarland')) {
    band.push(scene.add.tileSprite(0, y + BAND / 2, w, 24 * ART_SCALE, 'ui_curtainGarland').setOrigin(0, 0.5).setTileScale(ART_SCALE).setDepth(DEPTH));
  }
  // Second liseré du bas de la bande ; le premier est le bord du pan.
  band.push(scene.add.rectangle(0, y + BAND, w, 8, 0xffe14a).setOrigin(0, 0.5).setDepth(DEPTH));
  return band;
}

/**
 * Pan en pain d'épice (art.menu.curtainStyle « gingerbread ») : pâte cuite, bordures en glaçage. Le pan haut finit sur
 * un glaçage qui coule par-dessus le bord, le pan bas commence par un glaçage en bosses puis la bande de guirlande
 * bordée de deux traits de glaçage en zigzag (au lieu des liserés dorés).
 */
function gingerPanel(scene: Phaser.Scene, y: number, w: number, h: number, side: 'top' | 'bottom', portrait?: CurtainPortrait | null): Phaser.GameObjects.GameObject[] {
  const S = GINGER_SCALE;
  const tile = (ty: number, th: number, key: string, depth = DEPTH) => scene.add.tileSprite(0, ty, w, th, key).setOrigin(0).setTileScale(S).setDepth(depth);
  const parts: Phaser.GameObjects.GameObject[] = [scene.add.rectangle(0, y, w, h, 0x000000).setOrigin(0).setDepth(DEPTH), tile(y, h, doughTexture(scene))];
  if (side === 'top') {
    // Le glaçage déborde de 6 px d'art sous le bord : il recouvre le haut du pan bas une fois le rideau fermé.
    const drip = y + h - 6 * S;
    parts.push(tile(drip - 11 * S, 7 * S, icingZigzagTexture(scene)), tile(drip, 12 * S, icingEdgeTexture(scene, 'drip'), DEPTH + 0.2));
    return [...parts, ...border(scene, y, w, h, side, portrait)];
  }
  const cap = 12 * S;
  parts.push(tile(y, cap, icingEdgeTexture(scene, 'cap')));
  const bandTop = y + cap + 2 * S;
  parts.push(tile(bandTop, 7 * S, icingZigzagTexture(scene)));
  if (scene.textures.exists('ui_curtainGarland')) {
    parts.push(scene.add.tileSprite(0, bandTop + 7 * S + 12 * S, w, 24 * S, 'ui_curtainGarland').setOrigin(0, 0.5).setTileScale(S).setDepth(DEPTH));
  }
  parts.push(tile(bandTop + 7 * S + 24 * S, 7 * S, icingZigzagTexture(scene)));
  return parts;
}

/** Un pan du rideau : fond sombre, motif PixelLab qui défile en diagonale, liseré doré, bordure du croquis. */
function panel(scene: Phaser.Scene, y: number, w: number, h: number, side: 'top' | 'bottom', portrait?: CurtainPortrait | null): Phaser.GameObjects.GameObject[] {
  const menu = manifest.art.menu;
  if (menu.curtainStyle === 'gingerbread') return gingerPanel(scene, y, w, h, side, portrait);
  const bg = scene.add.rectangle(0, y, w, h, 0x1c1826).setOrigin(0).setDepth(DEPTH).setStrokeStyle(8, 0xffe14a);
  if (!scene.textures.exists('ui_pattern')) return [bg.setFillStyle(0x3a1a4a), ...border(scene, y, w, h, side, portrait)];
  const tile = scene.add.tileSprite(0, y, w, h, 'ui_pattern').setOrigin(0).setTileScale(4).setAlpha(menu.patternAlpha).setDepth(DEPTH);
  const ev = scene.time.addEvent({
    delay: 16,
    loop: true,
    callback: () => {
      if (!tile.active) return ev.remove();
      // Même défilement que l'écran de fin, calé sur l'horloge pour enchaîner sans saut entre les scènes.
      const off = (performance.now() / 1000) * menu.scroll / 4;
      tile.setTilePosition(-off, -off);
    },
  });
  const parts: Phaser.GameObjects.GameObject[] = [bg, tile];
  const deco = border(scene, y, w, h, side, portrait);
  // La bande du pan bas passe au-dessus du motif, le liseré du pan par-dessus le tout.
  const edge = scene.add.rectangle(0, y, w, h).setOrigin(0).setDepth(DEPTH).setStrokeStyle(8, 0xffe14a);
  return side === 'top' ? [...parts, edge, ...deco] : [...parts, ...deco, edge];
}

/** Portrait d'un héros par son nom (texture de sa sheet), ou undefined s'il est introuvable. */
export function heroPortrait(params: ArenaParams, name: string | undefined, silhouette = false): CurtainPortrait | undefined {
  const def = name ? (params.heroes ?? params.data.heroes).find((e) => e.name === name) : undefined;
  return def && { texture: `unit_${def.visual}`, silhouette };
}

/** Icônes d'accessoires disponibles pour les rouleaux. */
function reelTextures(scene: Phaser.Scene): string[] {
  return Object.entries(manifest.accessories).flatMap(([key, acc]) => {
    const shape = acc.type === 'placeholder' ? acc : acc.placeholder;
    if (!shape) return [];
    const tex = `acc_tex_${key}`;
    if (!scene.textures.exists(tex)) scene.textures.addCanvas(tex, drawAccessory(shape.kind, shape.color, shape.accent));
    return [tex];
  });
}

export interface CurtainOptions {
  /** Titre sur la plaque ; null = rideau nu (boucle de fin). Par défaut staging.reveal.curtainTitle. */
  title?: string | null;
  /** Trois rouleaux (ou cadeaux) sous le titre. */
  icons?: boolean;
  /** Héros dans le cadre au milieu du rideau (thème avec art.menu.curtainPortrait) ; sinon cadre vide. */
  portrait?: CurtainPortrait;
  /** false : pas de cadre de portrait (rideau de la carte de vote, titre seul au centre). */
  frame?: boolean;
  /**
   * Texte incrusté dans le pan haut (glaçage sur la pâte du pain d'épice) : il glisse avec le pan, sans plaque ni
   * fenêtre (fin de combat : « VOTE EN COMMENTAIRE »).
   */
  engraved?: string;
}

/** Texte en glaçage posé dans le pan haut, au-dessus de son bord (dans la zone sûre une fois le rideau fermé). */
function engravedText(scene: Phaser.Scene, panelY: number, w: number, h: number, text: string): Phaser.GameObjects.Text {
  const ginger = manifest.art.menu.curtainStyle === 'gingerbread';
  const t = scene.add
    .text(w / 2, panelY + h - 230, text, textStyle(72, ginger ? '#fff4e0' : '#ffe14a', { align: 'center', lineSpacing: 14, ...(ginger ? { stroke: '#3a1c0c' } : {}) }))
    .setOrigin(0.5)
    .setDepth(DEPTH + 0.4);
  if (t.width > w - 140) t.setScale((w - 140) / t.width);
  return t;
}

function build(scene: Phaser.Scene, closed: boolean, opts: CurtainOptions = {}): Curtain {
  const text = opts.title === undefined ? manifest.staging.reveal.curtainTitle : opts.title;
  const { width: w, height: h } = scene.scale;
  const framed = opts.frame !== false && scene.textures.exists('ui_curtainPortrait');
  const top = panel(scene, closed ? 0 : -h / 2, w, h / 2, 'top', framed ? opts.portrait : null);
  if (opts.engraved) top.push(engravedText(scene, closed ? 0 : -h / 2, w, h / 2, opts.engraved));
  const bottom = panel(scene, closed ? h / 2 : h, w, h / 2, 'bottom');
  const title: Phaser.GameObjects.GameObject[] = [];
  // Le cadre du portrait occupe le milieu : la plaque du titre descend juste sous lui.
  const plaqueY = opts.icons ? h / 2 - 170 : framed ? h / 2 + 270 : h / 2;
  const plaque = text === null ? undefined : goldFrame(scene, w / 2, plaqueY, 640, 250);
  if (plaque) {
    // Même cadre doré que l'écran de fin derrière le titre, couronne au sommet.
    title.push(plaque.setDepth(DEPTH + 1));
    if (scene.textures.exists('ui_crown')) title.push(scene.add.image(w / 2, plaqueY - 125 + 6, 'ui_crown').setOrigin(0.5, 1).setScale(2.25).setDepth(DEPTH + 1));
  }
  if (text !== null) {
    const t = scene.add.text(w / 2, plaqueY, text, textStyle(64, '#ffe14a', { align: 'center', lineSpacing: 12 })).setOrigin(0.5).setDepth(DEPTH + 2);
    // Le titre tient dans la plaque, bords compris.
    if (t.width > 540) t.setScale(540 / t.width);
    title.push(t);
  }
  // Cadres dorés des rouleaux, comme la machine à sous du verdict.
  for (const k of opts.icons ? [-1, 0, 1] : []) {
    const f = goldFrame(scene, w / 2 + k * 220, h / 2 + 90, 190, 190);
    if (f) title.push(f.setDepth(DEPTH + 1));
  }
  title.forEach((o) => (o as unknown as Phaser.GameObjects.Components.Alpha).setAlpha(closed ? 1 : 0));
  // Thème « cadeaux » : trois paquets qui gigotent au lieu des rouleaux qui défilent.
  const gifts = manifest.staging.reveal.style === 'gifts';
  const textures = gifts ? [] : reelTextures(scene);
  const reels = (opts.icons ? [-1, 0, 1] : []).map((k) => {
    const img = scene.add
      .image(w / 2 + k * 220, h / 2 + 90, gifts ? giftTexture(scene) : textures[(k + 1) % Math.max(1, textures.length)])
      .setDepth(DEPTH + 2)
      .setAlpha(closed ? 1 : 0);
    if (!gifts) return img.setScale(12);
    fitIcon(img, 150);
    scene.tweens.add({ targets: img, angle: { from: -5, to: 5 }, duration: 160, yoyo: true, repeat: -1, delay: (k + 1) * 90 });
    return img;
  });
  // Les rouleaux défilent tant que le rideau est là.
  let i = 0;
  scene.time.addEvent({
    delay: 70,
    loop: true,
    callback: () => {
      if (!textures.length) return;
      i++;
      reels.forEach((r, k) => r.active && r.setTexture(textures[(i + k * 2) % textures.length]));
    },
  });
  const hidden = opts.icons ? top.filter((o) => o.name === PORTRAIT) : [];
  hidden.forEach((o) => (o as Phaser.GameObjects.Image).setAlpha(closed ? 0 : 1));
  return { parts: [...top, ...bottom, ...title, ...reels], top, bottom, title, reels, hidden };
}

/** Ferme le rideau (fin du combat), puis appelle done. */
// Déplacements relatifs : chaque morceau d'un pan (serrure, bande, liserés) garde son décalage dans le pan.
export function closeCurtain(scene: Phaser.Scene, durationMs: number, done: (curtain: Curtain) => void, opts?: CurtainOptions, holdMs = 450): void {
  const { height: h } = scene.scale;
  const c = build(scene, false, opts);
  scene.tweens.add({ targets: c.top, y: `+=${h / 2}`, duration: durationMs, ease: 'Bounce.easeOut' });
  scene.tweens.add({ targets: c.bottom, y: `-=${h / 2}`, duration: durationMs, ease: 'Bounce.easeOut' });
  scene.tweens.add({ targets: [...c.title, ...c.reels], alpha: 1, delay: durationMs * 0.6, duration: 200 });
  if (c.hidden.length) scene.tweens.add({ targets: c.hidden, alpha: 0, delay: durationMs * 0.6, duration: 200 });
  scene.time.delayedCall(durationMs + holdMs, () => done(c));
}

/** Rouvre le rideau (sur l'écran de fin, ou sur la première image pour boucler). */
export function openCurtain(scene: Phaser.Scene, delayMs: number, durationMs: number, opts?: CurtainOptions): void {
  heldCurtain(scene, opts).open(delayMs, durationMs);
}

/** Rideau posé fermé, qui s'ouvre quand on le demande (replay : il cache le rattrapage jusqu'au meilleur moment). */
export function heldCurtain(scene: Phaser.Scene, opts?: CurtainOptions): { open(delayMs: number, durationMs: number): void } {
  const { height: h } = scene.scale;
  const c = build(scene, true, opts);
  return {
    open(delayMs, durationMs) {
      scene.tweens.add({ targets: [...c.title, ...c.reels], alpha: 0, delay: delayMs, duration: 180 });
      if (c.hidden.length) scene.tweens.add({ targets: c.hidden, alpha: 1, delay: delayMs, duration: 180 });
      scene.tweens.add({ targets: c.top, y: `-=${h / 2}`, delay: delayMs + 120, duration: durationMs, ease: 'Quad.easeIn' });
      scene.tweens.add({ targets: c.bottom, y: `+=${h / 2}`, delay: delayMs + 120, duration: durationMs, ease: 'Quad.easeIn', onComplete: () => c.parts.forEach((p) => p.destroy()) });
    },
  };
}
