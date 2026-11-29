// Rendu des signatures des héros (brief « Mécaniques uniques des héros ») : uniquement visuel, la simulation décide.
// - anticipation avant chaque signature (batte armée, prise d'élan, bras levés, bouche ouverte) ;
// - roulade de Gros Glaçon (boule qui tourne, traînée de neige, rebonds sur les murs) ;
// - bouchée du Mimique (la victime disparaît, recrachée en vrille avec un rot et une bulle) ;
// - mode Giga de Karl (copie noir et blanc de ses propres sprites, plus gros, annoncé dans le bandeau) ;
// - pose « aura farming » après un sort (gag du Grunge, `afterCast` dans le manifeste).
// Aucun texte dans l'arène : tout passe par l'animation et les effets (seul le nuage « POUF ! » garde un mot).
import type Phaser from 'phaser';
import type { BattleEvent, Unit } from '../sim/types';
import type { Particle, UnitView } from './animations';
import { manifest } from './manifest';
import { monoTexture } from './recolor';
import { randAt, streamFrom } from './random';

export type WindupKind = 'swing' | 'run' | 'cast' | 'gulp';

/** Ce que le module demande à la scène. */
export interface SignatureHost {
  scene: Phaser.Scene;
  particles: Particle[];
  scale: number;
  units: () => readonly Unit[];
  views: () => readonly UnitView[];
  battleTime: () => number;
  /** Annonce dans le bandeau unique (moment fort). */
  announce: (text: string, team: Unit['team']) => void;
  /** Coup de batte : animation d'attaque du héros. */
  strike: (view: UnitView) => void;
  shake: (ms: number, intensity: number) => void;
  /** Couleur principale d'un camp (0xRRGGBB). */
  teamColor: (team: Unit['team']) => number;
}

/** Anticipation déduite du premier effet de la capacité : aucune liste de héros dans le code. */
export function windupKind(u: Unit, ability: string): WindupKind {
  const first = u.abilities.find((a) => a.id === ability)?.special?.effects[0];
  if (first?.type === 'roll') return 'run';
  if (first?.type === 'swallow') return 'gulp';
  if (first?.type === 'transform' || first?.type === 'projectile') return 'cast';
  return 'swing';
}

export class SignatureFx {
  private readonly windups = new Map<number, { from: number; until: number; kind: WindupKind }>();
  /** Pose satisfaite après un sort, jusqu'à ce moment du combat. */
  private readonly auras = new Map<number, number>();
  /** Héros en mode Giga : texture d'origine à remettre à la fin. */
  private readonly giga = new Map<number, string>();

  constructor(private readonly host: SignatureHost) {}

  onEvent(e: BattleEvent): void {
    const h = this.host;
    const units = h.units();
    const views = h.views();
    switch (e.type) {
      case 'special':
        if (e.windup) this.windups.set(e.unit, { from: h.battleTime(), until: h.battleTime() + e.windup, kind: windupKind(units[e.unit], e.ability) });
        break;
      case 'cast': {
        const w = this.windups.get(e.unit);
        this.windups.delete(e.unit);
        if (w?.kind === 'swing') {
          h.strike(views[e.unit]);
          h.shake(110, 0.005);
        }
        if (w?.kind === 'cast' && this.afterCast(units[e.unit])) this.auras.set(e.unit, h.battleTime() + 1.6);
        break;
      }
      case 'roll':
        if (e.phase === 'start') this.windups.delete(e.unit);
        if (e.phase === 'bounce') {
          const u = units[e.unit];
          h.shake(70, 0.004);
          this.burst(u.x, u.y, 8, 0xffffff, 60);
        }
        break;
      case 'swallow': {
        this.windups.delete(e.by);
        const v = views[e.by];
        // Bouchée : le mangeur gonfle d'un coup.
        v.squash = 0.72;
        h.scene.tweens.add({ targets: v, squash: 1, duration: 420, ease: 'Elastic.easeOut' });
        break;
      }
      case 'spit': {
        const by = units[e.by];
        const vb = views[e.by];
        const vu = views[e.unit];
        vu.sprite.setVisible(true);
        vu.whirlUntil = h.scene.time.now + 700;
        // Gros rot : le mangeur se tasse, un souffle verdâtre sort, puis une petite bulle gourmande s'envole.
        vb.squash = 1.3;
        h.scene.tweens.add({ targets: vb, squash: 1, duration: 360, ease: 'Back.easeOut' });
        this.burst(by.x + by.facing * by.radius, by.y - by.radius, 10, 0xb8e07a, 45);
        this.bubble(vb);
        break;
      }
      case 'buff': {
        const u = units[e.unit];
        const v = views[e.unit];
        if (u.hero) h.announce(`${u.hero.name.toUpperCase()} PASSE EN MODE GIGA !`, u.team);
        const key = v.sprite.texture.key;
        const mono = monoTexture(h.scene, key);
        if (mono) {
          cloneAnims(h.scene, key, mono);
          this.giga.set(e.unit, key);
          v.sprite.setTexture(mono, v.sprite.frame.name);
          v.sprite.anims.stop();
        }
        h.scene.cameras.main.flash(120, 255, 255, 255);
        h.shake(220, 0.01);
        this.burst(u.x, u.y - u.radius, 18, 0xffffff, 90);
        break;
      }
      default:
        break;
    }
  }

