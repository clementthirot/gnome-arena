// Face-à-face d'avant-combat (demande de Clément, 29/11/2026) : la vidéo s'ouvre zoomée sur les héros des deux
// camps alignés au centre de l'arène ; ils se lancent deux ou trois répliques en bulles, puis la caméra dézoome,
// ils bondissent à leur poste, la musique part et le combat commence.
// Uniquement visuel : les héros sont déplacés par leurs décalages d'affichage, la simulation ne bouge pas.
import type Phaser from 'phaser';
import type { FieldRect, Unit } from '../sim/types';
import type { Staging } from './manifest';
import { randAt } from './random';
import { SAFE } from './safeZone';
import { textStyle, TEXT } from './text';

type Cfg = Staging['faceoff'];

export interface FaceoffLine {
  unit: Unit;
  text: string;
  /** Début, depuis la première réplique (ms). */
  at: number;
  /** Durée d'affichage (ms). */
  ms: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Sel des tirages du face-à-face (randAt) : indépendant du flux rand() des ticks. */
const SALT = 0xface;

/** Le héros nommé par une réplique (id ou nom affiché, le thème renomme les héros de base). */
function matches(u: Unit, hero: string): boolean {
  const h = hero.toLowerCase();
  return u.hero?.id === h || u.hero?.name.toLowerCase() === h;
}

/**
 * Tire l'échange (seed) et ses orateurs. Une réplique sans héros nommé est confiée à un héros de son camp,
 * à tour de rôle à partir d'un héros tiré au sort. Liste vide : pas d'échange jouable.
 */
export function planFaceoff(heroes: readonly Unit[], cfg: Cfg, maxLines: number): FaceoffLine[] {
  if (maxLines <= 0) return [];
  const byTeam = (team: string) => heroes.filter((u) => u.team === team);
  const usable = cfg.exchanges.filter((ex) => ex.every((l) => byTeam(l.team).some((u) => !l.hero || matches(u, l.hero))));
  if (!usable.length) return [];
  const exchange = usable[Math.floor(randAt(1, SALT) * usable.length)].slice(0, maxLines);
  const turn: Record<string, number> = {
    gnomes: Math.floor(randAt(2, SALT) * 16),
    goblins: Math.floor(randAt(3, SALT) * 16),
  };
  const lines: FaceoffLine[] = [];
  let at = 0;
  for (const l of exchange) {
    const team = byTeam(l.team);
    const unit = (l.hero && team.find((u) => matches(u, l.hero!))) || team[turn[l.team]++ % team.length];
    // {foe} : le dernier adversaire qui a parlé, sinon un héros d'en face.
    const prev = [...lines].reverse().find((p) => p.unit.team !== unit.team)?.unit;
    const foes = heroes.filter((u) => u.team !== unit.team);
    const foe = prev ?? foes[Math.floor(randAt(4, SALT) * foes.length)];
    // Espace insécable devant ! ? : ; (sinon le retour à la ligne peut laisser un « ! » seul).
    const text = l.text.replace(/\{foe\}/g, (foe?.hero?.name ?? '').toUpperCase()).replace(/ ([!?:;])/g, '\u00a0$1');
    const ms = Math.round(cfg.lineMs + cfg.perCharMs * text.length);
    lines.push({ unit, text, at, ms });
    at += ms + cfg.gapMs;
  }
  return lines;
}

/** Durée totale des répliques (ms), blancs compris. */
export function faceoffSpan(lines: readonly FaceoffLine[]): number {
  const last = lines[lines.length - 1];
  return last ? last.at + last.ms : 0;
}

/**
 * Places des héros pendant le face-à-face (px monde de la simulation) : vilains en haut, lutins en bas,
 * face à face au centre du terrain. Chaque rang garde l'ordre gauche-droite des héros (sauf le nom le plus long,
 * placé au milieu), pour qu'ils se croisent peu en regagnant leur poste.
 */
export function lineup(heroes: readonly Unit[], field: FieldRect, cfg: Cfg): Map<number, { x: number; y: number }> {
  const cx = field.x + field.width / 2;
  const cy = field.y + field.height / 2;
  const spots = new Map<number, { x: number; y: number }>();
  for (const team of ['goblins', 'gnomes'] as const) {
    const row = heroes.filter((u) => u.team === team).sort((a, b) => a.x - b.x);
    // Le nom le plus long au milieu : au bord, l'étiquette serait repoussée vers l'intérieur et mordrait sur sa voisine.
    if (row.length >= 3) {
      const long = row.reduce((m, u) => ((u.hero?.name.length ?? 0) > (m.hero?.name.length ?? 0) ? u : m));
      row.splice(row.indexOf(long), 1);
      row.splice(Math.floor(row.length / 2), 0, long);
    }
    const y = cy + ((team === 'goblins' ? -1 : 1) * cfg.rowGap) / 2;
    row.forEach((u, i) => spots.set(u.index, { x: cx + (i - (row.length - 1) / 2) * cfg.spacing, y }));
  }
  return spots;
}

/** Centre du face-à-face (px monde de la simulation). */
export function faceoffCenter(field: FieldRect): { x: number; y: number } {
  return { x: field.x + field.width / 2, y: field.y + field.height / 2 };
}

/**
 * Bulle d'une réplique, sur la caméra fixe de l'interface (taille constante malgré le zoom).
 * `anchor` donne, à chaque image, le point visé en px écran et le sens : au-dessus de la tête (vilains, en haut)
 * ou sous les pieds (lutins, en bas), pour ne jamais recouvrir le rang d'en face.
 */
export function speechBubble(
  scene: Phaser.Scene,
  text: string,
  anchor: () => { x: number; y: number; below: boolean },
  depth: number,
  holdMs: number,
  size: number = TEXT.S,
): void {
  const t = scene.add.text(0, 0, text, textStyle(size, '#141420', { strokeThickness: 0, wordWrap: { width: 640 }, lineSpacing: 8 })).setDepth(depth + 1);
  const box = scene.add.graphics().setDepth(depth);
  const draw = () => {
    if (!t.active) return;
    const a = anchor();
    const { width } = scene.scale;
    const w = t.width * t.scaleX + 32;
    const h = t.height * t.scaleY + 22;
    // Bornée à la largeur utile (rail des réseaux à droite).
    const cx = clamp(a.x, 50 + w / 2, Math.max(50 + w / 2, width - 150 - w / 2));
    const tail = clamp(a.x, cx - w / 2 + 22, cx + w / 2 - 22);
    // Jamais sous la barre du haut ni dans la légende des réseaux (quitte à mordre un peu sur le nom).
    const y0 = a.below ? Math.min(a.y + 22, SAFE.captionTop - 10 - h) : Math.max(a.y - 22 - h, SAFE.top + 10);
    t.setOrigin(0.5).setPosition(cx, y0 + h / 2);
    box.clear();
    box.fillStyle(0x000000, 1).fillRoundedRect(cx - w / 2 - 5, y0 - 5, w + 10, h + 10, 14);
    box.fillStyle(0xffffff, 1).fillRoundedRect(cx - w / 2, y0, w, h, 11);
    // Pointe vers l'orateur, avec son contour noir.
    const baseY = a.below ? y0 + 2 : y0 + h - 2;
    box.fillStyle(0x000000, 1).fillTriangle(tail - 16, baseY, tail + 16, baseY, tail, a.below ? a.y - 7 : a.y + 7);
    box.fillStyle(0xffffff, 1).fillTriangle(tail - 10, baseY, tail + 10, baseY, tail, a.y);
  };
  draw();
  scene.events.on('postupdate', draw);
  const done = () => {
    scene.events.off('postupdate', draw);
    t.destroy();
    box.destroy();
  };
  scene.events.once('shutdown', done);
  t.setScale(0.3);
  scene.tweens.add({ targets: t, scale: 1, duration: 170, ease: 'Back.easeOut' });
  scene.time.delayedCall(holdMs, () => {
    scene.events.off('shutdown', done);
    done();
  });
}
