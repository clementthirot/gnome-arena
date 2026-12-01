// Ouverture d'une manche : titre lisible dès la première image, puis, dans la première manche de la journée, la
// révélation du vote de la veille en une ou deux secondes, pendant le dézoom (« Hier, les vilains ont perdu 2–3.
// Vous avez choisi le Grunch ! »), et le héros choisi scintille dans l'arène.
// Avec le face-à-face (staging.faceoff), le titre se pose d'abord sur les héros alignés au centre, caméra zoomée,
// qui échangent leurs répliques ; le dézoom lance ensuite le combat (ou la révélation).
// La première image est aussi photographiée : l'écran de fin s'y refond pour boucler la vidéo.
import Phaser from 'phaser';
import type { GameData, TeamId } from '../data/schema';
import type { Unit } from '../sim/types';
import { sound } from './audio';
import { CHARTE } from './charte';
import { manifest } from './manifest';
import { SAFE } from './safeZone';
import { TEAM_COLORS, TEXT, textStyle } from './text';

export type { PreviousVote } from '../data/arc';
import type { PreviousVote } from '../data/arc';

export interface OpeningContext {
  scene: Phaser.Scene;
  data: GameData;
  units: readonly Unit[];
  episode?: { number: number; previousVote?: PreviousVote | null };
  /** Profondeur de l'interface (caméra fixe). */
  uiDepth: number;
  spriteOf(index: number): Phaser.GameObjects.Sprite | undefined;
  /** Image de l'accessoire `visual` porté par l'unité (cachée jusqu'à l'accrochage). */
  accessoryOf(index: number, visual: string): Phaser.GameObjects.Image | undefined;
  /** Plan rapproché sur une cible (s de combat). */
  focus(target: () => { x: number; y: number }, holdSeconds: number): void;
  /** Cadrage imposé pendant la révélation (null : retour au plan large). Sans lui, pas de recadrage. */
  frame?(target: (() => { x: number; y: number }) | null, zoom: number): void;
  emperorSays(text: string, holdMs: number): void;
  /**
   * Face-à-face d'avant-combat : pose les héros au centre, cadre la caméra dessus et planifie `maxLines` répliques
   * à partir de `delayMs`. Rend la durée des répliques (ms), 0 sans face-à-face (pas de héros, désactivé).
   */
  faceoff?(maxLines: number, delayMs: number): number;
  /** Fin du face-à-face : dézoom, les héros bondissent à leur poste. */
  faceoffEnd?(): void;
  /**
   * Scénette d'ouverture (src/render/hook.ts) : pose les deux personnages, cadre serré, planifie répliques, projectile,
   * silence et dézoom. Rend ses repères (ms depuis la première image), undefined sans scénette jouable.
   */
  hook?(): { impact: number; dezoom: number; brawl: number; fight: number; title: string; part: string; cry?: string } | undefined;
  /** Lance le combat. */
  go(): void;
}

/** Ce qu'affiche la première image ; l'écran de fin le redessine pour boucler. */
export interface OpeningTitle {
  episode?: string;
  hook?: string;
  /** Sans révélation : « 50 GNOMES » / « vs » / « 50 GOBELINS ». */
  stack?: [string, string, string];
  /**
   * Posé sur le face-à-face : voile léger, textes en haut (vilains, en haut de l'arène) et en bas (lutins),
   * pour laisser voir les héros alignés au centre dès la première image.
   */
  faceoff?: boolean;
  /** Scénette d'ouverture : « L'Arène de l'Avent » / « Partie N », en plaque en haut, sans voile (on voit la scène). */
  scenette?: { title: string; part: string };
}

/** Texture de la première image, photographiée au lancement (fondu de boucle de l'écran de fin). */
export const OPENING_FRAME = 'opening_frame';
const REGISTRY_TITLE = 'openingTitle';

/** Centre horizontal de la zone sûre du texte. */
const CX = SAFE.centered.x + SAFE.centered.w / 2;
/** Voile sur l'arène pendant le titre. */
const VEIL_ALPHA = 0.6;

/** Révélation du vote de la veille : durée de la plaque (ms), pendant le dézoom et le début du combat. */
const REVEAL_MS = 1900;
/** Ouverture courte, sans révélation (ms). */
const QUICK = { go: 800, start: 1250 } as const;

