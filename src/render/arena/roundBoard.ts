// Compteur de la série (brief « Journée en 5 manches ») : un panneau suspendu sous la loge de l'empereur, tout en
// haut de la zone sûre, visible dès la première image de chaque vidéo : « MANCHE 3 · LUTINS 2 – VILAINS 0 ».
// Discret pendant le combat, il s'anime à la fin de la manche quand le point est ajouté (le chiffre saute, bruitage,
// le public réagit). À 2–2 avant la cinquième manche, il annonce le « MATCH DÉCISIF ».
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

/** Texte du compteur, morceau par morceau (pour colorer et animer chaque chiffre). */
export function boardParts(info: RoundInfo): { label: string; gnomes: string; goblins: string } {
  const cfg = manifest.staging.series;
  return {
    label: info.decisive ? cfg.decisive : fill(cfg.round, { n: info.round }),
    gnomes: TEAM_COLORS.gnomes.label,
    goblins: TEAM_COLORS.goblins.label,
  };
}

export class RoundBoard {
  private readonly digits: Record<TeamId, Phaser.GameObjects.Text>;
  private readonly items: Phaser.GameObjects.GameObject[] = [];
  private score: Score;

  constructor(
    private readonly scene: Phaser.Scene,
    info: RoundInfo,
    depth: number,
  ) {
    this.score = { ...info.score };
    const b = CHARTE.board;
    const cx = scene.scale.width / 2;
    const cy = b.y + b.h / 2;
    const parts = boardParts(info);
    const accent = info.decisive ? CHARTE.palette.bad : CHARTE.palette.accent;
    const style = (color: string) => textStyle(b.size, color);
    const label = scene.add.text(0, cy, parts.label, style(accent)).setOrigin(0, 0.5);
    const dot = scene.add.text(0, cy, '·', style(CHARTE.palette.text)).setOrigin(0, 0.5);
    const gName = scene.add.text(0, cy, parts.gnomes, style(TEAM_COLORS.gnomes.main)).setOrigin(0, 0.5);
    const gDigit = scene.add.text(0, cy, String(info.score.gnomes), style(CHARTE.palette.text)).setOrigin(0.5);
    const dash = scene.add.text(0, cy, '–', style(CHARTE.palette.text)).setOrigin(0, 0.5);
    const bDigit = scene.add.text(0, cy, String(info.score.goblins), style(CHARTE.palette.text)).setOrigin(0.5);
    const bName = scene.add.text(0, cy, parts.goblins, style(TEAM_COLORS.goblins.main)).setOrigin(0, 0.5);
    this.digits = { gnomes: gDigit, goblins: bDigit };
    // Mise en page : « MANCHE 3 · LUTINS 2 – 0 VILAINS », centrée, réduite si elle déborde du panneau.
    const gap = 14;
    const digitW = Math.max(gDigit.width, bDigit.width) + 8;
    const row: [Phaser.GameObjects.Text, number][] = [
      [label, label.width],
      [dot, dot.width],
      [gName, gName.width],
      [gDigit, digitW],
      [dash, dash.width],
      [bDigit, digitW],
      [bName, bName.width],
    ];
    const width = row.reduce((t, [, w]) => t + w, 0) + gap * (row.length - 1);
    const k = Math.min(1, (b.w - 60) / width);
    let x = cx - (width * k) / 2;
    for (const [t, w] of row) {
      t.setScale(k);
      t.setX(t.originX === 0.5 ? x + (w * k) / 2 : x);
      x += (w + gap) * k;
    }
    // Panneau de bois suspendu par deux cordes à la loge (décor : les cordes montent sous l'en-tête des réseaux).
    const plate = Number.parseInt((manifest.staging.reveal.textBacking ?? CHARTE.palette.panel).slice(1), 16);
    const ropes = scene.add.graphics();
    ropes.lineStyle(6, 0x000000, 1);
    for (const dx of [-b.w / 2 + 60, b.w / 2 - 60]) ropes.lineBetween(cx + dx, 0, cx + dx, b.y + 8);
    ropes.lineStyle(2, 0xc8a070, 1);
    for (const dx of [-b.w / 2 + 60, b.w / 2 - 60]) ropes.lineBetween(cx + dx, 0, cx + dx, b.y + 8);
    const back = scene.add.rectangle(cx, cy, b.w + 8, b.h + 8, 0x000000);
    const panel = scene.add.rectangle(cx, cy, b.w, b.h, plate).setStrokeStyle(4, hex(accent));
    this.items.push(ropes, back, panel, label, dot, gName, gDigit, dash, bDigit, bName);
    this.items.forEach((o, i) => (o as unknown as Phaser.GameObjects.Components.Depth).setDepth(depth + (i < 3 ? 0 : 1)));
  }

  /** Fin de manche : le point s'ajoute au vainqueur, son chiffre saute et brille. */
  addPoint(team: TeamId): void {
    this.score[team]++;
    const t = this.digits[team];
    const base = t.scale;
    t.setText(String(this.score[team]));
    t.setColor(TEAM_COLORS[team].main);
    sound.play('ding');
    this.scene.tweens.add({ targets: t, scale: { from: base * 2.2, to: base }, duration: 520, ease: 'Back.easeOut' });
    this.scene.tweens.add({ targets: t, y: { from: t.y - 18, to: t.y }, duration: 520, ease: 'Bounce.easeOut' });
  }

  get current(): Score {
    return { ...this.score };
  }
}
