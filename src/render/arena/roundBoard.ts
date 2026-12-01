// Panneau de score de la série (brief « Journée en 5 manches », retouché le 01/12/2026) : une petite plaque de bois
// clouée sous la loge de l'empereur, tout en haut de la zone sûre, visible dès la première image de chaque vidéo. Elle
// ne montre que les deux chiffres, chacun dans la couleur de son camp, vilains à gauche comme la jauge : « 0 – 2 ».
// « MANCHE 3 » passe dans le bandeau au coup d'envoi. À la fin de la manche, le chiffre du vainqueur saute (bruitage).
// À 2–2 avant la cinquième manche, le liseré passe au rouge et pulse (match décisif).
import Phaser from 'phaser';
import type { Score } from '../../data/arc';
import type { TeamId } from '../../data/schema';
import { sound } from '../audio';
import { CHARTE } from '../charte';
import { manifest } from '../manifest';
import { fill } from '../reveal';
import { TEAM_COLORS, textStyle } from '../text';
import { hex } from './constants';

export interface RoundInfo {
  day: number;
  round: number;
  /** Score de la série avant cette manche. */
  score: Score;
  /** Cinquième manche à 2–2. */
  decisive: boolean;
}

/** Annonce de la manche, au coup d'envoi (« MANCHE 3 », ou « MATCH DÉCISIF »). */
export function roundLabel(info: RoundInfo): string {
  const cfg = manifest.staging.series;
  return info.decisive ? cfg.decisive : fill(cfg.round, { n: info.round });
}

/** Ordre de lecture du panneau, comme la jauge : vilains à gauche, lutins à droite. */
export const BOARD_ORDER: readonly TeamId[] = ['goblins', 'gnomes'];

export class RoundBoard {
  private readonly digits: Record<TeamId, Phaser.GameObjects.Text>;
  private score: Score;
  /** Tous les objets du panneau (fondu d'apparition de l'écran de vote). */
  readonly parts: Phaser.GameObjects.GameObject[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    info: Pick<RoundInfo, 'score' | 'decisive'>,
    depth: number,
    /** Centre vertical (px écran) : en haut de la zone sûre par défaut ; l'écran de vote la pose sous son titre. */
    centerY = CHARTE.board.y + CHARTE.board.h / 2,
  ) {
    this.score = { ...info.score };
    const b = CHARTE.board;
    const cx = scene.scale.width / 2;
    const cy = centerY;
    const topY = cy - b.h / 2;
    const accent = info.decisive ? CHARTE.palette.bad : '#000000';
    const digit = (team: TeamId, x: number) => scene.add.text(x, cy + 2, String(info.score[team]), textStyle(b.size, TEAM_COLORS[team].main)).setOrigin(0.5);
    const off = b.w / 2 - 62;
    const [left, right] = BOARD_ORDER;
    this.digits = { [left]: digit(left, cx - off), [right]: digit(right, cx + off) } as Record<TeamId, Phaser.GameObjects.Text>;
    const dash = scene.add.text(cx, cy + 2, '–', textStyle(b.size - 12, CHARTE.palette.text)).setOrigin(0.5);
    // Plaque de bois clouée (deux clous dorés), contour noir de la charte.
    const plate = Number.parseInt((manifest.staging.reveal.textBacking ?? CHARTE.palette.panel).slice(1), 16);
    const back = scene.add.rectangle(cx, cy, b.w + 10, b.h + 10, 0x000000);
    const panel = scene.add.rectangle(cx, cy, b.w, b.h, plate).setStrokeStyle(4, hex(accent));
    const nails = scene.add.graphics();
    for (const dx of [-b.w / 2 + 16, b.w / 2 - 16]) {
      nails.fillStyle(0x000000, 1).fillRect(cx + dx - 6, topY + 8, 12, 12);
      nails.fillStyle(hex(CHARTE.palette.accent), 1).fillRect(cx + dx - 4, topY + 10, 8, 8);
    }
    [back, panel, nails].forEach((o) => o.setDepth(depth));
    [dash, ...Object.values(this.digits)].forEach((o) => o.setDepth(depth + 1));
    this.parts = [back, panel, nails, dash, ...Object.values(this.digits)];
    if (info.decisive) scene.tweens.add({ targets: panel, alpha: { from: 1, to: 0.75 }, duration: 520, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
  }

  /**
   * Panneau visible au tout début et à la fin seulement (Clément, 01/12/2026) : il s'efface au coup d'envoi et revient
   * pour le point de la manche.
   */
  setShown(shown: boolean, ms = 250): void {
    const items = this.parts as unknown as (Phaser.GameObjects.Components.Alpha & Phaser.GameObjects.Components.Visible)[];
    if (shown) {
      items.forEach((o) => o.setVisible(true).setAlpha(0));
      this.scene.tweens.add({ targets: items, alpha: 1, duration: ms });
    } else this.scene.tweens.add({ targets: items, alpha: 0, duration: ms, onComplete: () => items.forEach((o) => o.setVisible(false)) });
  }

  /** Fin de manche : le point s'ajoute au vainqueur, son chiffre saute et brille. */
  addPoint(team: TeamId): void {
    this.score[team]++;
    const t = this.digits[team];
    const base = t.scale;
    t.setText(String(this.score[team]));
    sound.play('ding');
    this.scene.tweens.add({ targets: t, scale: { from: base * 2.2, to: base }, duration: 520, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: t, y: { from: t.y - 18, to: t.y }, duration: 520, ease: 'Bounce.easeOut' });
  }

  get current(): Score {
    return { ...this.score };
  }
}