export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}

/** Voile, numéro d'épisode et accroche : identiques à la première et à la dernière image. */
export function drawOpeningTitle(scene: Phaser.Scene, title: OpeningTitle, depth: number): Phaser.GameObjects.GameObject[] {
  if (title.scenette) return drawHookTitle(scene, title.scenette, depth);
  if (title.faceoff) return drawFaceoffTitle(scene, title, depth);
  const { width: w, height: h } = scene.scale;
  const items: Phaser.GameObjects.GameObject[] = [scene.add.rectangle(0, 0, w, h, 0x000000, VEIL_ALPHA).setOrigin(0).setDepth(depth)];
  if (title.episode) items.push(scene.add.text(CX, 310, title.episode, textStyle(88, '#ffe14a')).setOrigin(0.5).setDepth(depth + 1));
  if (title.hook) {
    items.push(scene.add.text(CX, 450, title.hook, textStyle(40, '#ffffff', { wordWrap: { width: SAFE.centered.w - 40 }, lineSpacing: 14 })).setOrigin(0.5).setDepth(depth + 1));
  }
  if (title.stack) {
    const [a, vs, b] = title.stack;
    // Avec une phrase d'accroche au-dessus (thème), les effectifs descendent d'un cran.
    const dy = title.hook ? 140 : 0;
    // Logo PixelLab (manifeste art.title) à la place du texte, effectifs en dessous ; sinon repli texte.
    if (scene.textures.exists('art_title')) {
      const logo = scene.add.image(CX, 680, 'art_title').setDepth(depth + 1);
      logo.setScale(Math.floor((SAFE.centered.w * 0.9) / logo.width) || 1);
      const [na, nb] = [a, b].map((s) => /\d+/.exec(s)?.[0]);
      if (na && nb) items.push(scene.add.text(CX, 680 + logo.displayHeight / 2 + 50, `${na}  contre  ${nb}`, textStyle(44)).setOrigin(0.5).setDepth(depth + 1));
      items.push(logo);
      backTexts(scene, items, depth);
      return items;
    }
    items.push(
      scene.add.text(CX, 600 + dy, a, textStyle(76, TEAM_COLORS.gnomes.main)).setOrigin(0.5).setDepth(depth + 1),
      scene.add.text(CX, 705 + dy, vs, textStyle(44)).setOrigin(0.5).setDepth(depth + 1),
      scene.add.text(CX, 810 + dy, b, textStyle(76, TEAM_COLORS.goblins.main)).setOrigin(0.5).setDepth(depth + 1),
    );
  }
  backTexts(scene, items, depth);
  return items;
}

/** Titre de la scénette : une étiquette lisible sous la jauge (taille M, agrandie à la demande de Clément le 01/12/2026). */
function drawHookTitle(scene: Phaser.Scene, t: { title: string; part: string }, depth: number): Phaser.GameObjects.GameObject[] {
  const items: Phaser.GameObjects.GameObject[] = [];
  // Sous la jauge (le compteur et la jauge occupent le haut de la zone sûre).
  const y = CHARTE.gauge.y + CHARTE.gauge.h + 24;
  const a = scene.add.text(CX, y, `${t.title.toUpperCase()} · ${t.part.toUpperCase()}`, textStyle(TEXT.M, '#ffe14a')).setOrigin(0.5, 0).setDepth(depth + 1);
  // Tient dans la bande centrée de la zone sûre.
  const maxW = CHARTE.banner.w - 40;
  if (a.width > maxW) a.setScale(maxW / a.width);
  items.push(a);
  backTexts(scene, items, depth, undefined, 12);
  return items;
}

/**
 * Titre du face-à-face : en haut, l'épisode ou la phrase d'accroche puis l'effectif des vilains (leur camp est en haut) ;
 * en bas, l'effectif des lutins ; « vs » entre les deux rangs de héros. Chaque bloc a son propre aplat.
 */
