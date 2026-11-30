// Public des gradins : placement des supporters, cris de joie, ola, spectateurs touchés ou éjectés, explosion du
// public (easter egg), spectateur récurrent (running gag), colère et fumée pendant l'invasion. Purement visuel.
import Phaser from 'phaser';
import type { TeamId } from '../../data/schema';
import type { Unit } from '../../sim/types';
import { standRowY } from '../arenaArt';
import { sound } from '../audio';
import { comicWord } from '../comic';
import { overlayColors, overlayTexture } from '../eggs';
import { DIRECTIONS, effectVisual, hasEffect, manifest } from '../manifest';
import { drawSpectator } from '../placeholders';
import { rand, randAt, streamFrom } from '../random';
import { runningGagCanvas, Show } from '../show';
import { TEAM_COLORS } from '../text';
import type { ArenaScene } from '../scenes/ArenaScene';
import { hex, SCALE } from './constants';

export interface Spectator {
  sprite: Phaser.GameObjects.Image;
  baseY: number;
  phase: number;
  side: TeamId;
  /** Animation jouée quand il exulte (coup de poing en l'air), si sa sheet en a une. */
  cheerAnim?: string;
  /** Décor des gradins (bonhomme en pain d'épices…) : il exulte mais ne descend jamais dans l'arène. */
  prop?: boolean;
  /** Image de repos à laquelle il revient après avoir exulté. */
  restFrame?: number;
  /** Teinte de base (variété de la foule), rétablie après un coup. */
  tint?: number;
}

export class Crowd {
  spectators: Spectator[] = [];
  /** Spectateur récurrent (running gag) et l'accessoire de l'épisode posé sur sa tête. */
  private gag?: Spectator;
  private gagHat?: { img: Phaser.GameObjects.Image; dy: number };
  /** Invasion du public (événement final) : les gradins se sont déjà fâchés. */
  invaded = false;

  /** gagSpot : position fixe (monde) du spectateur récurrent, dans la tribune de droite, hors des zones d'overlay. */
  constructor(
    private readonly s: ArenaScene,
    readonly gagSpot: { x: number; y: number },
  ) {}

