// Événement final à l'image : limite de zone (voile et pointillés), blizzard (tout ce qui est dans la tempête
// s'estompe, les morts y gèlent), invasion du public (supporters furieux). Rendu seulement : la simulation décide.
import Phaser from 'phaser';
import type { Unit } from '../../sim/types';
import type { UnitView } from '../animations';
import { sound } from '../audio';
import { CHARTE } from '../charte';
import { manifest } from '../manifest';
import { rand, randAt, streamFrom } from '../random';
import { BlizzardLayer } from '../storm';
import type { ArenaScene } from '../scenes/ArenaScene';
import { hex, SCALE } from './constants';

export class FinaleFx {
  /** Le blizzard (ou le gaz du thème de base) est l'événement final de ce combat. */
  readonly stormy: boolean;
  /** Couleurs de la limite de zone et opacité du voile extérieur, selon l'événement final. */
  private readonly look: { color: number; accent: number; veil: number };
  /** Instant de la victoire (ms, horloge de la scène) : la limite de zone s'efface. */
  private zoneFadeAt?: number;
  /** Blizzard : secondes passées par chaque mort dans la tempête, puis son bloc de glace (null sans image). */
  private readonly frostTime = new Map<number, number>();
  private readonly iceBlocks = new Map<number, Phaser.GameObjects.Image | null>();
  /** Blizzard : unités tombées dans la tempête (seules elles peuvent geler ; un corps rattrapé par la zone, non). */
  private readonly diedInStorm = new Set<number>();
  /** Supporters descendus des gradins pendant l'invasion : furieux jusqu'au bout. */
  private readonly angry = new Set<number>();

  constructor(
    private readonly s: ArenaScene,
    private readonly zoneGfx: Phaser.GameObjects.Graphics,
  ) {
    this.stormy = s.battle.finale.id === 'blizzard';
    const gas = manifest.staging.gas;
    if (this.stormy) this.look = { color: hex(gas.color), accent: hex(gas.accent), veil: gas.style === 'blizzard' ? 0.12 : 0.2 };
    else {
      const fin = s.battle.finale.id === 'gifts' ? manifest.staging.finale.gifts : manifest.staging.finale.invasion;
      this.look = { color: hex(fin.color), accent: hex(fin.accent), veil: 0.1 };
    }
  }

  private get storm(): BlizzardLayer | undefined {
    return this.s.gas instanceof BlizzardLayer ? this.s.gas : undefined;
  }

  /** Victoire : la limite de zone s'efface. */
  fadeZone(): void {
    this.zoneFadeAt = this.s.time.now;
  }

  /** Un mort : dans la tempête, il pourra geler ; supporter furieux, il redevient un corps ordinaire. */
  onDeath(u: Unit, view: UnitView): void {
    const storm = this.storm;
    if (storm && storm.intensity >= 0.3 && this.stormFade(u.x, u.y) > 0) this.diedInStorm.add(u.index);
    // Supporter furieux tombé : plus de halo ni de teinte, le cadavre redevient une silhouette grise.
    if (this.angry.delete(u.index)) {
      view.sprite.preFX?.clear();
      view.sprite.clearTint();
    }
  }

  /** Limite de la zone : voile au-dehors et pointillés animés (à chaque image). */
  drawZone(): void {
    const s = this.s;
    const g = this.zoneGfx;
    g.clear();
    if (s.battle.zoneScale >= 1) return;
    // Victoire : la limite (pointillés et voile) s'efface en une demi-seconde.
    const fade = this.zoneFadeAt === undefined ? 1 : 1 - (s.time.now - this.zoneFadeAt) / 500;
    if (fade <= 0) return;
    g.setAlpha(fade);
    const f = s.battle.field;
    const z = s.battle.zone;
    // Hors zone : voile vert du gaz, sous les bouffées (le blizzard dessine son propre voile, par-dessus les unités).
    // Cadeaux et invasion : voile léger aux couleurs de l'événement, la limite reste lisible.
    const look = this.look;
    g.fillStyle(look.color, look.veil);
    g.fillRect(f.x * SCALE, f.y * SCALE, f.width * SCALE, (z.y - f.y) * SCALE);
    g.fillRect(f.x * SCALE, (z.y + z.height) * SCALE, f.width * SCALE, (f.y + f.height - z.y - z.height) * SCALE);
    g.fillRect(f.x * SCALE, z.y * SCALE, (z.x - f.x) * SCALE, z.height * SCALE);
    g.fillRect((z.x + z.width) * SCALE, z.y * SCALE, (f.x + f.width - z.x - z.width) * SCALE, z.height * SCALE);
    // Bordure en tirets animés.
    const offset = Math.floor(s.time.now / 80) % (DASH * 2);
    g.fillStyle(look.accent, 1);
    dashedEdge(g, offset, z.x, z.y, z.width, true);
    dashedEdge(g, offset, z.x, z.y + z.height, z.width, true);
    dashedEdge(g, offset, z.x, z.y, z.height, false);
    dashedEdge(g, offset, z.x + z.width, z.y, z.height, false);
  }

