// Bandeau d'annonce unique (brief « Lot hook, DA et lisibilité », chantier 2).
//
// Une seule zone pour tout ce qui raconte le combat (« Chad est en feu ! », héros K.O., incidents, sorts des mini-boss,
// fin) : en haut de l'écran, juste sous la jauge de rapport de force, dans un cadre fixe de la charte, hors des overlays.
// Un seul gros texte à la fois : file d'attente par priorité, temps d'affichage minimum pour être lu ; une annonce
// plus importante remplace la courante dès que celle-ci a été lue, une annonce trop vieille est oubliée.
import type Phaser from 'phaser';
import { sound } from './audio';
import { CHARTE } from './charte';
import { FRAME_INSET, goldFrame } from './frame';
import { fitIcon } from './slotMachine';
import { textStyle } from './text';

/** Portrait d'un héros dans le bandeau : texture de sa sheet et image (vue de face). */
export interface AnnouncerPortrait {
  texture: string;
  frame: number;
}

/** Priorité des annonces : la plus haute passe devant. */
export const PRIORITY = {
  /** Sorts des mini-boss (upgrades votées). */
  spell: 1,
  /** Premier sang, triplé, chute de météore, coup de tête… */
  minor: 1,
  /** Incidents d'arène, héros en feu, retournement, événement final. */
  incident: 2,
  /** Retournement de situation (annonce et effet) : passe devant un incident ordinaire. */
  twist: 2.5,
  /** Héros K.O. */
  heroDown: 3,
  /** Dernier K.O., victoire. */
  end: 4,
} as const;

interface Item {
  text: string;
  color: string;
  priority: number;
  holdMs: number;
  /** Heure (ms de scène) de la demande. */
  at: number;
}

export interface AnnouncerLayout {
  /** Centre horizontal et haut du cadre (px écran). */
  x: number;
  y: number;
  w: number;
  h: number;
  depth: number;
}

export interface BannerTiming {
  size: number;
  holdMs: number;
  minMs: number;
  maxWaitMs: number;
  repeatMs: number;
}