function drawFaceoffTitle(scene: Phaser.Scene, title: OpeningTitle, depth: number): Phaser.GameObjects.GameObject[] {
  const { width: w, height: h } = scene.scale;
  const items: Phaser.GameObjects.GameObject[] = [scene.add.rectangle(0, 0, w, h, 0x000000, 0.25).setOrigin(0).setDepth(depth)];
  const top: Phaser.GameObjects.Text[] = [];
  let y = SAFE.top + 40;
  if (title.episode) {
    top.push(scene.add.text(CX, y, title.episode, textStyle(56, '#ffe14a')).setOrigin(0.5, 0).setDepth(depth + 1));
    y += 80;
  }
  if (title.hook) {
    const hook = scene.add.text(CX, y, title.hook, textStyle(title.stack ? 30 : 38, '#ffffff', { wordWrap: { width: SAFE.centered.w - 60 }, lineSpacing: 10 })).setOrigin(0.5, 0).setDepth(depth + 1);
    top.push(hook);
    y += hook.height + 24;
  }
  const groups: Phaser.GameObjects.Text[][] = [top];
  if (title.stack) {
    const [a, vs, b] = title.stack;
    top.push(scene.add.text(CX, y, b, textStyle(64, TEAM_COLORS.goblins.main)).setOrigin(0.5, 0).setDepth(depth + 1));
    // « vs » en bas, au-dessus de l'effectif des lutins : entre les deux rangs, il cacherait les visages.
    const bottom = scene.add.text(CX, SAFE.captionTop - 40, a, textStyle(64, TEAM_COLORS.gnomes.main)).setOrigin(0.5, 1).setDepth(depth + 1);
    const group = [bottom];
    if (vs) group.unshift(scene.add.text(CX, bottom.y - bottom.height - 4, vs, textStyle(36)).setOrigin(0.5, 1).setDepth(depth + 1));
    groups.push(group);
  }
  for (const g of groups) {
    items.push(...g);
    if (g.length) backTexts(scene, items, depth, g);
  }
  return items;
}

/** Thème avec textBacking : un aplat uni derrière tout le bloc de texte (règle « fond uni sous le texte »). */
function backTexts(scene: Phaser.Scene, items: Phaser.GameObjects.GameObject[], depth: number, only?: Phaser.GameObjects.Text[], pad = 24) {
  const color = manifest.staging.reveal.textBacking;
  const texts = only ?? items.filter((o): o is Phaser.GameObjects.Text => o instanceof Phaser.GameObjects.Text);
  if (!color || !texts.length) return;
  const b = texts.map((t) => t.getBounds()).reduce((acc, r) => Phaser.Geom.Rectangle.Union(acc, r));
  items.push(
    scene.add
      .rectangle(b.x - pad, b.y - pad, b.width + pad * 2, b.height + pad * 2, Phaser.Display.Color.HexStringToColor(color).color)
      .setOrigin(0)
      .setStrokeStyle(4, 0x000000)
      .setDepth(depth + 0.5),
  );
}

/** Titre de la dernière ouverture jouée (pour le fondu de boucle). */
export function lastOpeningTitle(scene: Phaser.Scene): OpeningTitle | undefined {
  return scene.registry.get(REGISTRY_TITLE) as OpeningTitle | undefined;
}

/** Le vote de la veille (talent débloqué), résolu en données d'affichage ; undefined s'il est inutilisable. */
function resolveVote(ctx: OpeningContext) {
  const pv = ctx.episode?.previousVote;
  if (!pv || !manifest.staging.series.revealVote) return undefined;
  const talent = ctx.data.equipment.find((e) => e.id === pv.talent);
  const id = pv.recipient.toLowerCase();
  const unit = ctx.units.find((u) => u.hero && (u.hero.id === id || u.hero.name.toLowerCase() === id));
  const def = ctx.data.heroes.find((h) => h.id === id || h.name.toLowerCase() === id);
  if (!talent) return undefined;
  return { pv, talent, unit, name: (unit?.hero?.name ?? def?.name ?? pv.recipient).toUpperCase() };
}