  /** Part de tempête au point (x, y) : 0 dans la zone, 1 à 6 px dehors, multipliée par la force du blizzard. */
  private stormFade(x: number, y: number): number {
    const storm = this.storm;
    if (!storm || !this.stormy || this.s.battle.zoneScale >= 1) return 0;
    const z = this.s.battle.zone;
    const d = Math.max(z.x - x, x - z.x - z.width, z.y - y, y - z.y - z.height);
    return Phaser.Math.Clamp(d / 6, 0, 1) * Math.min(1, storm.intensity * 1.5);
  }

  /**
   * Tout ce qui est dans le blizzard s'estompe (unités, corps, accessoires, couronnes, HUD des héros) :
   * l'œil reste dans la zone. Le sol, les flaques et le public le sont déjà par le ciel bouché.
   */
  dimStorm(): void {
    if (!this.storm) return;
    const units = this.s.battle.units;
    for (let i = 0; i < units.length; i++) {
      const v = this.s.views[i];
      // Corps déjà fondu dans la neige : la tempête ne le fait pas réapparaître.
      if (v.sprite.getData('melt')) continue;
      const fade = 1 - 0.55 * this.stormFade(units[i].x, units[i].y);
      // Corps : déjà plus transparent (charte), la tempête l'estompe encore.
      const a = units[i].state === 'dead' && v.sprite.texture.key.endsWith('__grey') ? CHARTE.corpse.alpha * fade : fade;
      if (v.sprite.alpha === a) continue;
      v.sprite.setAlpha(a);
      v.skin?.setAlpha(a);
      this.s.overlays.setAlpha(i, a, units[i].state !== 'dead');
    }
  }

  /**
   * Blizzard : une unité tombée dans la tempête, si son corps y reste, bleuit peu à peu, puis gèle dans un bloc de glace.
   * Compté en temps de combat, dans le tick : le moment du gel ne dépend ni du framerate ni de ?speed.
   */
  freezeCorpses(dt: number): void {
    const storm = this.storm;
    const cfg = manifest.staging.gas.freeze;
    if (!storm || !cfg.enabled || this.s.battle.result || storm.intensity < 0.3) return;
    const z = this.s.battle.zone;
    for (const i of this.diedInStorm) {
      const u = this.s.battle.units[i];
      if (u.state !== 'dead' || u.z > 0 || this.iceBlocks.has(u.index)) continue;
      if (u.x > z.x && u.x < z.x + z.width && u.y > z.y && u.y < z.y + z.height) continue;
      const t = (this.frostTime.get(u.index) ?? 0) + dt;
      this.frostTime.set(u.index, t);
      const sprite = this.s.views[u.index].sprite;
      if (t < cfg.after) {
        // Le givre gagne : du blanc au bleu glacier.
        const k = Math.min(1, t / cfg.after);
        const ch = (from: number, to: number) => Math.round(from + (to - from) * k);
        sprite.setTint((ch(255, 0xb8) << 16) | (ch(255, 0xdc) << 8) | 255);
      } else this.freezeCorpse(u);
    }
  }

  private freezeCorpse(u: Unit): void {
    const s = this.s;
    const sprite = s.views[u.index].sprite;
    sprite.setTint(0xb8dcff);
    // Petit craquement de glace (discret : on est dans la tempête, l'action est dans la zone).
    for (let k = 0; k < (u.hero ? 5 : 2); k++) {
      const a = rand() * Math.PI * 2;
      const v = 20 + rand() * 30;
      s.particles.push({ x: u.x, y: u.y - 3, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - 25, life: 0.45, maxLife: 0.45, color: rand() < 0.5 ? 0xffffff : 0xa8dcff, size: rand() < 0.4 ? 2 : 1 });
    }
    if (u.hero) sound.play('hail');
    if (!s.textures.exists('ice_block')) {
      this.iceBlocks.set(u.index, null);
      return;
    }
    // Bloc à la taille du corps couché, discret comme un cadavre ; estompé avec lui par dimStorm.
    const size = Math.max(sprite.displayWidth * 0.3, u.radius * 2 * SCALE);
    const ice = s.add.image(sprite.x, sprite.y, 'ice_block').setOrigin(0.5, 0.8).setDepth(sprite.depth + 0.002);
    const scale = size / ice.width;
    ice.setScale(scale * 0.3, scale * 0.1);
    s.tweens.add({ targets: ice, scaleX: scale, scaleY: scale, duration: 280, ease: 'Back.easeOut' });
    this.iceBlocks.set(u.index, ice);
  }

