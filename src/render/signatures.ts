// Rendu des signatures des héros (brief « Mécaniques uniques des héros ») : uniquement visuel, la simulation décide.
// - anticipation avant chaque signature (batte armée, prise d'élan, bras levés, bouche ouverte) ;
// - roulade de Mr Fridge (boule qui tourne, traînée de neige, rebonds sur les murs) ;
// - bouchée (brique swallow, plus portée par un héros : la victime disparaît, recrachée en vrille) ;
// - mode Giga de Chad (copie noir et blanc de ses propres sprites, plus gros) et son pouvoir « Mode géant » (sa grande
//   sheet boss_tailles en noir et blanc, coups en cône dessinés en éventail) ;
// - pose « aura farming » après un sort (gag du Grunch, `afterCast` dans le manifeste) ;
// - boule disco (DJ Grelot) et nuage de déprime (le Grunch) au-dessus de la zone, unités qui dansent ou boudent
//   assises sous un petit nuage de pluie, aux couleurs de leur camp ;
// - lunettes de soleil qui tombent sur le nez de Mr Fridge avant sa roulade (`windupProp`), tête qui roule (`headCut`) ;
// - petites patates qui fusionnent en une plus grosse (effet visuel `merge`, pluie de la Patate Raclette) ;
// - DJ Grelot qui danse en permanence (`groove`).
// Aucun texte dans l'arène : tout passe par l'animation et les effets (seul le nuage « POUF ! » garde un mot).
import type Phaser from 'phaser';
import type { BattleEvent, Unit } from '../sim/types';
import type { Particle, UnitView } from './animations';
import { sound } from './audio';
import { manifest } from './manifest';
import { monoTexture } from './recolor';
import { randAt, streamFrom } from './random';

export type WindupKind = 'swing' | 'run' | 'cast' | 'gulp';

/** Couleurs des lumières de la boule disco. */
const DISCO = [0xff5ad8, 0x5ae8ff, 0xffe14a, 0x7ee07e];

interface Zone {
  anim: 'dance' | 'sulk';
  x: number;
  y: number;
  radius: number;
  from: number;
  until: number;
  g: Phaser.GameObjects.Graphics;
  lights: Phaser.GameObjects.Graphics;
  /** Gros nuage (art.gloom) ou boule disco (art.discoBall) PixelLab, sinon dessinés dans g. */
  cloud?: Phaser.GameObjects.Sprite;
}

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
  if (first?.type === 'transform' || first?.type === 'disable' || first?.type === 'projectile') return 'cast';
  return 'swing';
}

export class SignatureFx {
  private readonly windups = new Map<number, { from: number; until: number; kind: WindupKind }>();
  /** Pose satisfaite après un sort, jusqu'à ce moment du combat. */
  private readonly auras = new Map<number, number>();
  /** Héros en mode Giga (ou géant) : texture d'origine à remettre à la fin, et taille affichée en plus. */
  private readonly giga = new Map<number, { key: string; scale: number; skin: boolean; theme: boolean }>();
  /** Cônes de coup du géant en cours d'affichage. */
  private cones: { g: Phaser.GameObjects.Graphics; from: number }[] = [];

  /** Boules disco et nuages de déprime en cours, au-dessus de leur zone. */
  private zones: Zone[] = [];
  /** Petit nuage de pluie au-dessus de chaque lutin qui boude. */
  private readonly sulkClouds = new Map<number, Phaser.GameObjects.Graphics | Phaser.GameObjects.Sprite>();
  /** Lunettes de soleil sur le nez (Mr Fridge), jusqu'à ce moment du combat. */
  private readonly shades = new Map<number, { g: Phaser.GameObjects.Graphics; from: number; until: number }>();
  /** Tête qui roule toute seule : une fois par unité et par combat au plus. */
  private readonly heads = new Map<number, { img: Phaser.GameObjects.Image; from: number; until: number; dir: number }>();
  private readonly headDone = new Set<number>();
  /** Derniers impacts qui peuvent fusionner (patates). */
  private impacts: { x: number; y: number; t: number; used: boolean }[] = [];

  constructor(private readonly host: SignatureHost) {
    host.scene.events.on('update', this.update, this);
    host.scene.events.once('shutdown', () => host.scene.events.off('update', this.update, this));
  }