export function playOpening(ctx: OpeningContext): void {
  const { scene } = ctx;
  const cfg = manifest.staging.reveal;
  const vote = resolveVote(ctx);
  const count = (team: TeamId) => ctx.units.filter((u) => u.team === team).length;
  const title: OpeningTitle = { episode: ctx.episode ? fill(cfg.episode, { n: ctx.episode.number }) : undefined };
  if (vote) title.hook = fill(cfg.talentHook, { hero: vote.name, talent: vote.talent.label.toUpperCase() });
  else {
    const parts = fill(cfg.hookFirst, { gnomes: count('gnomes'), goblins: count('goblins') }).split(/ (vs|contre) /);
    title.stack = parts.length === 3 ? [parts[0], parts[1], parts[2]] : [parts.join(' '), '', ''];
    if (cfg.tagline) title.hook = fill(cfg.tagline, { n: ctx.episode?.number ?? 1 });
  }
  // Scénette d'ouverture (le hook) : elle remplace le face-à-face quand le thème l'active.
  const hook = manifest.staging.hook.enabled ? ctx.hook?.() : undefined;
  if (hook) {
    const hookTitle: OpeningTitle = { ...title, scenette: { title: hook.title, part: hook.part } };
    scene.registry.set(REGISTRY_TITLE, hookTitle);
    const items = drawOpeningTitle(scene, hookTitle, ctx.uiDepth + 50);
    photographFirstFrame(scene);
    // Le titre part à l'impact : place au silence.
    scene.time.delayedCall(hook.impact, () => scene.tweens.add({ targets: items, alpha: 0, duration: 160, onComplete: () => items.forEach((o) => o.destroy()) }));
    // « COMBAT ! » pendant le dézoom (le riff part avec lui), ou la révélation du vote de la veille à sa place ;
    // le combat quand chacun a regagné son poste.
    // Sans vote à révéler, titre de la scénette (« LE PÈRE NOËL A DISPARU ») puis « BAGARRE GÉNÉRALE ! ».
    scene.time.delayedCall(hook.dezoom, () => (vote ? revealVote(ctx, vote) : hook.cry ? cryCard(ctx, hook.cry, hook.brawl - hook.dezoom) : combat(ctx, [])));
    scene.time.delayedCall(hook.fight, () => ctx.go());
    return;
  }
  // Face-à-face des héros sous le titre (src/render/faceoff.ts), puis dézoom : le combat ou la révélation suit.
  const fo = manifest.staging.faceoff;
  const span = ctx.faceoff?.(vote ? fo.maxLinesWithVote : fo.maxLines, fo.titleMs) ?? 0;
  if (span > 0) title.faceoff = true;
  // La musique baisse pendant les répliques du face-à-face.
  if (span > 0) sound.duck(fo.titleMs + span);
  scene.registry.set(REGISTRY_TITLE, title);
  const titleItems = drawOpeningTitle(scene, title, ctx.uiDepth + 50);
  photographFirstFrame(scene);
  sound.fanfare();

  if (span > 0) {
    scene.tweens.add({ targets: titleItems, alpha: 0, delay: Math.max(0, fo.titleMs - 250), duration: 250, onComplete: () => titleItems.forEach((o) => o.destroy()) });
    const end = fo.titleMs + span;
    scene.time.delayedCall(end, () => ctx.faceoffEnd?.());
    // « COMBAT ! » et la musique pendant le dézoom (ou la révélation du vote de la veille) ; le combat part quand
    // les héros ont regagné leur poste.
    scene.time.delayedCall(end + Math.round(fo.returnMs * 0.5), () => (vote ? revealVote(ctx, vote) : combat(ctx, [])));
    scene.time.delayedCall(end + fo.returnMs, () => ctx.go());
    return;
  }

  scene.time.delayedCall(QUICK.go, () => (vote ? (titleItems.forEach((o) => o.destroy()), revealVote(ctx, vote)) : combat(ctx, titleItems)));
  scene.time.delayedCall(QUICK.start, () => ctx.go());
}

/**
 * Révélation du vote de la veille, en une ou deux secondes pendant le dézoom : « HIER, LES VILAINS ONT PERDU 2–3. »
 * puis « VOUS AVEZ CHOISI LE GRUNGE ! », sur une plaque ; le héros choisi scintille dans l'arène (confettis, NOUVEAU).
 * Son talent est actif dès cette manche.
 */