  /** Les blocs de glace suivent leur corps (un mort peut encore être projeté) et fondent s'il se relève. */
  placeIce(): void {
    for (const [i, ice] of this.iceBlocks) {
      if (!ice) continue;
      const sprite = this.s.views[i].sprite;
      if (this.s.battle.units[i].state !== 'dead') {
        ice.destroy();
        sprite.clearTint();
        this.iceBlocks.delete(i);
        this.frostTime.delete(i);
        continue;
      }
      ice.setPosition(sprite.x, sprite.y).setDepth(sprite.depth + 0.002).setAlpha(0.6 * sprite.alpha);
    }
  }

  /**
   * Invasion du public : la foule se fâche (teinte rouge, fumée au-dessus des têtes), puis les vrais spectateurs
   * descendent un par un dans l'arène, à mesure que la simulation fait entrer les supporters (reinforce).
   */
  startInvasion(): void {
    if (this.s.crowd.invade()) this.s.routeCameras();
  }

  /** Un supporter entre dans l'arène ; pendant l'invasion, c'est ce spectateur-là qui saute, furieux, depuis sa place. */
  reinforce(u: Unit, seat: { sprite: Phaser.GameObjects.Image; baseY: number } | undefined): void {
    if (!seat || !this.s.crowd.invaded) return;
    const v = this.s.views[u.index];
    v.offX = seat.sprite.x / SCALE - u.x;
    v.offY = seat.baseY / SCALE - u.y;
    this.s.tweens.add({ targets: v, offX: 0, offY: 0, duration: 520, ease: 'Quad.easeOut' });
    this.angry.add(u.index);
    const fx = manifest.staging.finale.invasion;
    if (fx.glow) v.sprite.preFX?.addGlow(hex(fx.angerColor), 2, 0, false, 0.1, 3);
  }

  /**
   * Supporter furieux (invasion) : teinte rouge qui pulse et petites bouffées de fumée au-dessus de la tête.
   * Horloge et tirages du combat : même vidéo à chaque lecture.
   */
  angryLook(u: Unit, v: UnitView): void {
    if (!this.angry.has(u.index)) return;
    const s = this.s;
    const fx = manifest.staging.finale.invasion;
    const t = s.battle.time;
    const red = hex(fx.angerColor);
    // Teinte légère qui pulse : la colère se lit (halo, fumée) sans effacer la couleur du camp.
    const pulse = 0.12 + 0.3 * Math.abs(Math.sin(t * 6 + u.index));
    const mix = (c: number, k: number) => Math.round(255 - (255 - c) * k);
    const g = mix((red >> 8) & 0xff, pulse);
    const b = mix(red & 0xff, pulse);
    v.sprite.setTint((0xff << 16) | (g << 8) | b);
    if (s.battle.tick % fx.smokeEvery === u.index % fx.smokeEvery) {
      const rnd = streamFrom(randAt(u.index, s.battle.tick));
      s.particles.push({ x: u.x + (rnd() - 0.5) * 4, y: u.y - u.radius * 2.6, vx: (rnd() - 0.5) * 8, vy: -14 - rnd() * 10, life: 0.7, maxLife: 0.7, color: rnd() < 0.5 ? 0x4a4a52 : 0x7a7a84, size: 2 });
    }
  }
}

const DASH = 6;

/** Un côté de la limite de zone en tirets (coordonnées monde), décalés de `offset` pour défiler. */
function dashedEdge(g: Phaser.GameObjects.Graphics, offset: number, x0: number, y0: number, len: number, horizontal: boolean): void {
  for (let s = -offset; s < len; s += DASH * 2) {
    const a = Math.max(0, s);
    const b = Math.min(len, s + DASH);
    if (b <= a) continue;
    if (horizontal) g.fillRect((x0 + a) * SCALE, y0 * SCALE - 2, (b - a) * SCALE, 4);
    else g.fillRect(x0 * SCALE - 2, (y0 + a) * SCALE, 4, (b - a) * SCALE);
  }
}