  onEvent(e: BattleEvent): void {
    const h = this.host;
    const units = h.units();
    const views = h.views();
    switch (e.type) {
      case 'special':
        if (e.windup) {
          const kind = windupKind(units[e.unit], e.ability);
          this.windups.set(e.unit, { from: h.battleTime(), until: h.battleTime() + e.windup, kind });
          if (kind === 'run' && this.entry(units[e.unit])?.windupProp === 'shades') this.dropShades(e.unit, e.windup);
        }
        break;
      case 'disableZone':
        this.openZone(e);
        break;
      case 'effect':
        if (manifest.effects[e.visual]?.merge) this.mergeImpact(e.x, e.y);
        break;
      case 'hit':
        this.maybeLoseHead(units[e.unit], e.damage, e.knockback);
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
        if (e.phase === 'start' && this.shades.has(e.unit)) this.shades.get(e.unit)!.until = Infinity;
        // Fin de roulade : les lunettes restent encore un instant, le temps de la frime.
        if (e.phase === 'end' && this.shades.has(e.unit)) this.shades.get(e.unit)!.until = h.battleTime() + 1.4;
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
        // Plus d'annonce dans le bandeau (seuls incidents et K.O., Clément 01/12/2026) : la transformation suffit.
        const prev = this.giga.get(e.unit);
        const key = prev?.key ?? v.sprite.texture.key;
        // Géant (pouvoir de Chad) : sa grande sheet (boss_tailles) en noir et blanc ; sinon ses propres sprites.
        // look « plain » (copies de Triple T pendant l'hypnose) : l'apparence du héros copié, en couleurs, sans thème.
        const skinKey = e.skin ? `unit_${e.skin}` : undefined;
        const useSkin = !!skinKey && h.scene.textures.exists(skinKey);
        const plain = e.look === 'plain';
        if (prev?.skin && !e.skin) {
          // Mode Giga pendant le géant : il reste géant.
          this.giga.set(e.unit, { ...prev });
        } else if (plain) {
          // Même taille à l'écran que le héros copié : rapport des tailles du manifeste (taille / hauteur d'image).
          const px = (k: string) => {
            const a = manifest.assets[k.replace(/^unit_/, '').replace(/__\w+$/, '')] as { size?: number; frameHeight?: number } | undefined;
            return a?.size && a.frameHeight ? a.size / a.frameHeight : 0;
          };
          const ratio = useSkin && px(key) > 0 && px(skinKey!) > 0 ? px(skinKey!) / px(key) : 1;
          this.giga.set(e.unit, { key, scale: (e.scale ?? 1) * ratio, skin: useSkin, theme: false });
          if (useSkin) {
            v.sprite.setTexture(skinKey!, frameAt(h.scene, skinKey!, v.dir));
            v.sprite.anims.stop();
            v.gait = undefined;
          }
        } else {
          const base = useSkin ? skinKey! : key;
          const mono = monoTexture(h.scene, base);
          if (mono) {
            cloneAnims(h.scene, base, mono);
            this.giga.set(e.unit, { key, scale: e.scale ?? (useSkin ? 1 : 1.3), skin: useSkin, theme: useSkin });
            v.sprite.setTexture(mono, useSkin ? frameAt(h.scene, mono, v.dir) : v.sprite.frame.name);
            v.sprite.anims.stop();
            v.gait = undefined;
          }
        }
        // Thème du géant, en fondu enchaîné avec la musique de combat, tant qu'il reste grand.
        if (useSkin && !plain) sound.heroTheme(true);
        if (plain) {
          // Copie de Triple T : nuage violet, sans secousse (l'hypnose a déjà son flash).
          this.burst(u.x, u.y - u.radius, 14, 0xb98cff, 70);
          break;
        }
        h.scene.cameras.main.flash(120, 255, 255, 255);
        h.shake(220, 0.01);
        this.burst(u.x, u.y - u.radius, 18, 0xffffff, 90);
        break;
      }
      case 'cleave':
        this.cone(e);
        break;
      case 'death':
        // Géant K.O. : son thème s'efface tout de suite.
        if (this.giga.get(e.unit)?.theme) sound.heroTheme(false);
        break;
      default:
        break;
    }
  }

  /**
   * Coup en cône du géant : éventail blanc cerné de noir qui part de lui et s'évanouit (charte : aplats, contour noir),
   * secousse proportionnelle au nombre de victimes.
   */
  private cone(e: Extract<BattleEvent, { type: 'cleave' }>): void {
    const h = this.host;
    const g = h.scene.add.graphics().setDepth(9000);
    const half = ((e.angle / 2) * Math.PI) / 180;
    const a0 = Math.atan2(e.dirY, e.dirX);
    const r = e.range * h.scale;
    const x = e.x * h.scale;
    const y = e.y * h.scale;
    const draw = (p: number) => {
      g.clear();
      const rr = r * (0.55 + 0.45 * Math.min(1, p * 3));
      const alpha = Math.max(0, 1 - p);
      g.fillStyle(0xffffff, 0.55 * alpha);
      g.slice(x, y, rr, a0 - half, a0 + half, false).fillPath();
      g.lineStyle(4, 0x000000, alpha);
      g.beginPath();
      g.arc(x, y, rr, a0 - half, a0 + half, false);
      g.strokePath();
      g.lineStyle(2, 0xffffff, alpha);
      for (let k = -1; k <= 1; k++) {
        const a = a0 + (k * half) / 1.4;
        g.lineBetween(x + Math.cos(a) * rr * 0.45, y + Math.sin(a) * rr * 0.45, x + Math.cos(a) * rr * 1.05, y + Math.sin(a) * rr * 1.05);
      }
    };
    draw(0);
    this.cones.push({ g, from: h.battleTime() });
    const life = 0.35;
    const tick = () => {
      const p = (h.battleTime() - this.cones.find((c) => c.g === g)!.from) / life;
      if (p >= 1) {
        g.destroy();
        this.cones = this.cones.filter((c) => c.g !== g);
        h.scene.events.off('update', tick);
        return;
      }
      draw(p);
    };
    h.scene.events.on('update', tick);
    h.scene.events.once('shutdown', () => h.scene.events.off('update', tick));
    h.shake(120 + 30 * Math.min(4, e.hits), 0.006 + 0.002 * Math.min(4, e.hits));
    this.burst(e.x + e.dirX * e.range * 0.7, e.y + e.dirY * e.range * 0.7, 10, 0xffffff, 80);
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
    this.poseHead(u, v, t);
    if (u.disableAnim && u.transformUntil > t) {
      this.poseDisabled(u, v, t);
      this.poseShades(u, v, t);
      return;
    }
    // Fin du mode Giga : retour à ses couleurs.
    const original = this.giga.get(u.index);
    if (original && !(u.buff && u.buff.until > t)) {
      this.giga.delete(u.index);
      if (original.theme) sound.heroTheme(false);
      s.setTexture(original.key, original.skin ? frameAt(h.scene, original.key, v.dir) : s.frame.name);
      s.anims.stop();
      v.gait = undefined;
    } else if (original) {
      // Encore plus musclé : plus gros (un tiers, ou sa grande sheet de géant), et une pulsation de puissance.
      const k = original.scale + Math.sin(t * 9) * 0.03;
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
      this.poseShades(u, v, t);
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
      this.poseShades(u, v, t);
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
    else if (this.entry(u)?.groove && u.stunTimer <= 0 && !original) {
      // DJ Grelot danse en permanence : balancement des hanches et petits sauts en rythme.
      const beat = t * 7 + u.index;
      s.setAngle(s.angle + Math.sin(beat) * 10);
      s.y -= Math.round(Math.abs(Math.sin(beat)) * 2) * h.scale;
      if (Math.floor(t * 12) % 9 === 0) this.spark(u, DISCO[Math.floor(t * 3 + u.index) % DISCO.length]);
    }
    this.poseShades(u, v, t);
  }

  /** Gag de pose après un sort, déclaré dans le manifeste (afterCast) pour le visuel de l'unité. */
  private afterCast(u: Unit): boolean {
    return this.entry(u)?.afterCast === 'aura';
  }

  /** Entrée de sheet du manifeste pour le visuel de l'unité. */
  private entry(u: Unit): Extract<(typeof manifest.assets)[string], { type: 'spritesheet' }> | undefined {
    const entry = manifest.assets[u.visual];
    return entry?.type === 'spritesheet' ? entry : undefined;
  }

  /** Une image : chaque sort de mise hors jeu, les petits nuages des boudeurs, et le ménage des unités tombées. */
  private update(): void {
    const t = this.host.battleTime();
    const units = this.host.units();
    this.zones = this.zones.filter((z) => {
      if (t > z.until + 0.4 || t < z.from - 0.1) {
        z.g.destroy();
        z.lights.destroy();
        z.cloud?.destroy();
        return false;
      }
      this.drawZone(z, t);
      return true;
    });
    for (const [i, g] of this.sulkClouds) {
      const u = units[i];
      if (!u || u.state === 'dead' || u.disableAnim !== 'sulk' || u.transformUntil <= t) {
        g.destroy();
        this.sulkClouds.delete(i);
      }
    }
    for (const [i, sh] of this.shades) {
      const u = units[i];
      if (!u || u.state === 'dead' || t > sh.until || t < sh.from - 0.1) {
        sh.g.destroy();
        this.shades.delete(i);
      }
    }
    for (const [i, hd] of this.heads) {
      if (t > hd.until || t < hd.from - 0.1 || units[i]?.state === 'dead') this.dropHead(i);
    }
  }

  // ------------------------------------------------------------ danse et bouderie

  private openZone(e: Extract<BattleEvent, { type: 'disableZone' }>): void {
    const scene = this.host.scene;
    const t = this.host.battleTime();
    const g = scene.add.graphics().setDepth(9550);
    const lights = scene.add.graphics().setDepth(0.5);
    const big = e.anim === 'sulk' ? 'gloom_big' : 'disco_ball';
    const cloud = scene.anims.exists(big) ? scene.add.sprite(0, 0, big).setDepth(9550).play(big) : undefined;
    this.zones.push({ anim: e.anim, x: e.x, y: e.y, radius: e.radius, from: t, until: t + e.duration, g, lights, cloud });
    // Le sort tombe : petit flash à ses couleurs.
    const color = e.anim === 'dance' ? 0xff5ad8 : 0x9a9aaa;
    this.burst(e.x, e.y - 30, 14, color, 70);
  }

  /** Boule disco qui descend et tourne (taches de lumière sur la neige), ou gros nuage gris qui pleut. */
  private drawZone(z: Zone, t: number): void {
    const sc = this.host.scale;
    const { g, lights } = z;
    g.clear();
    lights.clear();
    // Descend en 0,35 s, remonte (ou se dissipe) dans les 0,4 dernières secondes.
    const down = Math.min(1, (t - z.from) / 0.35);
    const up = Math.max(0, (t - z.until) / 0.4);
    const ease = 1 - (1 - down) * (1 - down);
    const hover = z.y - 34;
    const y = hover - (1 - ease) * 50 - up * 50;
    const alpha = 1 - up;
    if (z.anim === 'dance') {
      // Ficelle, boule à facettes en damier qui défile (elle tourne), reflets.
      g.lineStyle(sc, 0xd8d8e0, alpha).lineBetween(z.x * sc, (y - 60) * sc, z.x * sc, (y - 6) * sc);
      if (z.cloud) {
        // Boule PixelLab (environ 22 px dans l'image) ramenée à 20 px monde ; la ficelle descend jusqu'à son nœud.
        z.cloud.setPosition(z.x * sc, y * sc).setAlpha(alpha).setScale((20 / 22) * sc);
      } else {
        const r = 9;
        g.fillStyle(0x000000, alpha).fillCircle(z.x * sc, y * sc, (r + 1) * sc);
        const shift = Math.floor(t * 10);
        for (let fy = -r; fy < r; fy += 2)
          for (let fx = -r; fx < r; fx += 2) {
            if (fx * fx + fy * fy > r * r - 2) continue;
            const k = (((fx + fy) / 2 + shift) % 3 + 3) % 3;
            g.fillStyle(k === 0 ? 0xffffff : k === 1 ? 0xb8c0d0 : 0x6a7088, alpha).fillRect((z.x + fx) * sc, (y + fy) * sc, 2 * sc, 2 * sc);
          }
        // Petit nœud rouge de Noël en haut de la boule.
        g.fillStyle(0xd83b3b, alpha).fillRect((z.x - 2) * sc, (y - r - 2) * sc, 4 * sc, 2 * sc);
      }
      // Taches de lumière qui tournent sur la mêlée.
      for (let k = 0; k < 8; k++) {
        const a = t * 2.2 + (k * Math.PI * 2) / 8;
        const d = z.radius * (0.45 + 0.4 * ((k % 2) ? 1 : 0.5));
        lights.fillStyle(DISCO[k % DISCO.length], 0.55 * alpha * down).fillRect(Math.round(z.x + Math.cos(a) * d) * sc, Math.round(z.y + Math.sin(a) * d * 0.55) * sc, 4 * sc, 3 * sc);
      }
      return;
    }
    if (z.cloud) {
      // Gros nuage PixelLab : la pluie est dans l'animation. Image de 64 px environ 2,3 fois le rayon de la zone.
      z.cloud.setPosition(z.x * sc, (y + 4) * sc).setAlpha(alpha).setScale(((z.radius * 2.3) / z.cloud.width) * sc);
      return;
    }
    // Nuage gris : grappe de boules sombres, liseré clair, pluie fine en dessous.
    const puffs = [[-9, 1, 6], [-3, -2, 7], [4, -1, 7], [10, 1, 5], [0, 2, 6]];
    for (const [dx, dy, r] of puffs) g.fillStyle(0x000000, alpha).fillCircle((z.x + dx) * sc, (y + dy) * sc, (r + 1) * sc);
    for (const [dx, dy, r] of puffs) g.fillStyle(0x6a6a78, alpha).fillCircle((z.x + dx) * sc, (y + dy) * sc, r * sc);
    for (const [dx, dy, r] of puffs) g.fillStyle(0x8a8a98, alpha).fillCircle((z.x + dx - 1) * sc, (y + dy - 2) * sc, (r - 3) * sc);
    for (let k = 0; k < 10; k++) {
      const rx = z.x - 12 + ((k * 7) % 25);
      const fall = ((t * 60 + k * 13) % 26);
      g.fillStyle(0x9ab8e8, 0.8 * alpha).fillRect(rx * sc, (y + 6 + fall) * sc, sc, 2 * sc);
    }
  }

  /** Danse (aux couleurs de son camp, notes qui volent) ou bouderie (assis, tête basse, petit nuage de pluie). */
  private poseDisabled(u: Unit, v: UnitView, t: number): void {
    const s = v.sprite;
    const sc = this.host.scale;
    if (u.disableAnim === 'dance') {
      const beat = t * 12 + u.index * 0.9;
      s.setAngle(Math.sin(beat) * 18);
      s.y -= Math.round(Math.abs(Math.sin(beat)) * 3) * sc;
      if (Math.floor(t * 20 + u.index) % 7 === 0) this.spark(u, DISCO[(u.index + Math.floor(t * 4)) % DISCO.length]);
      return;
    }
    // Assis par terre, face à nous, qui boude.
    if (v.dir !== undefined) v.dir = 0;
    s.setAngle(0);
    s.setScale(s.scaleX * 1.08, s.scaleY * 0.7);
    const scene = this.host.scene;
    let g = this.sulkClouds.get(u.index);
    if (!g) {
      g = scene.anims.exists('gloom_small')
        ? scene.add.sprite(0, 0, 'gloom_small').setDepth(9540).play({ key: 'gloom_small', startFrame: u.index % 8 })
        : scene.add.graphics().setDepth(9540);
      this.sulkClouds.set(u.index, g);
    }
    const x = s.x / sc;
    const top = (s.y - Math.abs(s.displayHeight) * 0.75) / sc - 5;
    if (!('clear' in g)) {
      // Nuage PixelLab (pluie comprise), environ 22 px monde de côté au-dessus de la tête.
      g.setPosition(x * sc, (top + 2) * sc).setScale((22 / g.width) * sc);
      return;
    }
    g.clear();
    g.fillStyle(0x000000, 1).fillRect((x - 5) * sc, (top - 3) * sc, 10 * sc, 5 * sc).fillRect((x - 3) * sc, (top - 5) * sc, 6 * sc, 3 * sc);
    g.fillStyle(0x7a7a88, 1).fillRect((x - 4) * sc, (top - 2) * sc, 8 * sc, 3 * sc).fillRect((x - 2) * sc, (top - 4) * sc, 4 * sc, 3 * sc);
    for (let k = 0; k < 3; k++) {
      const fall = (t * 30 + k * 4 + u.index * 3) % 8;
      g.fillStyle(0x9ab8e8, 1).fillRect((x - 3 + k * 3) * sc, (top + 2 + fall) * sc, sc, sc * 2);
    }
  }

  // ------------------------------------------------------------ Mr Fridge

  /** Des lunettes de soleil tombent du ciel sur son nez pendant la prise d'élan (« Deal with it »). */
  private dropShades(unit: number, windup: number): void {
    const t = this.host.battleTime();
    this.shades.get(unit)?.g.destroy();
    // Si la roulade ne part pas (sonné pendant l'élan), elles s'en vont peu après.
    this.shades.set(unit, { g: this.host.scene.add.graphics().setDepth(9560), from: t, until: t + windup + 1 });
  }

  private poseShades(u: Unit, v: UnitView, t: number, early = false): void {
    const sh = this.shades.get(u.index);
    if (!sh || early) return;
    const s = v.sprite;
    const sc = this.host.scale;
    const fall = Math.min(1, (t - sh.from) / Math.max(0.05, Math.min(0.4, sh.until - sh.from)));
    const dh = Math.abs(s.displayHeight);
    // Les yeux : un peu au-dessus de l'origine (0,75 de la hauteur), sur la tête, qui tourne avec la boule.
    const d = dh * (0.75 - (this.entry(u)?.headCut ?? 0.5) * 0.62);
    const a = (s.angle * Math.PI) / 180;
    const drop = (1 - fall) * (1 - fall) * 50 * sc;
    const g = sh.g;
    g.clear();
    g.setPosition(s.x + Math.sin(a) * d, s.y - Math.cos(a) * d - drop).setAngle(s.angle);
    const w = Math.max(3, Math.round(dh / sc / 14));
    const f = u.facing >= 0 ? 1 : -1;
    // Monture noire en pixels : deux verres carrés, un pont, un reflet blanc sur chaque verre.
    g.fillStyle(0x000000, 1).fillRect(-(w * 2 + 1) * sc, -sc, (w * 4 + 2) * sc, sc);
    g.fillRect(-(w * 2 + 1) * sc, 0, w * 2 * sc, w * sc).fillRect(sc, 0, w * 2 * sc, w * sc);
    g.fillStyle(0xffffff, 1).fillRect((f > 0 ? -w * 2 : 2) * sc, 0, sc, sc).fillRect((f > 0 ? 2 : -w * 2) * sc + w * 2 * sc - 2 * sc, 0, sc, sc);
  }

  /** Gag rare : après un gros coup, sa tête se détache et roule, son corps la cherche à tâtons. Une fois par combat au plus. */
  private maybeLoseHead(u: Unit | undefined, damage: number, knockback: number): void {
    if (!u || u.state === 'dead' || u.roll || this.headDone.has(u.index)) return;
    const cut = this.entry(u)?.headCut;
    if (!cut || (damage < 8 && knockback < 100)) return;
    const t = this.host.battleTime();
    if (t < 8) return;
    this.headDone.add(u.index);
    // Pas à chaque combat : la moitié des seeds environ (tirage pur, même vidéo à chaque lecture).
    if (randAt(u.index * 97 + 11, 4242) >= 0.55) return;
    const v = this.host.views()[u.index];
    const s = v.sprite;
    const fh = s.frame.height;
    const img = this.host.scene.add.image(s.x, s.y, s.texture.key, s.frame.name).setScale(s.scaleX, s.scaleY).setOrigin(0.5, cut / 2).setDepth(s.depth + 0.002);
    img.setCrop(0, 0, s.frame.width, fh * cut);
    s.setCrop(0, fh * cut, s.frame.width, fh * (1 - cut));
    this.heads.set(u.index, { img, from: t, until: t + 2.4, dir: knockback >= 0 && u.facing < 0 ? 1 : -1 });
    sound.play('bonk');
  }

  private poseHead(u: Unit, v: UnitView, t: number): void {
    const hd = this.heads.get(u.index);
    if (!hd) return;
    const s = v.sprite;
    const sc = this.host.scale;
    const cut = this.entry(u)?.headCut ?? 0.5;
    const p = (t - hd.from) / (hd.until - hd.from);
    // La tête file, rebondit et tourne ; dans le dernier quart, elle revient se poser sur le corps.
    const away = p < 0.75 ? Math.sin(Math.min(1, p / 0.5) * Math.PI * 0.5) : 1 - (p - 0.75) / 0.25;
    const dist = 26 * sc * away * hd.dir;
    const hop = Math.abs(Math.sin(p * Math.PI * 4)) * 4 * sc * (1 - p);
    const dh = Math.abs(s.displayHeight);
    const headY = s.y - dh * (0.75 - cut / 2);
    hd.img.setPosition(s.x + dist, headY - hop + (p < 0.75 ? dh * cut * 0.5 * Math.min(1, p * 4) : dh * cut * 0.5 * (1 - (p - 0.75) / 0.25))).setAngle(p < 0.75 ? p * 900 * hd.dir : 0).setDepth(s.depth + 0.002);
    // Le corps cherche à tâtons : il pivote d'un côté à l'autre.
    s.setAngle(Math.sin(t * 6) * 9);
  }

  private dropHead(i: number): void {
    const hd = this.heads.get(i);
    if (!hd) return;
    hd.img.destroy();
    this.heads.delete(i);
    this.host.views()[i]?.sprite.setCrop();
  }

  // ------------------------------------------------------------ Patate Raclette

  /** Petite patate posée à l'impact ; si une autre est tombée tout près juste avant, les deux fusionnent. */
  private mergeImpact(x: number, y: number): void {
    const t = this.host.battleTime();
    this.impacts = this.impacts.filter((i) => t - i.t < 0.8 && t >= i.t);
    const twin = this.impacts.find((i) => !i.used && Math.hypot(i.x - x, i.y - y) < 14);
    if (twin) {
      twin.used = true;
      this.potato((twin.x + x) / 2, (twin.y + y) / 2, 2, true);
      sound.play('potato_merge');
      return;
    }
    this.impacts.push({ x, y, t, used: false });
    this.potato(x, y, 1, false);
  }

  /** Patate en pixels (dorée, taches, fromage qui coule) : petite, ou grosse quand deux ont fusionné. */
  private potato(x: number, y: number, k: number, big: boolean): void {
    const scene = this.host.scene;
    const sc = this.host.scale;
    const g = scene.add.graphics().setDepth(y * sc * 0.01 + 0.005);
    const w = 5 * k;
    const hgt = 4 * k;
    const p = (px: number, py: number, pw: number, ph: number, c: number) => g.fillStyle(c, 1).fillRect(px * sc, py * sc, pw * sc, ph * sc);
    p(-w / 2 - 1, -hgt, w + 2, hgt + 1, 0x000000);
    p(-w / 2, -hgt + 1, w, hgt - 1, 0xc8903a);
    p(-w / 2 + 1, -hgt + 1, w - 2, 1, 0xe8b860);
    p(-w / 2 + 1, -1, 1, 1, 0x7a5020);
    p(w / 2 - 2, -hgt + 2, 1, 1, 0x7a5020);
    // Fromage fondu sur le dessus, qui coule sur un côté.
    p(-w / 2, -hgt, w - 1, 1, 0xffd84a);
    p(-w / 2 + 1, -hgt + 1, 1, Math.max(1, k), 0xffd84a);
    g.setPosition(x * sc, y * sc);
    if (big) {
      g.setScale(0.4);
      scene.tweens.add({ targets: g, scale: 1, duration: 260, ease: 'Back.easeOut' });
      this.burst(x, y - 3, 10, 0xffd84a, 50);
    }
    scene.tweens.add({ targets: g, alpha: 0, delay: big ? 900 : 450, duration: 300, onComplete: () => g.destroy() });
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
/** Image de repos (première colonne) de la direction dir dans une sheet en 8 directions. */
function frameAt(scene: Phaser.Scene, key: string, dir: number | undefined): number {
  const tex = scene.textures.get(key);
  const f = tex.get(0);
  const columns = Math.max(1, Math.round(tex.getSourceImage().width / (f?.cutWidth || 1)));
  return (dir ?? 0) * columns;
}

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