function revealVote(ctx: OpeningContext, vote: NonNullable<ReturnType<typeof resolveVote>>): void {
  const { scene } = ctx;
  const cfg = manifest.staging.series;
  const d = ctx.uiDepth + 60;
  sound.play('gong');
  sound.startMusic(manifest.staging.combatMusic);
  sound.duck(REVEAL_MS);
  const score = vote.pv.score;
  const loser = vote.pv.team;
  const winner = loser === 'gnomes' ? 'goblins' : 'gnomes';
  const lines: Phaser.GameObjects.Text[] = [];
  if (score) {
    const lost = fill(cfg.revealLost, { team: TEAM_COLORS[loser].label, lost: score[loser], won: score[winner] });
    lines.push(scene.add.text(CX, 640, lost, textStyle(40, '#ffffff', { wordWrap: { width: SAFE.centered.w - 60 }, align: 'center' })).setOrigin(0.5, 0).setDepth(d + 1));
  }
  const chose = fill(cfg.revealChose, { hero: vote.name });
  const y2 = lines.length ? lines[0].y + lines[0].height + 14 : 660;
  lines.push(scene.add.text(CX, y2, chose, textStyle(52, TEAM_COLORS[loser].main, { wordWrap: { width: SAFE.centered.w - 60 }, align: 'center', lineSpacing: 8 })).setOrigin(0.5, 0).setDepth(d + 1));
  const items: Phaser.GameObjects.GameObject[] = [...lines];
  backTexts(scene, items, d);
  items.forEach((o) => (o as unknown as Phaser.GameObjects.Components.Alpha).setAlpha(0));
  scene.tweens.add({ targets: items, alpha: 1, duration: 160 });
  lines.forEach((t, i) => {
    t.setScale(0.6);
    scene.tweens.add({ targets: t, scale: 1, duration: 220, delay: i * 260, ease: 'Back.easeOut' });
  });
  scene.tweens.add({ targets: items, alpha: 0, delay: REVEAL_MS - 250, duration: 250, onComplete: () => items.forEach((o) => o.destroy()) });
  // Le héros choisi scintille dans l'arène, une fois la caméra revenue au plan large.
  const unit = vote.unit;
  const sprite = unit ? ctx.spriteOf(unit.index) : undefined;
  if (!unit || !sprite) return;
  scene.time.delayedCall(450, () => {
    const cam = scene.cameras.main;
    const sx = (sprite.x - cam.worldView.x) * cam.zoom;
    const sy = (sprite.y - sprite.displayHeight * 0.5 - cam.worldView.y) * cam.zoom;
    sound.play('ding');
    confetti(scene, sx, sy, d + 3);
    scene.tweens.add({ targets: sprite, scaleY: { from: sprite.scaleY * 0.7, to: sprite.scaleY }, duration: 260, ease: 'Back.easeOut' });
    newTag(ctx, unit, sprite);
  });
}

/**
 * Fin de la scénette (Clément, 01/12/2026) : pendant le dézoom, le titre « LE PÈRE NOËL A DISPARU » sur un aplat,
 * puis `ms` plus tard « BAGARRE GÉNÉRALE ! » avec le gong, et le combat part.
 */
function cryCard(ctx: OpeningContext, cry: string, ms: number): void {
  const { scene } = ctx;
  // Panneaux peints en pain d'épice (thème Noël) : ils remplacent les étiquettes de texte, tour à tour.
  const cryKey = cry === manifest.staging.hook.cry && scene.textures.exists('ui_signCry') ? 'ui_signCry' : undefined;
  const brawlKey = scene.textures.exists('ui_signBrawl') ? 'ui_signBrawl' : undefined;
  if (cryKey || brawlKey) return signCards(ctx, cry, ms, cryKey, brawlKey);
  const t = labelCard(scene, cry, TEXT.L, '#ffe14a', 700, ctx.uiDepth + 70);
  const s0 = t.scale;
  sound.play('badge_in');
  t.setScale(s0 * 0.6);
  scene.tweens.add({ targets: t, scale: s0, alpha: 1, duration: 240, ease: 'Back.easeOut' });
  scene.time.delayedCall(ms, () => {
    scene.tweens.add({ targets: t, alpha: 0, duration: 160, onComplete: () => t.destroy() });
    sound.play('gong');
    scene.cameras.main.shake(160, 0.006);
    const go = labelCard(scene, manifest.staging.hook.brawl, TEXT.XL, '#ff8080', 760, ctx.uiDepth + 70).setAngle(-4);
    const fit = go.scale;
    go.setScale(fit * 1.6);
    scene.tweens.add({ targets: go, scale: fit, alpha: 1, duration: 220, ease: 'Quad.easeOut' });
    scene.tweens.add({ targets: go, alpha: 0, delay: 900, duration: 240, onComplete: () => go.destroy() });
  });
}

