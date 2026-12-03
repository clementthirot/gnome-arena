// Effets de caméra « cinéma » de l'arène : bandes noires, ralenti (bullet time), arrêt sur image.
// Le cadrage lui-même (qui suivre, combien de temps) est dans director.ts.
import Phaser from 'phaser';
import { CHARTE } from '../charte';
import { sound } from '../audio';
import { manifest } from '../manifest';
import { SAFE } from '../safeZone';
import type { ArenaScene } from '../scenes/ArenaScene';

export interface CinemaMoment {
  enabled: boolean;
  slowmo: number;
  ms: number;
  zoom: number;
  letterbox: boolean;
}

export class Cinema {
  /** Ralenti en cours (facteur appliqué au temps du combat). */
  slowmo = 1;
  /** Arrêt sur image en cours (horloge de la scène, ms). */
  hitStopUntil = 0;
  /** Bandes cinéma (haut, bas). */
  private bars: Phaser.GameObjects.Container[] = [];
  /** Jeton du ralenti en cours : un ralenti plus récent annule la fin du précédent. */
  private token = 0;

  constructor(private readonly s: ArenaScene) {}

  /**
   * Vraies bandes de cinéma (audit : plus de bords noirs bruts) : encre de la charte, liseré doré côté image, elles
   * glissent avec un léger rebond. Elles tombent dans les zones d'overlay (haut, légende), rien d'utile n'est masqué.
   */
  createLetterbox(): void {
    const { width: w, height: h } = this.s.scale;
    const top = manifest.staging.cinema.letterboxTop;
    const bottomH = h - SAFE.action.bottom;
    const ink = Phaser.Display.Color.HexStringToColor(CHARTE.palette.ink).color;
    const gold = Phaser.Display.Color.HexStringToColor(CHARTE.palette.accent).color;
    const bar = (y: number, hh: number, edge: number) => {
      const c = this.s.add.container(0, y).setDepth(9945);
      c.add([this.s.add.rectangle(0, 0, w, hh, ink, 1).setOrigin(0), this.s.add.rectangle(0, edge, w, 4, gold, 1).setOrigin(0, 0.5)]);
      c.setSize(w, hh);
      return c;
    };
    this.bars = [bar(-top, top, top - 2), bar(h, bottomH, 2)];
  }

  letterbox(on: boolean): void {
    const { height: h } = this.s.scale;
    const [top, bottom] = this.bars;
    if (!top) return;
    this.s.tweens.killTweensOf(this.bars);
    const ease = on ? 'Back.easeOut' : 'Quad.easeIn';
    this.s.tweens.add({ targets: top, y: on ? 0 : -top.height, duration: on ? 320 : 260, ease });
    this.s.tweens.add({ targets: bottom, y: on ? h - bottom.height : h, duration: on ? 320 : 260, ease });
  }

  /**
   * Ralenti « bullet time » : temps du combat ralenti, zoom sur la cible, bandes cinéma.
   * La fin est en temps réel (la simulation, elle, ne dépend pas du moment où le ralenti s'arrête).
   */
  bulletTime(target: () => { x: number; y: number }, moment: CinemaMoment, force = false): void {
    if (!moment.enabled || (!force && this.slowmo < 1)) return;
    const token = ++this.token;
    this.slowmo = moment.slowmo;
    this.s.director.cinema(target, this.s.battle.time, (moment.slowmo * moment.ms) / 1000 + 0.45, moment.zoom);
    if (moment.letterbox) this.letterbox(true);
    sound.play('whoosh');
    this.s.time.delayedCall(moment.ms, () => {
      if (token !== this.token) return;
      this.slowmo = 1;
      this.letterbox(false);
    });
  }

  /** Arrêt sur image bref : la simulation marque une pause, l'image continue de vibrer. */
  hitStop(ms = manifest.staging.juice.hitStopMs): void {
    this.hitStopUntil = Math.max(this.hitStopUntil, this.s.time.now + ms);
  }

  /** Dernier gros coup ressenti (ms, horloge de la scène) : micro arrêt et secousse espacés. */
  private heavyAt = -Infinity;

  /** Gros coup : micro arrêt sur image et secousse légère, au plus un tous les heavyGapMs. Jamais pendant un ralenti. */
  heavyHit(): void {
    const cfg = manifest.staging.juice.impact;
    const now = this.s.time.now;
    if (now - this.heavyAt < cfg.heavyGapMs || this.slowmo < 1) return;
    this.heavyAt = now;
    if (cfg.heavyStopMs > 0) this.hitStop(cfg.heavyStopMs);
    if (cfg.heavyShakeMs > 0 && cfg.heavyShake > 0) this.s.cameras.main.shake(cfg.heavyShakeMs, cfg.heavyShake);
  }
}
