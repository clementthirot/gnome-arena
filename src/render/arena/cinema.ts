// Effets de caméra « cinéma » de l'arène : bandes noires, ralenti (bullet time), arrêt sur image.
// Le cadrage lui-même (qui suivre, combien de temps) est dans director.ts.
import type Phaser from 'phaser';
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
  private bars: Phaser.GameObjects.Rectangle[] = [];
  /** Jeton du ralenti en cours : un ralenti plus récent annule la fin du précédent. */
  private token = 0;

  constructor(private readonly s: ArenaScene) {}

  /** Bandes noires de cinéma : elles tombent dans les zones d'overlay (haut, légende), rien d'utile n'est masqué. */
  createLetterbox(): void {
    const { width: w, height: h } = this.s.scale;
    const top = manifest.staging.cinema.letterboxTop;
    const bottomH = h - SAFE.action.bottom;
    this.bars = [
      this.s.add.rectangle(0, -top, w, top, 0x000000, 1).setOrigin(0).setDepth(9945),
      this.s.add.rectangle(0, h, w, bottomH, 0x000000, 1).setOrigin(0).setDepth(9945),
    ];
  }

  letterbox(on: boolean): void {
    const { height: h } = this.s.scale;
    const [top, bottom] = this.bars;
    if (!top) return;
    this.s.tweens.killTweensOf(this.bars);
    this.s.tweens.add({ targets: top, y: on ? 0 : -top.height, duration: on ? 180 : 260, ease: 'Quad.easeOut' });
    this.s.tweens.add({ targets: bottom, y: on ? h - bottom.height : h, duration: on ? 180 : 260, ease: 'Quad.easeOut' });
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
  hitStop(): void {
    this.hitStopUntil = Math.max(this.hitStopUntil, this.s.time.now + manifest.staging.juice.hitStopMs);
  }
}
