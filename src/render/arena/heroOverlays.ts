// Tout ce qui est accroché aux héros dans l'arène : silhouette mesurée, nom et barre de vie, accessoires d'upgrade,
// aura et couronne des mini-boss, étiquette MVP. La scène crée les unités ; ce module habille et suit les héros.
import type Phaser from 'phaser';
import type { Unit } from '../../sim/types';
import type { UnitView } from '../animations';
import { CHARTE } from '../charte';
import { overlayTexture } from '../eggs';
import { manifest } from '../manifest';
import { drawAccessory } from '../placeholders';
import { TEAM_COLORS, textStyle } from '../text';
import type { ArenaScene } from '../scenes/ArenaScene';
import { SCALE } from './constants';

export interface Accessory {
  img: Phaser.GameObjects.Image;
  ax: number;
  ay: number;
}

/** Silhouette visible d'un héros, en fractions de son image (les planches PixelLab ont de grandes marges vides). */
interface Body {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface HeroHud {
  name: Phaser.GameObjects.Text;
  bar: Phaser.GameObjects.Graphics;
}

interface BossFx {
  aura?: Phaser.GameObjects.Image;
  crown?: Phaser.GameObjects.Image;
  auraScale: number;
}

const FULL: Body = { top: 0, bottom: 1, left: 0, right: 1 };

/** Boîte des pixels opaques d'une image (frame) : les ancres suivent le corps, pas le cadre transparent. */
function opaqueBox(frame: Phaser.Textures.Frame): Body {
  const full = { ...FULL };
  const src = frame.source.image as CanvasImageSource | undefined;
  const w = frame.cutWidth;
  const h = frame.cutHeight;
  if (!src || !w || !h) return full;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(src, frame.cutX, frame.cutY, w, h, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (px[(y * w + x) * 4 + 3] > 40) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
    if (x1 < 0) return full;
    return { top: y0 / h, bottom: (y1 + 1) / h, left: x0 / w, right: (x1 + 1) / w };
  } catch {
    return full;
  }
}

/** Thème avec textBacking : aplat uni derrière le texte (règle « fond uni sous tout texte »). */
function backed(extra: Phaser.Types.GameObjects.Text.TextStyle, pad: number): Phaser.Types.GameObjects.Text.TextStyle {
  const color = manifest.staging.reveal.textBacking;
  return color ? { ...extra, backgroundColor: color, padding: { x: pad * 1.5, y: pad } } : extra;
}

export class HeroOverlays {
  private readonly huds = new Map<number, HeroHud>();
  readonly accessories = new Map<number, Accessory[]>();
  /** Silhouette visible de chaque héros (ancres du HUD, de la couronne et des accessoires). */
  private readonly bodies = new Map<number, Body>();
  /** Aura et couronne des mini-boss. */
  private readonly bossFx = new Map<number, BossFx>();
  private mvpLabel?: { text: Phaser.GameObjects.Text; index: number };
  /** Barre d'énergie d'un talent qui dure (part restante, 0 à 1), sous la barre de vie ; réglée par TalentFx. */
  readonly energy = new Map<number, number>();
  /** Tampons réutilisés à chaque image (pas d'allocation dans la boucle de dessin). */
  private readonly rect = { top: 0, bottom: 0, left: 0, right: 0 };
  private readonly names: Phaser.GameObjects.Text[] = [];
  private readonly placed: Phaser.GameObjects.Text[] = [];

  constructor(private readonly s: ArenaScene) {}

  /** Habille une unité qui vient d'être créée : nom et barre (héros), accessoires d'upgrade, aura de mini-boss. */
  dress(u: Unit, sprite: Phaser.GameObjects.Sprite, gearList: Unit['equipment'], boss: number): void {
    const s = this.s;
    if (u.hero) {
      this.bodies.set(u.index, opaqueBox(sprite.frame));
      const team = TEAM_COLORS[u.team];
      const name = s.add
        .text(0, 0, u.hero.name, textStyle(26, team.main, backed({}, 2)))
        .setOrigin(0.5, 1)
        .setDepth(9800);
      const bar = s.add.graphics().setDepth(9800);
      this.huds.set(u.index, { name, bar });
    }
    if (gearList.length) {
      const list = gearList.map((eq) => this.createAccessory(eq.visual)).filter((a): a is Accessory => !!a);
      list.forEach((a) => a.img.setScale(a.img.scaleX * boss));
      this.accessories.set(u.index, list);
    }
    const mb = manifest.staging.miniBoss;
    if (u.hero && gearList.length >= mb.auraFrom) {
      const aura = overlayTexture(s, mb.aura, SCALE * boss);
      const crown = overlayTexture(s, mb.crown, SCALE);
      this.bossFx.set(u.index, {
        aura: aura && s.add.image(0, 0, aura.key).setScale(aura.scale).setAlpha(0.85),
        crown: crown && s.add.image(0, 0, crown.key).setScale(crown.scale).setOrigin(0.5, 1),
        auraScale: aura?.scale ?? 1,
      });
    }
  }

