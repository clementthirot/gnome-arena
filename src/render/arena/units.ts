// Dessin et animation des unités à chaque image : position interpolée, vol et ombre, allure (marche, course, garde),
// coups, lancers et réactions calés sur la simulation, poses de fin, transformation (skin du thème).
import Phaser from 'phaser';
import { hypnoSlowdown } from '../../sim/effects/hypnosis';
import type { Unit } from '../../sim/types';
import { animKey, directionOf, type Gait, type UnitView } from '../animations';
import { overlayTexture } from '../eggs';
import { manifest } from '../manifest';
import { randAt, streamFrom } from '../random';
import { TEAM_COLORS } from '../text';
import type { ArenaScene } from '../scenes/ArenaScene';
import { hex, SCALE } from './constants';

const STRIKE = /_(attack|kick|throw)/;
const REACTION = /_(hurt|getup)/;
const PARTY = /_(cheer|toast)_/;

export class UnitAnimator {
  /** Ombres des unités en l'air. */
  private readonly airGfx: Phaser.GameObjects.Graphics;

  constructor(
    private readonly s: ArenaScene,
    airGfx: Phaser.GameObjects.Graphics,
  ) {
    this.airGfx = airGfx;
  }

  /** Vitesse de la simulation par rapport au temps réel (accéléré, ralenti). */
  simRate(): number {
    return Math.max(0.05, this.s.timeScale * this.s.cinema.slowmo);
  }

  /** Joue une animation ponctuelle de la sprite sheet si le manifeste la fournit. */
  playOnce(view: UnitView, name: 'attack' | 'death'): void {
    const key = animKey(view, name);
    if (!this.s.anims.exists(key)) return;
    view.sprite.anims.timeScale = 1;
    view.gait = undefined;
    view.strikeHit = undefined;
    view.sprite.play(key);
  }

  /**
   * Allure en boucle d'une unité au sol qui ne frappe pas : course quand elle fonce, marche quand elle avance
   * lentement ou piétine au contact, garde de combat à l'arrêt face à un adversaire, pose fixe sinon.
   * Un léger délai et des seuils décalés évitent de basculer d'une allure à l'autre à chaque image.
   */
  private playGait(u: Unit, v: UnitView, units: readonly Unit[], stunned: boolean): void {
    const s = this.s;
    const has = (name: string) => s.anims.exists(animKey(v, name));
    const speed = stunned ? 0 : Math.hypot(u.vx, u.vy);
    const ratio = speed / Math.max(1, u.speed);
    const t = u.target >= 0 ? units[u.target] : undefined;
    const foe = t && t.state !== 'dead' ? t : undefined;
    const gap = foe ? Math.hypot(foe.x - u.x, foe.y - u.y) - u.radius - foe.radius : Infinity;
    const contact = gap < 6;
    const prev = v.gait;
    let gait: Gait;
    if (v.poseGait) gait = v.poseGait;
    else if (speed <= (prev === 'walk' || prev === 'stroll' ? 3 : 5)) gait = foe && gap < 40 && !s.ending ? 'guard' : 'idle';
    // Au contact, on ne court pas : on se replace en marchant. Ailleurs, la course dès que l'unité prend de la vitesse.
    else if (contact || ratio < (prev === 'walk' ? 0.4 : 0.55)) gait = 'stroll';
    else gait = 'walk';
    if (prev && gait !== prev && s.time.now - (v.gaitSince ?? 0) < 140) gait = prev;
    // Animation absente de la sheet : la marche retombe sur la course (ralentie), la garde sur la pose fixe.
    let name: string = gait;
    if (name === 'stroll' && !has('stroll')) name = 'walk';
    if (name === 'walk' && !has('walk')) name = has('stroll') ? 'stroll' : 'idle';
    if (name === 'guard' && !has('guard')) name = 'idle';
    if (name === 'idle') name = this.endPose(u, has) ?? name;
    const key = animKey(v, name);
    if (!s.anims.exists(key)) return;
    if (gait !== prev) {
      v.gait = gait;
      v.gaitSince = s.time.now;
    }
    // La cadence suit la vitesse réelle (les pieds ne glissent plus) et l'accéléré/ralenti du combat.
    const pace = name === 'walk' ? Phaser.Math.Clamp(ratio / 0.85, 0.7, 1.4) : name === 'stroll' ? (gait === 'stroll' ? Phaser.Math.Clamp(ratio / 0.4, 0.6, 1.3) : 0.55) : 1;
    // Hypnose : les unités ralenties bougent les pieds au ralenti, elles aussi.
    v.sprite.anims.timeScale = (pace * this.simRate()) / hypnoSlowdown(s.battle, u);
    if (v.sprite.anims.currentAnim?.key !== key || !v.sprite.anims.isPlaying) v.sprite.play(key, true);
  }