  /** Une unité avalée n'est plus à l'écran (ni son nom, ni ses accessoires : la scène lit `hidden`). */
  hidden(u: Unit): boolean {
    return u.swallowed !== null;
  }

  /** Pose de l'unité au sol, après le calcul habituel (angle, échelle, position) : la signature a le dernier mot. */
  pose(u: Unit, v: UnitView): void {
    const h = this.host;
    const t = h.battleTime();
    const s = v.sprite;
    // Fin du mode Giga : retour à ses couleurs.
    const original = this.giga.get(u.index);
    if (original && !(u.buff && u.buff.until > t)) {
      this.giga.delete(u.index);
      s.setTexture(original, s.frame.name);
      s.anims.stop();
    } else if (original) {
      // Encore plus musclé : un tiers plus gros, et une pulsation de puissance.
      const k = 1.3 + Math.sin(t * 9) * 0.03;
      s.setScale(s.scaleX * k, s.scaleY * k);
      if (Math.floor(t * 20) % 3 === 0) this.spark(u, 0xffffff);
    }
    if (u.roll) {
      // En boule : rotation continue dans le sens de la marche, traînée de neige.
      const speed = Math.hypot(u.vx, u.vy);
      s.setAngle((t * speed * 6 * (u.vx >= 0 ? 1 : -1)) % 360);
      const k = Math.min(Math.abs(s.scaleX), Math.abs(s.scaleY));
      s.setScale(Math.sign(s.scaleX || 1) * k, k);
      const rnd = streamFrom(randAt(u.index, Math.round(t * 60)));
      h.particles.push({ x: u.x - u.vx * 0.04 + (rnd() - 0.5) * 6, y: u.y + 2, vx: (rnd() - 0.5) * 20, vy: -rnd() * 15, life: 0.4, maxLife: 0.4, color: rnd() < 0.7 ? 0xffffff : 0xcfe8ff, size: rnd() < 0.5 ? 2 : 1 });
      return;
    }
    const w = this.windups.get(u.index);
    if (w && t < w.until + 0.05) {
      const p = Math.min(1, (t - w.from) / Math.max(0.01, w.until - w.from));
      const f = u.facing >= 0 ? 1 : -1;
      if (w.kind === 'swing') {
        // Batte armée : le héros se penche en arrière, ramassé, puis frappe.
        s.setAngle(-f * 28 * p);
        s.setScale(s.scaleX * (1 + 0.08 * p), s.scaleY * (1 - 0.1 * p));
      } else if (w.kind === 'run') {
        // Prise d'élan : penché vers l'avant, il gratte le sol en reculant.
        s.setAngle(f * 14 * p + Math.sin(t * 50) * 3);
        if (Math.floor(t * 30) % 2 === 0) this.burst(u.x - f * u.radius, u.y + u.radius * 0.5, 2, 0xffffff, 25);
      } else if (w.kind === 'cast') {
        // Bras levés : il s'élève un peu, des étincelles à ses couleurs montent autour de lui.
        s.y -= Math.round(6 * p) * h.scale;
        s.setScale(s.scaleX, s.scaleY * (1 + 0.08 * p));
        this.spark(u, h.teamColor(u.team));
      } else {
        // Bouche grande ouverte : il s'étire vers le haut en tremblant.
        s.setScale(s.scaleX * (1 - 0.08 * p), s.scaleY * (1 + 0.22 * p));
        s.setAngle(Math.sin(t * 60) * 4 * p);
      }
      return;
    }
    if (w) this.windups.delete(u.index);
    const aura = this.auras.get(u.index);
    if (aura !== undefined && t < aura && u.stunTimer <= 0) {
      // « Aura farming » : face à la caméra, menton levé, aura qui monte, parfaitement satisfait de lui.
      if (v.dir !== undefined) v.dir = 0;
      s.setAngle(-6 * (u.facing >= 0 ? 1 : -1));
      if (Math.floor(t * 30) % 2 === 0) this.spark(u, 0xc89bff);
    } else if (aura !== undefined && t >= aura) this.auras.delete(u.index);
  }