export class Announcer {
  private queue: Item[] = [];
  private current?: { item: Item; shownAt: number; objects: Phaser.GameObjects.GameObject[]; leaving: boolean };
  /** Dernier passage de chaque texte : la même annonce ne revient pas en boucle. */
  private lastShown = new Map<string, number>();

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layout: AnnouncerLayout,
    private readonly cfg: BannerTiming = CHARTE.banner,
    /** Héros concerné par une annonce (son nom y figure) : son portrait se pose à gauche du texte. */
    private readonly portraitOf?: (text: string) => AnnouncerPortrait | undefined,
  ) {}

  /** Demande une annonce. Une demande identique déjà en file, ou vue il y a moins de `repeatMs`, est ignorée. */
  /** Bandeau coupé (hook d'extrait : 3 s d'action sans texte par-dessus). */
  silent = false;

  say(text: string, color = '#ffffff', priority: number = PRIORITY.incident, holdMs = this.cfg.holdMs): void {
    if (this.silent) return;
    const now = this.scene.time.now;
    if (now - (this.lastShown.get(text) ?? -Infinity) < this.cfg.repeatMs) return;
    if (this.current?.item.text === text || this.queue.some((q) => q.text === text)) return;
    this.queue.push({ text, color, priority, holdMs: Math.max(this.cfg.minMs, holdMs), at: now });
    this.update();
  }

  /** Appelé à chaque image : remplace, retire et affiche selon les priorités. */
  update(): void {
    const now = this.scene.time.now;
    // Les nouvelles trop vieilles sont oubliées (une annonce raconte ce qui vient de se passer).
    this.queue = this.queue.filter((q) => now - q.at <= this.cfg.maxWaitMs || q.priority >= PRIORITY.end);
    const cur = this.current;
    if (cur && !cur.leaving) {
      const shown = now - cur.shownAt;
      const best = this.best();
      const outranked = best && best.priority > cur.item.priority && shown >= this.cfg.minMs;
      if (shown >= cur.item.holdMs || outranked) this.leave();
    }
    if (!this.current && this.queue.length) {
      const next = this.best()!;
      this.queue.splice(this.queue.indexOf(next), 1);
      this.show(next);
    }
  }

  /** Plus rien à l'écran ni en attente. */
  get idle(): boolean {
    return !this.current && !this.queue.length;
  }

  private best(): Item | undefined {
    // Priorité la plus haute ; à égalité, la plus récente (la plus fraîche est la plus juste).
    return this.queue.reduce<Item | undefined>((b, q) => (!b || q.priority > b.priority || (q.priority === b.priority && q.at > b.at) ? q : b), undefined);
  }

  private show(item: Item): void {
    const { scene, layout } = this;
    const cy = layout.y + layout.h / 2;
    const objects: Phaser.GameObjects.GameObject[] = [];
    const frame = goldFrame(scene, layout.x, cy, layout.w, layout.h);
    if (frame) objects.push(frame.setDepth(layout.depth));
    else objects.push(scene.add.rectangle(layout.x, cy, layout.w, layout.h, 0x2a1a10, 0.92).setStrokeStyle(4, 0x000000).setDepth(layout.depth));
    // Annonce qui concerne un héros : son portrait à gauche, le texte centré dans la place restante.
    const portrait = this.portraitOf?.(item.text);
    // Vignette tout entière dans le fond du cadre : elle ne recouvre jamais sa bordure.
    const inset = frame ? FRAME_INSET : { x: 8, y: 8 };
    const pic = portrait && scene.textures.exists(portrait.texture) ? layout.h - 2 * inset.y - 8 : 0;
    if (portrait && pic) {
      const px = layout.x - layout.w / 2 + inset.x + 8 + pic / 2;
      objects.push(scene.add.rectangle(px, cy, pic, pic, 0xcfe3f2).setStrokeStyle(4, 0x000000).setDepth(layout.depth + 1));
      const face = scene.add.sprite(px, cy + pic * 0.12, portrait.texture, portrait.frame).setDepth(layout.depth + 1);
      fitIcon(face, pic * 1.25);
      // Le héros ne déborde pas de sa vignette.
      face.setCrop(
        (face.frame.width - pic / face.scaleX) / 2 + 2 / face.scaleX,
        (face.frame.height - pic / face.scaleY) / 2 - (pic * 0.12) / face.scaleY + 2 / face.scaleY,
        (pic - 4) / face.scaleX,
        (pic - 4) / face.scaleY,
      );
      objects.push(face);
    }
    const textX = layout.x + (pic ? (pic + 16) / 2 : 0);
    const t = scene.add
      .text(textX, cy, item.text, textStyle(this.cfg.size, item.color, { wordWrap: { width: layout.w - 70 - (pic ? pic + 16 : 0) }, align: 'center', lineSpacing: 6 }))
      .setOrigin(0.5)
      .setDepth(layout.depth + 1);
    // Texte trop long pour deux lignes : réduit pour tenir dans le cadre fixe.
    const room = layout.h - 34;
    if (t.height > room) t.setScale(room / t.height);
    objects.push(t);
    const base = t.scale;
    for (const o of objects) (o as unknown as Phaser.GameObjects.Components.Alpha).setAlpha?.(0);
    scene.tweens.add({ targets: objects, alpha: 1, duration: 140 });
    t.setScale(base * 0.6);
    scene.tweens.add({ targets: t, scale: base, duration: 200, ease: 'Back.easeOut' });
    this.current = { item, shownAt: scene.time.now, objects, leaving: false };
    // Son du bandeau, et la musique baisse le temps de l'annonce.
    sound.play('announce');
    sound.duck(item.holdMs);
    this.lastShown.set(item.text, scene.time.now);
  }

  private leave(): void {
    const cur = this.current;
    if (!cur) return;
    cur.leaving = true;
    // La suivante attend la fin du fondu : jamais deux textes dans le cadre.
    this.scene.tweens.add({
      targets: cur.objects,
      alpha: 0,
      duration: 160,
      onComplete: () => {
        cur.objects.forEach((o) => o.destroy());
        if (this.current === cur) this.current = undefined;
        this.update();
      },
    });
  }

  /** Efface tout (retour en arrière dans la tête de lecture, fin de scène). */
  clear(): void {
    this.queue = [];
    if (this.current) {
      this.current.objects.forEach((o) => {
        this.scene.tweens.killTweensOf(o);
        o.destroy();
      });
      this.current = undefined;
    }
    this.lastShown.clear();
  }
}