  /** Accessoire d'upgrade superposé au héros, depuis le manifeste (placeholder ou image). */
  private createAccessory(key: string): Accessory | undefined {
    const s = this.s;
    const entry = manifest.accessories[key];
    if (!entry) {
      console.warn(`[manifest] accessoire inconnu « ${key} »`);
      return undefined;
    }
    const texture = `acc_tex_${key}`;
    const loaded = entry.type === 'image' && s.textures.exists(`acc_img_${key}`);
    // Image absente : on retombe sur le dessin de secours.
    const shape = entry.type === 'placeholder' ? entry : entry.placeholder;
    if (!loaded && shape && !s.textures.exists(texture)) s.textures.addCanvas(texture, drawAccessory(shape.kind, shape.color, shape.accent));
    const img = s.add.image(0, 0, loaded ? `acc_img_${key}` : texture);
    img.setScale(loaded && entry.type === 'image' ? (entry.size * SCALE) / img.height : SCALE);
    return { img, ax: entry.anchor[0], ay: entry.anchor[1] };
  }

  /**
   * Silhouette visible d'un héros, en px monde (le cadre entier pour une unité sans silhouette mesurée).
   * Rend un objet partagé, réécrit à chaque appel : le lire tout de suite, ne pas le garder.
   */
  bodyRect(i: number): { top: number; bottom: number; left: number; right: number } {
    const sp = this.s.views[i].sprite;
    const b = this.bodies.get(i) ?? FULL;
    const l = sp.flipX ? 1 - b.left : b.left;
    const r = sp.flipX ? 1 - b.right : b.right;
    const out = this.rect;
    out.top = sp.y + (b.top - sp.originY) * sp.displayHeight;
    out.bottom = sp.y + (b.bottom - sp.originY) * sp.displayHeight;
    out.left = sp.x + (Math.min(l, r) - sp.originX) * sp.displayWidth;
    out.right = sp.x + (Math.max(l, r) - sp.originX) * sp.displayWidth;
    return out;
  }

  /** Position d'un accessoire : ancres relatives à la silhouette visible, elles suivent l'échelle du héros (mini-boss compris). */
  private accessoryAt(i: number, a: Accessory): { x: number; y: number } {
    const f = this.s.views[i].facing >= 0 ? 1 : -1;
    const body = this.bodyRect(i);
    return { x: (body.left + body.right) / 2 + a.ax * (body.right - body.left) * f, y: (body.top + body.bottom) / 2 + a.ay * (body.bottom - body.top) };
  }

  /** Étiquette de héros bornée à l'écran (entre la jauge gauche et la tribune droite), même en gros plan. */
  private nameX(name: Phaser.GameObjects.Text, x: number): number {
    const cam = this.s.cameras.main;
    const z = cam.zoom || 1;
    const half = (name.width * name.scaleX) / 2;
    const minX = cam.worldView.x + 70 / z + half;
    const maxX = cam.worldView.x + 1010 / z - half;
    return minX > maxX ? x : Math.min(maxX, Math.max(minX, x));
  }