  /**
   * Fin de combat, à l'arrêt : les vainqueurs fêtent (bras levés ou chope levée, un sur deux),
   * les survivants du camp battu tapent le sol à genoux. Rien si la sheet n'a pas ces animations.
   */
  private endPose(u: Unit, has: (name: string) => boolean): string | undefined {
    const winner = this.s.battle.result?.winner;
    if (!this.s.ending || !winner || winner === 'draw') return undefined;
    if (u.team !== winner) return has('sulk') ? 'sulk' : undefined;
    const pick = u.index % 2 ? ['toast', 'cheer'] : ['cheer', 'toast'];
    return pick.find(has);
  }

  /**
   * Coup au corps à corps : l'image d'impact de l'animation tombe pile quand le coup touche.
   * Sans animation de coup de pied, on rejoue le coup de poing.
   */
  playStrike(view: UnitView, name: 'attack' | 'kick', windup: number): void {
    const s = this.s;
    const entry = manifest.assets[view.sprite.texture.key.replace(/^unit_/, '').replace(/__\w+$/, '')];
    const anims = entry?.type === 'spritesheet' ? entry.animations : undefined;
    const move = name === 'kick' && anims?.kick && s.anims.exists(animKey(view, 'kick')) ? 'kick' : 'attack';
    const anim = anims?.[move];
    const key = animKey(view, move);
    if (!anim || !s.anims.exists(key)) return;
    const hit = anim.hit ?? Math.floor(anim.frames.length / 2);
    // hit images avant l'impact : la cadence qui les fait tenir dans le temps d'armé.
    const fps = windup > 0 && hit > 0 ? Phaser.Math.Clamp((hit / windup) * this.simRate(), 4, 40) : anim.fps;
    view.sprite.anims.timeScale = 1;
    view.gait = undefined;
    view.strikeHit = hit;
    view.sprite.play({ key, frameRate: fps });
  }

  /** Animation de lancer d'une unité (tir à distance), si sa sheet en a une. */
  private throwAnim(view: UnitView): { frames: number[]; fps: number; hit?: number } | undefined {
    const entry = manifest.assets[view.sprite.texture.key.replace(/^unit_/, '').replace(/__\w+$/, '')];
    const anim = entry?.type === 'spritesheet' ? entry.animations.throw : undefined;
    return anim && this.s.anims.exists(animKey(view, 'throw')) ? anim : undefined;
  }

  /** Temps (s de combat) entre le début du lancer et le lâcher de l'objet, 0 sans animation de lancer. */
  throwLead(owner: number): number {
    const view = this.s.views[owner];
    const anim = view && this.throwAnim(view);
    return anim ? (anim.hit ?? 0) / anim.fps : 0;
  }

  /** Tir à distance : le bras s'arme puis lance ; l'objet quitte la main à l'image hit (voir FxLayer.leadFor). */
  playThrow(view: UnitView): boolean {
    const anim = this.throwAnim(view);
    if (!anim) return false;
    view.sprite.anims.timeScale = 1;
    view.gait = undefined;
    view.strikeHit = anim.hit;
    view.sprite.play({ key: animKey(view, 'throw'), frameRate: anim.fps * this.simRate() });
    return true;
  }

  /** Réaction (coup encaissé, relevé) : n'interrompt pas un coup en train de partir. */
  playReaction(view: UnitView, name: 'hurt' | 'getup'): void {
    const key = animKey(view, name);
    const current = view.sprite.anims.currentAnim?.key ?? '';
    if (view.sprite.anims.isPlaying && STRIKE.test(current)) return;
    const anim = this.s.anims.get(key);
    if (!anim) return;
    view.sprite.anims.timeScale = 1;
    view.gait = undefined;
    view.sprite.play({ key, frameRate: anim.frameRate * this.simRate() });
  }

  /** En vol : pose figée du coup encaissé (sinon la pose fixe), dans la direction du regard. */
  private holdAirPose(view: UnitView): void {
    const hurt = this.s.anims.get(animKey(view, 'hurt')) ?? this.s.anims.get(animKey(view, 'idle'));
    if (!hurt?.frames.length) return;
    const frame = hurt.frames[Math.min(2, hurt.frames.length - 1)].textureFrame;
    if (view.sprite.anims.isPlaying) view.sprite.anims.stop();
    if (view.sprite.frame.name !== String(frame)) view.sprite.setFrame(frame);
  }