  /** Décors des gradins, puis supporters (sprites du thème ou placeholders) : gobelins en haut, gnomes en bas. */
  create(): void {
    const s = this.s;
    const { width } = s.params.data.battle.arena;
    const field = s.battle.field;
    const palettes = {
      gnomes: { body: ['#4a6fb8', '#5b8def', '#3d5c9a'], hat: ['#d83b3b', '#e86a3a', '#b02a2a'] },
      goblins: { body: ['#5a9a2c', '#7cc243', '#4a7a26'], hat: ['#7a4a26', '#5a3010', '#9a6a36'] },
    };
    let k = 0;
    const cfg = manifest.staging.crowd;
    const failed = s.registry.get('fallbackVisuals') as Set<string> | undefined;
    const fanSheet = (side: TeamId) => {
      const key = side === 'gnomes' ? 'fan_gnome' : 'fan_goblin';
      const entry = manifest.assets[key];
      const texture = `unit_${key}`;
      if (!cfg.useSprites || entry?.type !== 'spritesheet' || failed?.has(key) || !s.textures.exists(texture)) return undefined;
      const columns = s.textures.get(texture).source[0].width / entry.frameWidth;
      return { entry, texture, columns };
    };
    const sheets = { gnomes: fanSheet('gnomes'), goblins: fanSheet('goblins') };
    // Décors des gradins (pain d'épice du thème Noël) : posés d'abord, les supporters qui seraient dessous sont retirés.
    const rowY = (stand: 'top' | 'bottom', row: number) => standRowY(field, stand, row);
    const props: { x: number; y: number; w: number; h: number }[] = [];
    for (const prop of cfg.props) {
      const key = `crowd_prop_${prop.url}`;
      if (!s.textures.exists(key) || failed?.has(key)) continue;
      const y = rowY(prop.stand, prop.row) + 2;
      const img = s.add.image(Math.round(prop.x) * SCALE, y * SCALE, key).setOrigin(0.5, 1).setFlipX(prop.flip);
      const k = prop.size / img.height;
      img.setScale(k * SCALE).setDepth(-900 + y);
      props.push({ x: prop.x, y, w: img.width * k, h: prop.size });
      if (prop.cheer) this.spectators.push({ sprite: img, baseY: y * SCALE, phase: rand() * Math.PI * 2, side: prop.stand === 'top' ? 'goblins' : 'gnomes', prop: true });
    }
    const underProp = (x: number, y: number) => props.some((p) => Math.abs(x - p.x) < p.w / 2 + 3 && y > p.y - p.h - 2 && y < p.y + 7);
    const place = (x: number, y: number, side: TeamId, facing: 'south' | 'north' | 'east' | 'west') => {
      if (Show.logeContains(field, x, y)) return;
      if (underProp(x, y)) return;
      if (manifest.staging.show.runningGag && Math.abs(x - this.gagSpot.x) < 4 && Math.abs(y - this.gagSpot.y) < 6) return;
      const sheet = sheets[side];
      if (sheet) {
        // Le supporter regarde l'arène ; sans 8 directions, première image retournée vers le centre.
        const row = sheet.entry.directions ? DIRECTIONS.indexOf(facing) : 0;
        const sprite = s.add.sprite(x * SCALE, y * SCALE, sheet.texture, row * sheet.columns);
        sprite.setScale(((sheet.entry.size * SCALE) / sheet.entry.frameHeight) * cfg.scale).setOrigin(0.5, 0.75).setDepth(-900 + y);
        if (!sheet.entry.directions) sprite.setFlipX(facing === 'west');
        // Un peu de variété dans la foule : teintes légèrement différentes.
        const shade = 0xff - Math.floor(rand() * 40);
        const tint = (shade << 16) | (shade << 8) | shade;
        sprite.setTint(tint);
        this.spectators.push({ sprite, baseY: y * SCALE, phase: rand() * Math.PI * 2, side, tint, restFrame: row * sheet.columns, cheerAnim: sheet.entry.animations.attack ? `${sheet.texture}_attack${sheet.entry.directions ? `_${row}` : ''}` : undefined });
        return;
      }
      const pal = palettes[side];
      const key = `spect_${side}_${k % 9}`;
      if (!s.textures.exists(key)) {
        s.textures.addCanvas(key, drawSpectator(pal.body[k % 3], pal.hat[Math.floor(k / 3) % 3]));
      }
      k++;
      const sprite = s.add.image(x * SCALE, y * SCALE, key).setScale(SCALE).setOrigin(0.5, 1).setDepth(-900 + y);
      this.spectators.push({ sprite, baseY: y * SCALE, phase: rand() * Math.PI * 2, side });
    };
    // Gobelins en haut (derrière leur armée), gnomes en bas, mélange sur les côtés.
    for (let row = 0; row < 3; row++) {
      for (let x = 8 + (row % 2) * 4; x < width - 4; x += 8 + Math.floor(rand() * 3)) {
        place(x, rowY('top', row), 'goblins', 'south');
        place(x, rowY('bottom', row), 'gnomes', 'north');
      }
    }
    for (let y = field.y + 8; y < field.y + field.height; y += 10) {
      const side = y < field.y + field.height / 2 ? 'goblins' : 'gnomes';
      place(7, y, side, 'east');
      place(width - 7, y, side, 'west');
    }
  }