  /** Nom et barre de vie au-dessus d'un héros vivant (rien pour une unité sans HUD). */
  drawHud(u: Unit, v: UnitView): void {
    const hud = this.huds.get(u.index);
    if (!hud) return;
    // Au-dessus du crâne visible, de la couronne du mini-boss et des accessoires portés sur la tête (casserole…).
    const crown = this.bossFx.get(u.index)?.crown;
    let top = this.bodyRect(u.index).top - (crown ? crown.displayHeight - 2 * SCALE : 0);
    for (const a of this.accessories.get(u.index) ?? []) top = Math.min(top, this.accessoryAt(u.index, a).y - a.img.displayHeight * a.img.originY);
    // Plus grande et contourée : lisible sur téléphone même en plan large.
    const bw = 110;
    const bh = 16;
    const bx = Math.round(v.sprite.x - bw / 2);
    const by = Math.round(top - 18);
    // Face-à-face (caméra zoomée) : le nom garde sa taille d'écran, sans barre de vie (pleine de toute façon).
    const faceoff = this.s.intro.faceoffOn;
    hud.name.setScale(faceoff ? 1 / (this.s.cameras.main.zoom || 1) : 1);
    hud.name.setPosition(this.nameX(hud.name, v.sprite.x), by - 6);
    hud.bar.clear();
    if (faceoff) return;
    const frac = Math.max(0, u.hp / u.maxHp);
    hud.bar.fillStyle(0x000000, 1).fillRect(bx - 4, by - 4, bw + 8, bh + 8);
    hud.bar.fillStyle(0x3a2030, 1).fillRect(bx, by, bw, bh);
    hud.bar.fillStyle(frac < 0.3 ? 0xff5050 : TEAM_COLORS[u.team].bar, 1).fillRect(bx, by, Math.round(bw * frac), bh);
    // Graduations : la barre se lit aussi par sa longueur, pas seulement par sa couleur.
    hud.bar.fillStyle(0x000000, 0.6);
    for (let k = 1; k < 4; k++) hud.bar.fillRect(bx + Math.round((bw * k) / 4) - 1, by, 2, bh);
    // Talent qui dure : barre d'énergie dorée sous la barre de vie, qui se vide avec le temps restant.
    const energy = this.energy.get(u.index);
    if (energy === undefined) return;
    const ey = by + bh + 4;
    const eh = 10;
    hud.bar.fillStyle(0x000000, 1).fillRect(bx - 4, ey, bw + 8, eh + 4);
    hud.bar.fillStyle(0x3a2a10, 1).fillRect(bx, ey, bw, eh);
    hud.bar.fillStyle(0xffe14a, 1).fillRect(bx, ey, Math.round(bw * Math.max(0, Math.min(1, energy))), eh);
  }

  /**
   * Après le placement des unités : noms qui se chevauchent écartés, accessoires recalés sur leur héros,
   * noms des héros tombés posés sur leur corps.
   */
  follow(): void {
    this.separateNames();
    const units = this.s.battle.units;
    const views = this.s.views;
    for (const [i, list] of this.accessories) {
      const sp = views[i].sprite;
      const dead = units[i].state === 'dead' || !!units[i].swallowed;
      for (const a of list) {
        a.img.setVisible(!dead);
        if (dead) continue;
        const f = views[i].facing >= 0 ? 1 : -1;
        const at = this.accessoryAt(i, a);
        a.img.setPosition(at.x, at.y);
        a.img.setFlipX(f < 0).setAngle(sp.angle).setDepth(sp.depth + 0.001);
      }
    }
    for (const [i, hud] of this.huds) {
      if (units[i].state === 'dead') {
        hud.bar.clear();
        hud.name.setPosition(this.nameX(hud.name, views[i].sprite.x), views[i].sprite.y - 30);
      }
    }
  }

  /**
   * Noms de héros qui se touchent (mêlée, signature) : on écarte d'abord sur le côté, d'un petit pas, puis on monte
   * d'un cran seulement si le côté ne suffit pas. Les noms ne s'empilent plus en colonne au-dessus de la mêlée.
   */
  private separateNames(): void {
    const names = this.names;
    names.length = 0;
    for (const h of this.huds.values()) if (h.name.visible && h.name.alpha > 0) names.push(h.name);
    names.sort((a, b) => b.y - a.y);
    const placed = this.placed;
    placed.length = 0;
    const cam = this.s.cameras.main;
    const z = cam.zoom || 1;
    const minX = cam.worldView.x + 70 / z;
    const maxX = cam.worldView.x + 1010 / z;
    const hits = (n: Phaser.GameObjects.Text) =>
      placed.find((p) => Math.abs(p.x - n.x) < (p.displayWidth + n.displayWidth) / 2 + 2 && n.y > p.y - p.displayHeight && n.y - n.displayHeight < p.y);
    for (const n of names) {
      for (let pass = 0; pass <= placed.length; pass++) {
        const hit = hits(n);
        if (!hit) break;
        const need = (hit.displayWidth + n.displayWidth) / 2 + 4 - Math.abs(hit.x - n.x);
        const dir = n.x >= hit.x ? 1 : -1;
        const x = n.x + dir * need;
        const half = n.displayWidth / 2;
        // Pas de côté court et qui reste à l'écran : on glisse ; sinon on monte au-dessus.
        if (need <= n.displayWidth * 0.75 && x - half >= minX && x + half <= maxX) {
          const before = n.x;
          n.setX(x);
          if (!hits(n)) break;
          n.setX(before);
        }
        n.setY(hit.y - hit.displayHeight - 2);
      }
      placed.push(n);
    }
  }