  /** Place et anime toutes les unités (alpha : interpolation entre deux ticks ; dt : temps réel accéléré, s). */
  draw(alpha: number, dt: number): void {
    const s = this.s;
    const units = s.battle.units;
    const prev = s.prev;
    const now = s.time.now;
    const flight = manifest.staging.flight;
    this.airGfx.clear();
    s.crowd.smoke();
    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const v = s.views[i];
      const x = (prev[i].x + (u.x - prev[i].x) * alpha + v.offX) * SCALE;
      const y = (prev[i].y + (u.y - prev[i].y) * alpha + v.offY) * SCALE;
      // Hauteur affichée exagérée : le corps se détache franchement de son ombre.
      const z = Math.max(0, prev[i].z + (u.z - prev[i].z) * alpha) * flight.heightScale;
      v.sprite.setPosition(Math.round(x), Math.round(y - z * SCALE));
      if (z > 0 || u.z > 0) {
        // Pose de vol tant que la simulation le dit en l'air (pas sur l'image d'atterrissage interpolée, qui couperait le relevé).
        if (u.state !== 'dead' && u.z > 0) this.holdAirPose(v);
        // En l'air : l'ombre reste au sol et rétrécit avec la hauteur, le corps suit son arc.
        const shrink = Math.max(0.3, 1 - z / 200);
        this.airGfx.fillStyle(0x000000, flight.shadow * shrink).fillEllipse(x, y, u.radius * 2.4 * SCALE * shrink, u.radius * 1.1 * SCALE * shrink);
        if (u.state === 'dead' && flight.koSpin) v.sprite.setAngle(v.sprite.angle + v.spin * dt);
        else {
          // Tête dans le sens du vol : penché en montant, à plat au sommet, plongeant en retombant.
          const sx = u.vx;
          const sy = u.vy - u.vz * flight.heightScale;
          const travel = (Math.atan2(sx, -sy) * 180) / Math.PI;
          // Les petits rebonds restent presque droits : l'inclinaison grandit avec la hauteur.
          const target = Phaser.Math.Angle.WrapDegrees(travel * flight.tilt * Math.min(1, z / 25));
          v.sprite.setAngle(v.sprite.angle + Phaser.Math.Angle.ShortestBetween(v.sprite.angle, target) * Math.min(1, dt * 14));
        }
        if (flight.trailMs > 0 && now >= (v.trailAt ?? 0)) {
          // Pointillés de la trajectoire, qui s'effacent derrière le personnage.
          v.trailAt = now + flight.trailMs;
          s.particles.push({ x: x / SCALE, y: (y - z * SCALE) / SCALE - 2, vx: 0, vy: 0, life: 0.35, maxLife: 0.35, color: 0xfff4d6, size: 1 });
        }
        const grow = 1 + Math.min(0.35, z / 300);
        v.sprite.setScale(v.baseScale * grow * (2 - v.squash), v.baseScale * grow * v.squash);
        v.sprite.setDepth(9500 + y * 0.001);
        if (u.state !== 'dead') s.overlays.drawHud(u, v);
        continue;
      }
      // Avalée (brique swallow) : hors de l'écran jusqu'à être recrachée.
      if (u.swallowed) {
        v.sprite.setVisible(false);
        continue;
      }
      this.syncSkin(u, v);
      if (u.state === 'dead') continue;
      v.facing = u.facing;
      v.sprite.setDepth(y * 0.01);
      // Petit sautillement de marche, plus nerveux en fuite.
      const stunned = u.stunTimer > 0;
      const moving = !stunned && Math.hypot(u.vx, u.vy) > 4;
      // Un coup va jusqu'à l'impact, puis cède si l'unité repart (pas de coup de pied qui glisse sur le sol) ;
      // une réaction (coup encaissé, relevé) cède dès que l'unité repart.
      const current = v.sprite.anims.currentAnim?.key ?? '';
      const rank = (v.sprite.anims.currentFrame?.index ?? 1) - 1;
      const striking = STRIKE.test(current) && !(moving && rank > (v.strikeHit ?? Infinity));
      const busy = v.sprite.anims.isPlaying && (striking || (REACTION.test(current) && !moving));
      if (v.dir === undefined) v.sprite.setFlipX(v.poseFlip ?? u.facing < 0);
      else if (!busy) {
        // 8 directions : on regarde où l'on va, sinon sa cible, sinon son camp d'en face.
        const t = u.target >= 0 ? units[u.target] : undefined;
        if (v.poseDir !== undefined) v.dir = v.poseDir;
        // Avant le coup d'envoi (scénette, dézoom) : chaque camp regarde l'autre, jamais tous de profil.
        else if (!s.running && !s.ending) v.dir = u.team === 'gnomes' ? 4 : 0;
        else if (s.ending && !moving) v.dir = s.battle.result?.winner === 'draw' ? v.dir : 0;
        else if (moving) v.dir = directionOf(u.vx, u.vy);
        else if (t && t.state !== 'dead') v.dir = directionOf(t.x - u.x, t.y - u.y);
        else v.dir = directionOf(u.facing, 0);
      }
      // Sonné au sol : pas de marche sur place (le relevé, s'il joue, va jusqu'au bout).
      if (!busy) this.playGait(u, v, units, stunned);
      const celebrating = s.ending && s.battle.result?.winner === u.team;
      if (v.dir !== undefined) {
        // 8 directions : l'animation fait la marche ; les vainqueurs sautent sur place, sans se déformer.
        v.sprite.setScale(v.baseScale * (2 - v.squash), v.baseScale * v.squash);
        if (celebrating && !PARTY.test(v.sprite.anims.currentAnim?.key ?? '')) v.sprite.y -= Math.round(Math.abs(Math.sin(now / 160 + i * 0.7)) * 3) * SCALE;
      } else {
        const hop = moving || celebrating ? Math.abs(Math.sin(now / (u.state === 'flee' || celebrating ? 50 : 90) + i)) * (celebrating ? 0.2 : 0.08) : 0;
        v.sprite.setScale(v.baseScale * (2 - v.squash) * (1 - hop * 0.5), v.baseScale * v.squash * (1 + hop));
      }
      // Bonhomme de neige : il fond à mesure qu'il perd des PV.
      if (v.shrinkMin !== undefined && v.shrinkMin < 1) {
        const k = v.shrinkMin + (1 - v.shrinkMin) * Math.max(0, u.hp / u.maxHp);
        v.sprite.setScale(v.sprite.scaleX * k, v.sprite.scaleY * k);
      }
      if (v.poseAngle !== undefined) v.sprite.setAngle(v.poseAngle);
      else if (v.whirlUntil > now) v.sprite.setAngle(((v.whirlUntil - now) * 1.6) % 360);
      else if (u.charging && v.rollOnCharge) v.sprite.setAngle((s.battle.time * 900 * u.facing) % 360);
      else if (u.gag === 'dance') v.sprite.setAngle(Math.sin(now / 90) * 22);
      else if (u.stunTimer > 0) v.sprite.setAngle(Math.sin(now / 40) * 14);
      else if (u.charging) v.sprite.setAngle(u.facing * 12);
      else if (u.state === 'flee') v.sprite.setAngle(Math.sin(now / 60) * 10);
      else v.sprite.setAngle(0);

      s.sigFx.pose(u, v);
      s.finale.angryLook(u, v);
      s.overlays.drawHud(u, v);
    }
    s.overlays.follow();
  }

  /**
   * Transformation (pain d'épices, charbon) : le sprite laisse la place à l'apparence du thème le temps
   * de l'effet, puis revient dans un petit nuage. Uniquement visuel : la simulation dit qui est transformé.
   */
  private syncSkin(u: Unit, v: UnitView): void {
    const s = this.s;
    const on = u.state !== 'dead' && u.transformUntil > s.battle.time;
    if (on) {
      if (!v.skin) {
        const tex = overlayTexture(s, u.transformSkin, SCALE);
        if (!tex) return;
        v.skin = s.add.image(0, 0, tex.key).setScale(tex.scale).setOrigin(0.5, 0.75);
        // Silhouette pleine aux couleurs du camp, un peu plus grande, derrière le biscuit ou le charbon.
        v.skinRim = s.add.image(0, 0, tex.key).setScale(tex.scale * 1.22).setOrigin(0.5, 0.72).setTintFill(hex(TEAM_COLORS[u.team].main));
        s.tweens.add({ targets: v.skin, scale: { from: tex.scale * 1.6, to: tex.scale }, duration: 220, ease: 'Back.easeOut' });
      }
      v.sprite.setVisible(false);
      // Petit tremblement de biscuit, en temps de combat (même vidéo à chaque lecture).
      const wobble = Math.sin(s.battle.time * 18 + u.index) * 8;
      v.skin.setPosition(v.sprite.x, v.sprite.y).setDepth(v.sprite.depth).setAngle(wobble);
      v.skinRim?.setPosition(v.sprite.x, v.sprite.y).setDepth(v.sprite.depth - 0.001).setAngle(wobble);
      return;
    }
    v.skinRim?.destroy();
    v.skinRim = undefined;
    if (!v.skin) return;
    // Petit nuage au retour à la normale (flux tiré de l'unité et de l'instant : même vidéo à chaque lecture).
    const rnd = streamFrom(randAt(u.index, Math.round(u.transformUntil * 30)));
    for (let k = 0; k < 6; k++) s.particles.push({ x: v.sprite.x / SCALE, y: v.sprite.y / SCALE - 3, vx: (rnd() - 0.5) * 40, vy: (rnd() - 0.5) * 40 - 10, life: 0.5, maxLife: 0.5, color: 0xffffff, size: 2 });
    v.skin.destroy();
    v.skin = undefined;
    v.sprite.setVisible(true);
  }
}