  /** Gag de pose après un sort, déclaré dans le manifeste (afterCast) pour le visuel de l'unité. */
  private afterCast(u: Unit): boolean {
    const entry = manifest.assets[u.visual];
    return entry?.type === 'spritesheet' && entry.afterCast === 'aura';
  }

  private spark(u: Unit, color: number): void {
    const rnd = streamFrom(randAt(u.index * 7 + 3, Math.round(this.host.battleTime() * 60)));
    const a = rnd() * Math.PI * 2;
    this.host.particles.push({ x: u.x + Math.cos(a) * u.radius * 1.4, y: u.y - rnd() * u.radius * 2, vx: 0, vy: -30 - rnd() * 20, life: 0.5, maxLife: 0.5, color, size: rnd() < 0.4 ? 2 : 1 });
  }

  private burst(x: number, y: number, n: number, color: number, speed: number): void {
    const rnd = streamFrom(randAt(Math.round(x * 13 + y * 7), Math.round(this.host.battleTime() * 60)));
    for (let k = 0; k < n; k++) {
      const a = rnd() * Math.PI * 2;
      const v = speed * (0.4 + rnd() * 0.6);
      this.host.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - 10, life: 0.45, maxLife: 0.45, color, size: rnd() < 0.4 ? 2 : 1 });
    }
  }

  /** Petite bulle gourmande qui monte de la bouche, oscille et éclate. */
  private bubble(v: UnitView): void {
    const scene = this.host.scene;
    const sc = this.host.scale;
    const g = scene.add.graphics().setDepth(9600);
    const r = 3 * sc;
    g.lineStyle(sc, 0x000000, 1).fillStyle(0xf4f8ff, 0.85).fillCircle(0, 0, r).strokeCircle(0, 0, r);
    g.fillStyle(0xffffff, 1).fillRect(-r * 0.5, -r * 0.6, sc, sc);
    g.setPosition(v.sprite.x + (v.facing >= 0 ? 1 : -1) * 6 * sc, v.sprite.y - v.sprite.displayHeight * 0.7);
    scene.tweens.add({ targets: g, y: g.y - 14 * sc, x: { from: g.x, to: g.x + 2 * sc }, duration: 900, ease: 'Sine.easeOut' });
    scene.tweens.add({ targets: g, scale: { from: 0.4, to: 1.2 }, duration: 900, onComplete: () => g.destroy() });
  }
}

/** Duplique les animations d'une texture pour sa copie (mêmes noms d'images) : `unit_x_walk_3` → `unit_x__mono_walk_3`. */
export function cloneAnims(scene: Phaser.Scene, from: string, to: string): void {
  const prefix = `${from}_`;
  // L'API des animations n'expose pas de liste typée : on parcourt les clés connues du gestionnaire.
  const all = (scene.anims as unknown as { anims: { entries: Record<string, Phaser.Animations.Animation> } }).anims.entries;
  for (const [key, anim] of Object.entries(all)) {
    if (!key.startsWith(prefix) || key.startsWith(`${from}__`)) continue;
    const copy = `${to}_${key.slice(prefix.length)}`;
    if (scene.anims.exists(copy)) continue;
    scene.anims.create({
      key: copy,
      frames: anim.frames.map((f) => ({ key: to, frame: f.frame.name })),
      frameRate: anim.frameRate,
      repeat: anim.repeat,
    });
  }
}