/**
 * Les deux panneaux d'affichage en pain d'épice (Clément, 01/12/2026) : le premier (« LE PÈRE NOËL A DISPARU ») tombe
 * du haut de l'écran et se balance sur ses piquets ; `ms` plus tard il est chassé vers le haut et le second
 * (« BAGARRE GÉNÉRALE ! », en étoile) éclate au centre avec le gong. Un panneau sans image retombe sur l'étiquette.
 * Échelle entière (1 pixel d'art = 4 px écran, réduite si le panneau dépasse SAFE.centered).
 */
function signCards(ctx: OpeningContext, cry: string, ms: number, cryKey: string | undefined, brawlKey: string | undefined): void {
  const { scene } = ctx;
  const depth = ctx.uiDepth + 70;
  const y = 720;
  const fit = (img: Phaser.GameObjects.Image) => img.setScale(Math.min(4, Math.floor(((SAFE.centered.w - 20) / img.width) * 2) / 2));
  let first: Phaser.GameObjects.GameObject;
  if (cryKey) {
    const sign = fit(scene.add.image(CX, -300, cryKey).setDepth(depth));
    sign.setAngle(-6);
    scene.tweens.add({ targets: sign, y, duration: 320, ease: 'Back.easeOut' });
    scene.tweens.add({ targets: sign, angle: { from: -6, to: 3 }, duration: 260, delay: 320, yoyo: true, ease: 'Sine.easeInOut', onComplete: () => sign.setAngle(0) });
    first = sign;
  } else {
    const t = labelCard(scene, cry, TEXT.L, '#ffe14a', 700, depth);
    scene.tweens.add({ targets: t, alpha: 1, duration: 200 });
    first = t;
  }
  sound.play('badge_in');
  scene.time.delayedCall(ms, () => {
    scene.tweens.add({ targets: first, y: -320, alpha: 0, duration: 220, ease: 'Quad.easeIn', onComplete: () => first.destroy() });
    sound.play('gong');
    scene.cameras.main.shake(160, 0.006);
    let go: Phaser.GameObjects.Image | Phaser.GameObjects.Container;
    if (brawlKey) go = fit(scene.add.image(CX, y + 20, brawlKey).setDepth(depth + 1).setAngle(-4).setAlpha(0));
    else go = labelCard(scene, manifest.staging.hook.brawl, TEXT.XL, '#ff8080', 760, depth + 1).setAngle(-4);
    const s = go.scale;
    go.setScale(s * 0.3);
    scene.tweens.add({ targets: go, scale: s, alpha: 1, duration: 260, ease: 'Back.easeOut' });
    scene.tweens.add({ targets: go, alpha: 0, scale: s * 1.15, delay: 1000, duration: 240, onComplete: () => go.destroy() });
  });
}

/** Étiquette de la charte : aplat du thème au contour noir sous le texte, réduite pour tenir dans SAFE.centered. Invisible au départ. */
function labelCard(scene: Phaser.Scene, text: string, size: number, color: string, y: number, depth: number): Phaser.GameObjects.Container {
  const t = scene.add.text(0, 0, text, textStyle(size, color, { align: 'center', wordWrap: { width: SAFE.centered.w - 100 } })).setOrigin(0.5);
  const backing = manifest.staging.reveal.textBacking ?? CHARTE.palette.panel;
  const w = t.width + 56;
  const h = t.height + 28;
  const back = scene.add.rectangle(0, 0, w, h, Number.parseInt(backing.slice(1), 16)).setStrokeStyle(6, 0x000000);
  const c = scene.add.container(CX, y, [back, t]).setDepth(depth).setAlpha(0);
  if (w > SAFE.centered.w - 20) c.setScale((SAFE.centered.w - 20) / w);
  return c;
}

