// Badge du type de vidéo (brief du 30/11/2026), visible dès la première seconde, en haut de la zone sûre :
// doré pour l'épisode officiel (« ÉPISODE OFFICIEL — JOUR 7 — VOTE »), discret pour les satellites.
import type Phaser from 'phaser';
import type { VideoKind } from './scenes/ArenaScene';
import { manifest } from './manifest';
import { SAFE } from './safeZone';
import { textStyle } from './text';

/** Texte du badge (manifeste staging.reveal.badges). */
export function badgeText(kind: VideoKind, day?: number): string {
  const text = manifest.staging.reveal.badges[kind];
  // Sans jour connu (aperçu), la mention du jour disparaît.
  return day ? text.replace(/\{n\}/g, String(day)) : text.replace(/\s*—\s*[^—]*\{n\}[^—\s]*/, '');
}

/** Hauteur du badge (px écran) ; il se pose juste sous la limite haute de la zone sûre. */
export const BADGE_H = 46;
export const BADGE_Y = SAFE.top + 6 + BADGE_H / 2;

/** Dessine le badge au centre de la bande sûre ; rend ses objets (pour l'effacer plus tard). */
export function drawBadge(scene: Phaser.Scene, kind: VideoKind, day: number | undefined, depth: number): Phaser.GameObjects.GameObject[] {
  const official = kind === 'official';
  const text = scene.add.text(SAFE.centered.x + SAFE.centered.w / 2, BADGE_Y, badgeText(kind, day), textStyle(official ? 22 : 22, official ? '#ffe14a' : '#d8d0e8')).setOrigin(0.5).setDepth(depth + 1);
  if (text.width > SAFE.centered.w - 40) text.setScale((SAFE.centered.w - 40) / text.width);
  const w = text.displayWidth + 40;
  const fillColor = Number.parseInt((manifest.staging.reveal.textBacking ?? '#2a1a10').slice(1), 16);
  const plate = scene.add.rectangle(text.x, BADGE_Y, w, BADGE_H, fillColor, official ? 1 : 0.8).setDepth(depth);
  // Officiel : liseré doré dans le contour noir ; satellites : contour noir seul.
  plate.setStrokeStyle(official ? 4 : 3, official ? 0xffe14a : 0x000000);
  const items: Phaser.GameObjects.GameObject[] = [plate, text];
  if (official) items.unshift(scene.add.rectangle(text.x, BADGE_Y, w + 8, BADGE_H + 8, 0x000000).setDepth(depth));
  return items;
}