  /** Spectateur récurrent : toujours au même endroit, épisode après épisode (tribune de droite, en haut, hors légende et hors rail). */
  createRunningGag(): void {
    const s = this.s;
    const hatKey = s.eggs.gagAccessory(s.params.episode?.number);
    const hat = hatKey ? overlayTexture(s, hatKey, SCALE) : undefined;
    const texture = hat ? 'running_gag_bare' : 'running_gag';
    if (!s.textures.exists(texture)) s.textures.addCanvas(texture, runningGagCanvas(!!hat));
    const { x: gx, y: gy } = this.gagSpot;
    const sprite = s.add.image(gx * SCALE, gy * SCALE, texture).setScale(SCALE).setOrigin(0.5, 1).setDepth(-900 + gy + 1);
    this.gag = { sprite, baseY: gy * SCALE, phase: 0, side: 'gnomes' };
    this.spectators.push(this.gag);
    if (hat) {
      // L'accessoire de l'épisode, posé sur sa tête (bas de l'accessoire au sommet du crâne).
      const img = s.add.image(sprite.x, sprite.y, hat.key).setScale(hat.scale).setOrigin(0.5, 1).setDepth(-900 + gy + 1.5);
      this.gagHat = { img, dy: 7 * SCALE };
    }
  }

  /** L'accessoire du spectateur récurrent suit sa tête. */
  drawGagHat(): void {
    const g = this.gag;
    if (g && this.gagHat) this.gagHat.img.setPosition(g.sprite.x, g.sprite.y - this.gagHat.dy).setAngle(g.sprite.angle).setVisible(g.sprite.visible);
  }

  /** Petit saut d'ambiance des spectateurs au repos (horloge de la scène, s). */
  animate(t: number): void {
    for (const s of this.spectators) {
      if (this.s.tweens.isTweening(s.sprite)) continue;
      s.sprite.y = s.baseY - Math.round(Math.max(0, Math.sin(t * 3 + s.phase)) * 1) * SCALE;
    }
  }