/** « COMBAT ! » : gong, musique, et le titre s'efface. */
function combat(ctx: OpeningContext, fadeOut: Phaser.GameObjects.GameObject[]): void {
  const { scene } = ctx;
  scene.tweens.add({ targets: fadeOut, alpha: 0, duration: 200, onComplete: () => fadeOut.forEach((o) => o.destroy()) });
  sound.play('gong');
  sound.startMusic(manifest.staging.combatMusic);
  const go = scene.add.text(CX, 760, 'COMBAT !', textStyle(110, '#ffe14a')).setOrigin(0.5).setDepth(ctx.uiDepth + 70).setScale(2.4).setAlpha(0);
  scene.tweens.add({ targets: go, scale: 1, alpha: 1, duration: 220, ease: 'Quad.easeOut' });
  scene.tweens.add({ targets: go, alpha: 0, delay: 520, duration: 220, onComplete: () => go.destroy() });
}

/** Hachage entier → [0, 1) : confettis identiques d'une lecture à l'autre, sans toucher au flux rand(). */
function hash01(n: number): number {
  let t = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35) >>> 0;
  return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
}

function confetti(scene: Phaser.Scene, x: number, y: number, depth: number): void {
  const colors = manifest.staging.reveal.confetti.map((c) => Number.parseInt(c.slice(1), 16));
  for (let i = 0; i < 36; i++) {
    const a = hash01(i * 3 + 1) * Math.PI * 2;
    const v = 120 + hash01(i * 3 + 2) * 260;
    const size = 10 + Math.round(hash01(i * 3 + 3) * 8);
    const bit = scene.add.rectangle(x, y, size, size * 0.6, colors[i % colors.length]).setDepth(depth).setAngle(hash01(i + 99) * 180);
    scene.tweens.add({ targets: bit, x: x + Math.cos(a) * v, y: y + Math.sin(a) * v * 0.7 + 140, angle: bit.angle + 360, duration: 900, ease: 'Quad.easeOut' });
    scene.tweens.add({ targets: bit, alpha: 0, delay: 600, duration: 300, onComplete: () => bit.destroy() });
  }
}

/** Étiquette « NOUVEAU » au-dessus du héros, les premières secondes du combat. */
function newTag(ctx: OpeningContext, unit: Unit, sprite: Phaser.GameObjects.Sprite): void {
  const { scene } = ctx;
  const cfg = manifest.staging.reveal;
  if (!cfg.newTag || cfg.newTagSeconds <= 0) return;
  // Sous l'interface (caméra de jeu) : l'étiquette suit le héros quand la caméra zoome.
  const tag = scene.add.text(sprite.x, sprite.y, cfg.newTag, textStyle(28, '#ffe14a', { backgroundColor: '#d83b3b', padding: { x: 10, y: 6 } })).setOrigin(0.5, 1).setDepth(9805);
  scene.tweens.add({ targets: tag, scale: { from: 0.95, to: 1.12 }, duration: 260, yoyo: true, repeat: -1 });
  // Durée comptée avec le delta des minuteries (cohérente avec le reste de l'ouverture).
  let left = REVEAL_MS + cfg.newTagSeconds * 1000;
  const follow = (_time?: number, delta = 0) => {
    if (!tag.active) return;
    left -= delta;
    if (left <= 0 || unit.state === 'dead') {
      scene.events.off(Phaser.Scenes.Events.POST_UPDATE, follow);
      scene.tweens.add({ targets: tag, alpha: 0, duration: 250, onComplete: () => tag.destroy() });
      return;
    }
    // Au-dessus du nom et de la barre de vie du héros.
    // Bornée au cadre de la caméra : un héros collé au bord garde son étiquette entière à l'écran.
    const view = scene.cameras.main.worldView;
    const half = tag.displayWidth / 2 + 8;
    tag.setPosition(Phaser.Math.Clamp(sprite.x, view.x + half, view.right - half), sprite.y - sprite.displayHeight * 0.8 - 70);
  };
  follow();
  scene.events.on(Phaser.Scenes.Events.POST_UPDATE, follow);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => scene.events.off(Phaser.Scenes.Events.POST_UPDATE, follow));
}

/** Photographie la première image (titre compris) pour le fondu de boucle de l'écran de fin. */
function photographFirstFrame(scene: Phaser.Scene): void {
  scene.game.renderer.snapshot(
    (img) => {
      if (!(img instanceof HTMLImageElement)) return;
      if (scene.textures.exists(OPENING_FRAME)) scene.textures.remove(OPENING_FRAME);
      scene.textures.addImage(OPENING_FRAME, img);
    },
    'image/jpeg',
    0.85,
  );
}