  /** Suivi des décors attachés : aura et couronne des mini-boss, étiquette MVP. */
  drawExtras(): void {
    const pulse = 1 + 0.08 * Math.sin(this.s.battle.time * 6);
    for (const [i, fx] of this.bossFx) {
      const sp = this.s.views[i].sprite;
      const dead = this.s.battle.units[i].state === 'dead';
      fx.aura?.setVisible(!dead);
      fx.crown?.setVisible(!dead);
      if (dead) continue;
      // Halo aux pieds et couronne sur le crâne (silhouette visible) ; drawHud remonte nom et barre d'autant.
      const body = this.bodyRect(i);
      fx.aura?.setPosition((body.left + body.right) / 2, body.bottom - 1 * SCALE).setDepth(sp.depth - 0.002).setScale(fx.auraScale * pulse);
      fx.crown?.setPosition((body.left + body.right) / 2, body.top + 3 * SCALE).setAngle(sp.angle).setDepth(sp.depth + 0.002);
    }
    if (this.mvpLabel) {
      const { text, index } = this.mvpLabel;
      const body = this.bodyRect(index);
      // Au-dessus du nom et de la barre de vie du héros.
      text.setPosition((body.left + body.right) / 2, body.top - 46);
    }
  }

  /** Héros K.O. : barre de vie retirée tout de suite ; le nom s'estompe puis disparaît (le K.O. est annoncé dans le bandeau). */
  heroDown(i: number): void {
    const hud = this.huds.get(i);
    if (!hud) return;
    hud.bar.clear().setVisible(false);
    this.s.tweens.killTweensOf(hud.name);
    this.s.tweens.add({ targets: hud.name, alpha: 0, duration: CHARTE.heroDown.nameFadeMs, ease: 'Quad.easeIn', onComplete: () => hud.name.setVisible(false) });
  }

  /** Opacité de tout ce qui habille l'unité i (tempête) ; le HUD seulement si elle est encore debout. */
  setAlpha(i: number, a: number, alive: boolean): void {
    for (const acc of this.accessories.get(i) ?? []) acc.img.setAlpha(a);
    const fx = this.bossFx.get(i);
    fx?.crown?.setAlpha(a);
    fx?.aura?.setAlpha(0.85 * a);
    const hud = this.huds.get(i);
    if (hud && alive) {
      hud.bar.setAlpha(a);
      hud.name.setAlpha(a);
    }
  }

  /** Cache l'habillage de l'unité i (plan serré de la scénette) : tout, ou seulement le nom et la barre. */
  hide(i: number, hudOnly = false): void {
    if (!hudOnly) {
      for (const a of this.accessories.get(i) ?? []) a.img.setAlpha(0);
      const fx = this.bossFx.get(i);
      fx?.crown?.setAlpha(0);
      fx?.aura?.setAlpha(0);
    }
    const hud = this.huds.get(i);
    hud?.name.setAlpha(0);
    hud?.bar.setAlpha(0);
  }

  /** Objets à refaire apparaître (opacité 1) avec l'unité i, puis son aura (opacité 0,85). */
  revealTargets(i: number, out: Phaser.GameObjects.GameObject[]): Phaser.GameObjects.Image | undefined {
    out.push(...(this.accessories.get(i) ?? []).map((a) => a.img));
    const fx = this.bossFx.get(i);
    if (fx?.crown) out.push(fx.crown);
    const hud = this.huds.get(i);
    if (hud) out.push(hud.name, hud.bar);
    return fx?.aura;
  }

  /** Accessoire porté par l'unité i pour ce visuel (révélation du vote). */
  accessoryOf(i: number, visual: string): Phaser.GameObjects.Image | undefined {
    return this.accessories.get(i)?.find((a) => a.img.texture.key.endsWith(`_${visual}`))?.img;
  }

  /** Étiquette « MVP » au-dessus d'un héros. */
  setMvp(text: Phaser.GameObjects.Text, index: number): void {
    this.mvpLabel = { text, index };
  }

  get mvpIndex(): number | undefined {
    return this.mvpLabel?.index;
  }
}