  /** Une part `share` des supporters d'un camp saute de joie (animation d'exultation si la sheet en a une). */
  cheer(side: TeamId, share: number): void {
    for (const s of this.spectators) {
      if (s.side !== side || rand() > share) continue;
      this.s.tweens.add({ targets: s.sprite, y: s.baseY - 3 * SCALE, duration: 120, yoyo: true, repeat: 1, delay: rand() * 200 });
      if (s.cheerAnim && s.sprite instanceof Phaser.GameObjects.Sprite && this.s.anims.exists(s.cheerAnim)) {
        const sprite = s.sprite;
        sprite.play(s.cheerAnim).once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => sprite.setFrame(s.restFrame ?? 0));
      }
    }
  }

  /** Ola des gradins (retournement) : la vague parcourt le public de gauche à droite. */
  wave(): void {
    if (!this.s.eggs.take('wave')) return;
    const w = this.s.scale.width;
    for (const s of this.spectators) {
      if (!s.sprite.visible) continue;
      this.s.tweens.killTweensOf(s.sprite);
      this.s.tweens.add({ targets: s.sprite, y: s.baseY - 6 * SCALE, duration: 160, yoyo: true, delay: (s.sprite.x / w) * 900, ease: 'Quad.easeOut' });
    }
    sound.play('cheer');
  }

  /** Une flèche ratée près du bord file dans les gradins : un spectateur la prend. Purement visuel. */
  strayShot(x: number, y: number, shooter: Unit | undefined): boolean {
    const scene = this.s;
    const cfg = manifest.staging.strayShots;
    const f = scene.battle.field;
    const edge = Math.min(x - f.x, f.x + f.width - x, y - f.y, f.y + f.height - y);
    if (!shooter || edge > cfg.edgeDistance || rand() > cfg.chance) return false;
    const dx = x - shooter.x;
    const dy = y - shooter.y;
    const l = Math.hypot(dx, dy) || 1;
    // Le spectateur le plus proche de la trajectoire prolongée.
    let best: Spectator | undefined;
    let bestScore = Infinity;
    for (const s of this.spectators) {
      const sx = s.sprite.x / SCALE - x;
      const sy = s.baseY / SCALE - 3 - y;
      const along = (sx * dx + sy * dy) / l;
      if (along <= 0 || along > 90) continue;
      const across = Math.abs(sx * dy - sy * dx) / l;
      const score = across * 3 + along * 0.2;
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    if (!best || bestScore > 40) return false;
    const target = best;
    // Le spectateur s'envole plus tard (fin du vol de la flèche) : ses tirages sont faits maintenant, dans le tick.
    const rnd = streamFrom(rand());
    // Objet lancé du thème (boule de Noël, charbon) s'il y en a un pour ce camp, sinon une flèche.
    const own = `arrow_${shooter.team}`;
    const img = hasEffect(own) ? effectVisual(own).sprite : undefined;
    const arrow =
      img?.anchor === 'fly' && scene.textures.exists(`fx_img_${own}`)
        ? scene.add.image(x * SCALE, y * SCALE, `fx_img_${own}`).setDepth(9000)
        : scene.add.rectangle(x * SCALE, y * SCALE, 5 * SCALE, SCALE, 0xf4f0e0).setRotation(Math.atan2(dy, dx)).setDepth(9000);
    if (img && arrow instanceof Phaser.GameObjects.Image) arrow.setScale((img.size * SCALE) / Math.max(arrow.width, arrow.height));
    scene.tweens.add({
      targets: arrow,
      x: target.sprite.x,
      y: target.baseY - 3 * SCALE,
      duration: 220,
      onComplete: () => {
        arrow.destroy();
        this.hurt(target, true, rnd);
      },
    });
    return true;
  }

  /** Un spectateur prend un coup : il est éjecté hors de l'écran, et les gradins se vident peu à peu. */
  private hurt(s: Spectator, shout: boolean, rnd: () => number = rand): void {
    if (!s.sprite.visible) return;
    if (s !== this.gag && manifest.staging.crowd.ejectOnHit) {
      this.eject(s, shout, rnd);
      return;
    }
    s.sprite.setTint(0xff6060);
    this.s.time.delayedCall(250, () => (s.tint === undefined ? s.sprite.clearTint() : s.sprite.setTint(s.tint)));
    this.s.tweens.add({ targets: s.sprite, y: s.baseY - 5 * SCALE, duration: 110, yoyo: true });
    if (!shout) return;
    comicWord(this.s, Math.min(s.sprite.x, 820), s.baseY - 12 * SCALE, 'AÏE !', '#ffffff', rand, 0);
  }

  private eject(s: Spectator, shout: boolean, rand: () => number): void {
    this.spectators = this.spectators.filter((o) => o !== s);
    const sprite = s.sprite;
    this.s.tweens.killTweensOf(sprite);
    if (sprite instanceof Phaser.GameObjects.Sprite) sprite.anims.stop();
    sprite.setTint(0xff6060).setDepth(9400);
    // Loin du centre de l'arène, vers le haut : il sort de l'écran par le bord le plus proche.
    const f = this.s.battle.field;
    const dx = sprite.x / SCALE - (f.x + f.width / 2);
    const dy = s.baseY / SCALE - (f.y + f.height / 2);
    const side = Math.abs(dx) / f.width > Math.abs(dy) / f.height;
    const vx = (side ? Math.sign(dx) * (420 + rand() * 260) : (rand() - 0.5) * 300) * SCALE / 4;
    const vy = (side ? -260 - rand() * 200 : dy < 0 ? -700 - rand() * 250 : -380 - rand() * 200) * SCALE / 4;
    const spin = (rand() < 0.5 ? -1 : 1) * (540 + rand() * 540);
    const x0 = sprite.x;
    const y0 = sprite.y;
    const gravity = 1400 * SCALE / 4;
    const scale = sprite.scaleX;
    const state = { t: 0 };
    this.s.tweens.add({
      targets: state,
      t: 1.4,
      duration: 1400,
      onUpdate: () => {
        sprite.setPosition(x0 + vx * state.t, y0 + vy * state.t + 0.5 * gravity * state.t * state.t);
        sprite.setAngle(spin * state.t).setScale(scale * (1 + state.t * 0.6));
      },
      onComplete: () => sprite.destroy(),
    });
    if (shout) {
      comicWord(this.s, Math.min(Math.max(x0, 100), 820), s.baseY - 12 * SCALE, 'AÏE !', '#ffffff', rand, 0);
    }
  }

  /** Explosions et rayons qui débordent sur les gradins : les spectateurs à portée trinquent. */
  hitStands(x: number, y: number, radius: number, explosive = false): void {
    const f = this.s.battle.field;
    const edge = Math.min(x - f.x, f.x + f.width - x, y - f.y, f.y + f.height - y);
    if (edge > radius) return;
    if (explosive && this.burst(x, y, radius)) return;
    let shouted = false;
    for (const s of this.spectators) {
      if (Math.hypot(s.sprite.x / SCALE - x, s.baseY / SCALE - 3 - y) > radius + 4) continue;
      this.hurt(s, !shouted);
      shouted = true;
    }
  }

  /** Easter egg « le public explose » : un bloc de spectateurs part en confettis, puis revient sonné. */
  burst(x: number, y: number, radius: number, forced = false): boolean {
    const scene = this.s;
    const cfg = manifest.staging.easterEggs.crowdBurst;
    const block = this.spectators.filter((s) => s !== this.gag && s.sprite.visible && Math.hypot(s.sprite.x / SCALE - x, s.baseY / SCALE - 3 - y) <= radius * 1.6 + 8);
    if (block.length < (forced ? 1 : 3) || !scene.eggs.take('crowdBurst')) return false;
    const [c1, c2] = overlayColors(cfg.visual);
    for (const s of block) {
      scene.tweens.killTweensOf(s.sprite);
      s.sprite.setVisible(false);
      const sx = s.sprite.x / SCALE;
      const sy = s.baseY / SCALE - 3;
      const own = s.tint ?? (s.side === 'gnomes' ? TEAM_COLORS.gnomes.bar : TEAM_COLORS.goblins.bar);
      for (let k = 0; k < 8; k++) {
        const life = 1.3 + rand() * 0.7;
        scene.particles.push({ x: sx, y: sy - rand() * 5, vx: (rand() - 0.5) * 140, vy: -90 - rand() * 130, life, maxLife: life, color: [c1, c2, own, 0xffffff][k % 4], size: rand() < 0.5 ? 2 : 1 });
      }
    }
    // Visuel remplaçable : une image dans le manifeste remplace le simple nuage de pixels.
    const art = manifest.overlays[cfg.visual]?.type === 'image' ? overlayTexture(scene, cfg.visual, SCALE) : undefined;
    if (art) {
      const img = scene.add.image(x * SCALE, y * SCALE, art.key).setScale(art.scale * 0.3).setDepth(9010);
      scene.tweens.add({ targets: img, scale: art.scale, alpha: 0, duration: 700, onComplete: () => img.destroy() });
    }
    scene.comic(x, y - 6, 'BOUM !', '#ffe14a');
    scene.cameras.main.shake(260, 0.012);
    sound.play('explosion');
    sound.play('cheer');
    // Plus de bulle du DJ pendant le combat (brief du 29/11) : l'explosion du public se suffit.
    scene.atSim(cfg.respawnMs / 1000, () => {
      for (const s of block) {
        // Il revient, sonné : gris, il titube.
        s.sprite.setVisible(true).setAlpha(0).setTint(0xb8b8c0);
        s.sprite.y = s.baseY + 4 * SCALE;
        scene.tweens.add({ targets: s.sprite, alpha: 1, y: s.baseY, duration: 260, ease: 'Back.easeOut' });
        scene.tweens.add({
          targets: s.sprite,
          angle: { from: -14, to: 14 },
          duration: 150,
          yoyo: true,
          repeat: 5,
          delay: 260,
          onComplete: () => {
            s.sprite.setAngle(0);
            if (s.tint === undefined) s.sprite.clearTint();
            else s.sprite.setTint(s.tint);
          },
        });
      }
      const head = block[Math.floor(block.length / 2)];
      scene.comic(head.sprite.x / SCALE, head.baseY / SCALE - 12, '@#!?', '#ffffff');
    });
    return true;
  }

  /** Un supporter saute dans l'arène : sa place la plus proche dans les gradins de son camp se vide. Rend ce spectateur. */
  vacateSeat(u: Unit): Spectator | undefined {
    let best: Spectator | undefined;
    let bestD = Infinity;
    for (const s of this.spectators) {
      if (!s.sprite.visible || s.side !== u.team || s.prop || s === this.gag) continue;
      const d = Math.abs(s.sprite.x / SCALE - u.x) + Math.abs(s.baseY / SCALE - u.y) * 0.5;
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    best?.sprite.setVisible(false);
    return best;
  }

  /** Invasion : les gradins se fâchent (moitié couleur d'origine, moitié rouge de colère). Faux si déjà fait. */
  invade(): boolean {
    if (this.invaded) return false;
    this.invaded = true;
    const red = hex(manifest.staging.finale.invasion.angerColor);
    for (const s of this.spectators) {
      if (!s.sprite.visible || s.prop || s === this.gag) continue;
      // Le camp reste reconnaissable dans les gradins.
      const from = s.tint ?? 0xffffff;
      const half = (shift: number) => Math.round((((from >> shift) & 0xff) + ((red >> shift) & 0xff)) / 2) << shift;
      s.tint = half(16) | half(8) | half(0);
      s.sprite.setTint(s.tint);
    }
    return true;
  }

  /** Gradins en colère pendant l'invasion : bouffées de fumée au-dessus de quelques spectateurs encore assis. */
  smoke(): void {
    const scene = this.s;
    if (!this.invaded || scene.ending) return;
    const fx = manifest.staging.finale.invasion;
    if (scene.battle.tick % fx.smokeEvery !== 0) return;
    const rnd = streamFrom(randAt(0x5307e, scene.battle.tick));
    const seated = this.spectators.filter((s) => s.sprite.visible && !s.prop);
    for (let k = 0; k < Math.min(3, seated.length); k++) {
      const s = seated[Math.floor(rnd() * seated.length)];
      scene.particles.push({ x: s.sprite.x / SCALE + (rnd() - 0.5) * 3, y: s.sprite.y / SCALE - 12, vx: (rnd() - 0.5) * 6, vy: -10 - rnd() * 8, life: 0.8, maxLife: 0.8, color: rnd() < 0.5 ? 0x4a4a52 : 0x7a7a84, size: 2 });
    }
  }

  /** Le spectateur récurrent finit toujours touché (tomate lancée du centre de l'arène, après le ralenti). */
  finalGag(): void {
    const s = this.gag;
    if (!s) return;
    const scene = this.s;
    scene.time.delayedCall(900, () => {
      const field = scene.battle.field;
      const from = { x: field.x + field.width / 2, y: field.y + field.height * 0.6 };
      const tomato = scene.add.circle(from.x * SCALE, from.y * SCALE, 2 * SCALE, 0xe83a2a).setDepth(9000);
      scene.tweens.add({
        targets: tomato,
        x: s.sprite.x,
        y: s.baseY - 9 * SCALE,
        duration: 420,
        ease: 'Quad.easeIn',
        onComplete: () => {
          tomato.destroy();
          // Joué en temps réel (après le ralenti) : tirages pris d'un flux propre à la seed.
          const rnd = streamFrom(randAt(1, 99));
          this.hurt(s, true, rnd);
          scene.comic(s.sprite.x / SCALE, s.baseY / SCALE - 14, 'SPLOTCH !', '#e83a2a', rnd);
        },
      });
    });
  }
}
