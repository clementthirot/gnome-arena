// Ouverture d'une manche : titre lisible dès la première image, puis, dans la première manche de la journée, la
// révélation du vote de la veille en une ou deux secondes, pendant le dézoom (« Hier, les vilains ont perdu 2–3.
// Vous avez choisi le Grunch ! »), et le héros choisi scintille dans l'arène.
// Avec le face-à-face (staging.faceoff), le titre se pose d'abord sur les héros alignés au centre, caméra zoomée,
// qui échangent leurs répliques ; le dézoom lance ensuite le combat (ou la révélation).
// La première image est aussi photographiée : l'écran de fin s'y refond pour boucler la vidéo.
import Phaser from 'phaser';
import { dayOf } from '../data/arc';
import type { GameData, TeamId } from '../data/schema';
import type { Unit } from '../sim/types';
import { sound, type SoundKind } from './audio';
import { CHARTE } from './charte';
import { manifest } from './manifest';
import { SAFE } from './safeZone';
import { TEAM_COLORS, TEXT, textStyle } from './text';
import { RoundBoard, roundLabel, type RoundInfo } from './arena/roundBoard';

export type { PreviousVote } from '../data/arc';
import type { PreviousVote } from '../data/arc';

export interface OpeningContext {
  scene: Phaser.Scene;
  data: GameData;
  units: readonly Unit[];
  /** power : pouvoir donné la veille par le public, valable dans les cinq manches de la journée (écran concept). */
  episode?: { number: number; previousVote?: PreviousVote | null; power?: PreviousVote | null; round?: RoundInfo };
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
  /**
   * Hook d'extrait (staging.concept.teaser) : l'écran concept se pose en voile (opacité `veil`, monté en `veilMs`)
   * sur l'extrait flouté, et à la fin il passe la main (`handoff`, avec l'étoile du pouvoir) au lieu d'ouvrir l'arène :
   * la scène repart du début du combat et openAfterConcept enchaîne.
   */
  teaser?: { veil: number; veilMs: number; handoff(star?: ConceptStar): void };
}

/** Étoile du pouvoir à la fin de l'écran concept : où elle est, pour la reprendre après le retour au début du combat. */
export interface ConceptStar {
  x: number;
  y: number;
  scale: number;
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

/** L'écran concept remplace-t-il l'ouverture de cet épisode ? */
export function conceptDay(episode: OpeningContext['episode']): boolean {
  const cc = manifest.staging.concept;
  return cc.enabled && !!episode && dayOf(episode.number) >= cc.fromDay;
}

export function playOpening(ctx: OpeningContext): void {
  const { scene } = ctx;
  // Écran concept (à partir de la journée staging.concept.fromDay) : il remplace la scénette et la révélation.
  if (conceptDay(ctx.episode)) {
    playConcept(ctx);
    return;
  }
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
 * Écran concept (Clément, 03/12/2026) : écran uni, les phrases du concept (« TOUS LES JOURS, » / « LA BAGARRE, » /
 * « JUSQU'À NOËL ! ») apparaissent d'un coup l'une sous l'autre, un son à chaque apparition. Puis, s'il y a un
 * pouvoir du jour, l'attribution : portrait du héros, « {HÉROS}, LE PUBLIC T'A DONNÉ UN POUVOIR : » et le nom du
 * pouvoir en grand. L'écran s'ouvre ensuite sur l'arène, « BAGARRE GÉNÉRALE ! » et le combat part.
 * Apparitions instantanées voulues (pas de fondu) : c'est le rythme de l'écran.
 */
function playConcept(ctx: OpeningContext): void {
  const { scene } = ctx;
  const cfg = manifest.staging.concept;
  // Au-dessus de toute l'interface du combat (panneau de score compris).
  const d = ctx.uiDepth + 100;
  const { width: W, height: H } = scene.scale;
  const hex = (c: string) => Number.parseInt(c.slice(1), 16);
  const screen = scene.add.rectangle(0, 0, W, H, hex(cfg.background ?? manifest.staging.reveal.textBacking ?? CHARTE.palette.panel)).setOrigin(0).setDepth(d);
  // Hook d'extrait : l'écran se pose en voile sur l'extrait flouté (pas de coupure nette entre les deux plans).
  if (ctx.teaser) {
    screen.setAlpha(0);
    scene.tweens.add({ targets: screen, alpha: ctx.teaser.veil, duration: ctx.teaser.veilMs, ease: 'Quad.easeOut' });
  }
  const step = 170;
  const top = SAFE.centerY - ((cfg.lines.length - 1) * step) / 2;
  const lines = cfg.lines.map((text, i) => {
    const t = scene.add.text(CX, top + i * step, text, textStyle(TEXT.XL, i === cfg.lines.length - 1 ? cfg.accentColor : cfg.textColor, { ...flat(cfg.background), align: 'center' })).setOrigin(0.5).setDepth(d + 1);
    if (t.width > SAFE.centered.w) t.setScale(SAFE.centered.w / t.width);
    t.setVisible(i === 0);
    return t;
  });
  // Dès la première image : la journée et la manche, puis le score de la série (même plaque que dans l'arène).
  const header: Phaser.GameObjects.GameObject[] = [];
  const round = ctx.episode?.round;
  if (round) {
    const b = CHARTE.board;
    const day = scene.add
      .text(CX, b.y + 8, fill(cfg.dayTitle, { day: round.day, round: roundLabel(round) }), textStyle(TEXT.L, cfg.textColor, { ...flat(cfg.background), align: 'center' }))
      .setOrigin(0.5, 0)
      .setDepth(d + 1);
    if (day.width > SAFE.centered.w) day.setScale(SAFE.centered.w / day.width);
    const board = new RoundBoard(scene, round, d + 1, day.y + day.displayHeight + 24 + b.h / 2);
    header.push(day, ...board.parts);
  }
  scene.registry.set(REGISTRY_TITLE, { hook: cfg.lines.join(' ') } satisfies OpeningTitle);
  photographFirstFrame(scene);
  const play = (key: string) => sound.play(key as SoundKind);
  play(cfg.lineSound);
  lines.forEach((t, i) => {
    if (i === 0) return;
    scene.time.delayedCall(i * cfg.lineMs, () => {
      t.setVisible(true);
      play(cfg.lineSound);
    });
  });
  const linesEnd = (lines.length - 1) * cfg.lineMs + cfg.holdMs;
  const power = resolvePower(ctx);
  let end = linesEnd;
  const after: Phaser.GameObjects.GameObject[] = [];
  // Étoile du pouvoir : elle apparaît sur l'écran d'attribution, puis glisse jusqu'au héros dans l'arène.
  let menuStar: Phaser.GameObjects.Image | undefined;
  // Première musique de Clément (« christmas arena ») pendant tout l'écran concept.
  sound.musicBox();
  if (power) {
    const votesMs = power.votes.length ? cfg.votesMs + cfg.focusMs : 0;
    end += votesMs + cfg.powerMs;
    scene.time.delayedCall(linesEnd, () => {
      lines.forEach((t) => t.destroy());
      // Mise en page finale de l'attribution : portrait, phrase, nom du pouvoir, centrés sur la zone utile.
      const pic = scene.textures.exists(power.portrait) ? scene.add.image(CX, 0, power.portrait, 0).setDepth(d + 1) : undefined;
      const picScale = pic ? Math.max(1, Math.floor(400 / pic.height)) : 1;
      pic?.setScale(picScale);
      const intro = scene.add
        .text(CX, 0, fill(cfg.powerIntro, { hero: power.name }), textStyle(TEXT.L, cfg.textColor, { ...flat(cfg.background), align: 'center', wordWrap: { width: SAFE.centered.w - 20 }, lineSpacing: 12 }))
        .setOrigin(0.5, 0)
        .setDepth(d + 1)
        .setVisible(false);
      const name = scene.add
        .text(CX, 0, power.label, textStyle(TEXT.XL, cfg.accentColor, { ...flat(cfg.background), align: 'center', wordWrap: { width: SAFE.centered.w - 20 }, lineSpacing: 10 }))
        .setOrigin(0.5, 0)
        .setDepth(d + 1)
        .setVisible(false);
      const picH = pic ? pic.displayHeight - 40 : 0;
      const gap = 36;
      let y = SAFE.centerY - (picH + intro.height + name.height + gap * 2) / 2;
      const picY = y + picH / 2;
      if (pic) y += picH + gap;
      intro.setY(y);
      name.setY(y + intro.height + gap);
      after.push(intro, name);
      if (pic) after.push(pic);

      // Les votes de la veille, vite : une ligne par héros cité (portrait, nom, voix), le gagnant en tête.
      let from: { x: number; y: number; scale: number } | undefined;
      if (power.votes.length) {
        const rows = voteRows(ctx, power.votes, d + 1, cfg.votesTitle);
        after.push(...rows.items);
        from = rows.winnerPic;
        play(cfg.lineSound);
      }
      const reveal = () => {
        intro.setVisible(true);
        play(cfg.lineSound);
        if (pic) {
          if (!pic.visible) pic.setVisible(true);
          scene.tweens.add({ targets: pic, y: picY - 12, duration: 260, yoyo: true, repeat: -1, ease: 'Quad.easeOut' });
        }
        // Le nom du pouvoir tombe juste après, avec son propre son et une secousse, et l'étoile se pose sur le portrait.
        scene.time.delayedCall(Math.min(450, cfg.powerMs / 3), () => {
          name.setVisible(true);
          const sx = pic ? CX + pic.displayWidth * 0.32 : CX + name.width / 2 + 40;
          const sy = pic ? picY - pic.displayHeight * 0.3 : name.y;
          menuStar = scene.add.image(sx, sy, starTexture(scene)).setDepth(d + 3).setScale(16).setAngle(-120).setAlpha(0);
          scene.tweens.add({ targets: menuStar, scale: 11, angle: 0, alpha: 1, duration: 280, ease: 'Back.easeOut' });
          play(cfg.powerSound);
          scene.cameras.main.shake(140, 0.004);
          const s0 = name.scale;
          name.setScale(s0 * 1.25);
          scene.tweens.add({ targets: name, scale: s0, duration: 180, ease: 'Back.easeOut' });
        });
      };
      if (!votesMs) {
        pic?.setY(picY);
        reveal();
        return;
      }
      // Transition : les autres lignes s'effacent, le portrait du gagnant grandit jusqu'à sa place d'attribution.
      pic?.setVisible(false);
      scene.time.delayedCall(cfg.votesMs, () => {
        const rowsItems = after.filter((o) => o !== pic && o !== intro && o !== name);
        scene.tweens.add({ targets: rowsItems, alpha: 0, duration: 160 });
        if (pic) {
          pic.setVisible(true);
          if (from) pic.setPosition(from.x, from.y).setScale(from.scale);
          else pic.setPosition(CX, picY).setScale(picScale * 0.5);
          scene.tweens.add({ targets: pic, x: CX, y: picY, scale: picScale, duration: cfg.focusMs, ease: 'Back.easeOut' });
        }
        play('whoosh');
        scene.time.delayedCall(cfg.focusMs, reveal);
      });
    });
  }
  // L'écran s'ouvre sur l'arène : « BAGARRE GÉNÉRALE ! » avec le gong et la musique, le combat part.
  scene.time.delayedCall(end, () => {
    lines.forEach((t) => t.active && t.destroy());
    const teaser = ctx.teaser;
    if (teaser) {
      // Hook d'extrait : l'écran redevient plein, les textes s'effacent, puis la scène repart du début du combat.
      const star = menuStar ? { x: menuStar.x, y: menuStar.y, scale: menuStar.scale } : undefined;
      scene.tweens.add({ targets: screen, alpha: 1, duration: 160 });
      scene.tweens.add({ targets: [...after, ...header, ...(menuStar ? [menuStar] : [])], alpha: 0, duration: 160 });
      scene.time.delayedCall(200, () => teaser.handoff(star));
      return;
    }
    scene.tweens.add({ targets: [screen, ...after, ...header], alpha: 0, duration: 200, onComplete: () => [screen, ...after, ...header].forEach((o) => o.destroy()) });
    openArena(ctx, menuStar, d);
  });
  if (!ctx.teaser) scene.time.delayedCall(end + 700, () => ctx.go());
}

/** Fin de l'écran concept : musique de combat, « BAGARRE GÉNÉRALE ! », l'étoile du pouvoir file vers son héros. */
function openArena(ctx: OpeningContext, menuStar: Phaser.GameObjects.Image | undefined, depth: number): void {
  const { scene } = ctx;
  sound.fadeMusicBox(0.8);
  sound.startMusic(manifest.staging.combatMusic);
  brawlCard(ctx);
  const unit = resolvePower(ctx)?.unit;
  const sprite = unit ? ctx.spriteOf(unit.index) : undefined;
  if (menuStar) {
    if (unit && sprite) starFly(ctx, menuStar, sprite, depth);
    else scene.tweens.add({ targets: menuStar, alpha: 0, duration: 200, onComplete: () => menuStar?.destroy() });
  }
}

/**
 * Après le hook d'extrait : la scène est repartie du début du combat sous un écran plein (couleur de l'écran concept),
 * qui s'ouvre sur l'arène exactement comme à la fin de l'écran concept ; l'étoile reprend là où elle était.
 */
export function openAfterConcept(ctx: OpeningContext, star: ConceptStar | undefined): void {
  const { scene } = ctx;
  const cfg = manifest.staging.concept;
  const d = ctx.uiDepth + 100;
  const { width: W, height: H } = scene.scale;
  const color = Number.parseInt((cfg.background ?? manifest.staging.reveal.textBacking ?? CHARTE.palette.panel).slice(1), 16);
  const screen = scene.add.rectangle(0, 0, W, H, color).setOrigin(0).setDepth(d);
  const menuStar = star ? scene.add.image(star.x, star.y, starTexture(scene)).setDepth(d + 3).setScale(star.scale).setAlpha(0) : undefined;
  if (menuStar) scene.tweens.add({ targets: menuStar, alpha: 1, duration: 120 });
  scene.tweens.add({ targets: screen, alpha: 0, duration: 200, onComplete: () => screen.destroy() });
  openArena(ctx, menuStar, d);
  scene.time.delayedCall(700, () => ctx.go());
}

/** Sur un écran concept clair, texte sans contour noir (le contour épais empâte les lettres foncées). */
function flat(background: string | undefined): Phaser.Types.GameObjects.Text.TextStyle {
  if (!background) return {};
  const v = Number.parseInt(background.slice(1), 16);
  const lum = 0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255);
  return lum > 160 ? { strokeThickness: 0 } : {};
}

/** Étoile en pixels (9 × 9, contour noir, jaune, reflet blanc), dessinée une fois. */
function starTexture(scene: Phaser.Scene): string {
  const key = 'ui_power_star';
  if (scene.textures.exists(key)) return key;
  const rows = ['....#....', '...#y#...', '...#y#...', '####yw###', '#yyyyyyy#', '.#yyyyy#.', '..#yyy#..', '.#yy#yy#.', '.##...##.'];
  const canvas = document.createElement('canvas');
  canvas.width = 9;
  canvas.height = rows.length;
  const c = canvas.getContext('2d')!;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      c.fillStyle = ch === '#' ? '#000000' : ch === 'w' ? '#ffffff' : '#ffe14a';
      c.fillRect(x, y, 1, 1);
    }),
  );
  scene.textures.addCanvas(key, canvas);
  return key;
}

/**
 * Étoile du pouvoir (Clément, 03/12/2026) : posée sur le portrait de l'écran d'attribution, elle glisse jusqu'au héros
 * dans l'arène quand l'écran s'ouvre (en tournoyant, en rapetissant), éclate en confettis sur lui, puis s'estompe.
 * Interface (caméra fixe) : la cible est recalculée à chaque image depuis la position du héros à l'écran.
 */
function starFly(ctx: OpeningContext, star: Phaser.GameObjects.Image, sprite: Phaser.GameObjects.Sprite, depth: number): void {
  const { scene } = ctx;
  const x0 = star.x;
  const y0 = star.y;
  const s0 = star.scale;
  const target = () => {
    const cam = scene.cameras.main;
    return { x: (sprite.x - cam.worldView.x) * cam.zoom, y: (sprite.y - sprite.displayHeight * 0.6 - cam.worldView.y) * cam.zoom };
  };
  const k = { t: 0 };
  sound.play('whoosh');
  scene.tweens.add({
    targets: k,
    t: 1,
    duration: 650,
    delay: 120,
    ease: 'Cubic.easeInOut',
    onUpdate: () => {
      const p = target();
      // Petite courbe : l'étoile monte un peu avant de plonger sur le héros.
      const arc = Math.sin(k.t * Math.PI) * 120;
      star.setPosition(Phaser.Math.Linear(x0, p.x, k.t), Phaser.Math.Linear(y0, p.y, k.t) - arc);
      star.setScale(Phaser.Math.Linear(s0, 5, k.t)).setAngle(k.t * 360);
    },
    onComplete: () => {
      sound.play('ding');
      const p = target();
      confetti(scene, p.x, p.y, depth);
      scene.tweens.add({ targets: star, scale: 8, duration: 160, yoyo: true, ease: 'Quad.easeOut' });
      scene.tweens.add({ targets: star, alpha: 0, delay: 350, duration: 450, onComplete: () => star.destroy() });
    },
  });
}

/** « BAGARRE GÉNÉRALE ! » seul (panneau en pain d'épice s'il existe, sinon étiquette), avec le gong. */
function brawlCard(ctx: OpeningContext): void {
  const { scene } = ctx;
  const depth = ctx.uiDepth + 70;
  sound.play('gong');
  scene.cameras.main.shake(160, 0.006);
  let go: Phaser.GameObjects.Image | Phaser.GameObjects.Container;
  if (scene.textures.exists('ui_signBrawl')) {
    go = scene.add.image(CX, 740, 'ui_signBrawl').setDepth(depth).setAngle(-4).setAlpha(0);
    go.setScale(Math.min(4, Math.floor(((SAFE.centered.w - 20) / go.width) * 2) / 2));
  } else go = labelCard(scene, manifest.staging.hook.brawl, TEXT.XL, '#ff8080', 760, depth).setAngle(-4);
  const s = go.scale;
  go.setScale(s * 0.3);
  scene.tweens.add({ targets: go, scale: s, alpha: 1, duration: 260, ease: 'Back.easeOut' });
  scene.tweens.add({ targets: go, alpha: 0, scale: s * 1.15, delay: 1000, duration: 240, onComplete: () => go.destroy() });
}

/** Pouvoir du jour (écran concept), résolu en données d'affichage ; undefined sans pouvoir. */
function resolvePower(ctx: OpeningContext) {
  const pv = ctx.episode?.power;
  if (!pv) return undefined;
  const talent = ctx.data.equipment.find((e) => e.id === pv.talent);
  const id = pv.recipient.toLowerCase();
  const unit = ctx.units.find((u) => u.hero && (u.hero.id === id || u.hero.name.toLowerCase() === id));
  const def = ctx.data.heroes.find((h) => h.id === id || h.name.toLowerCase() === id);
  if (!talent || !def) return undefined;
  // Voix de la veille par héros, le gagnant d'abord puis par voix décroissantes (héros sans voix laissés de côté).
  const votes = Object.entries(pv.votes ?? {})
    .filter(([, n]) => n > 0)
    .map(([hero, n]) => ({ hero, n }))
    .sort((x, y) => Number(y.hero === def.id) - Number(x.hero === def.id) || y.n - x.n)
    .slice(0, 6);
  return { unit, id: def.id, name: (unit?.hero?.name ?? def.name).toUpperCase(), label: `${talent.label.toUpperCase()} !`, portrait: `unit_${def.visual}`, votes };
}

/**
 * Tableau des votes de la veille (écran concept) : titre, puis une ligne par héros (portrait, nom dans la couleur de son
 * camp, barre de progression qui se remplit jusqu'à sa part des voix, compteur qui défile), le gagnant en tête dans la
 * couleur forte. Rend les objets et la place du portrait du gagnant.
 */
function voteRows(ctx: OpeningContext, votes: { hero: string; n: number }[], depth: number, title: string) {
  const { scene } = ctx;
  const cfg = manifest.staging.concept;
  const items: Phaser.GameObjects.GameObject[] = [];
  const rowH = 220;
  const top = SAFE.centerY - ((votes.length - 1) * rowH) / 2 + 60;
  const head = scene.add.text(CX, top - 200, title, textStyle(TEXT.L, cfg.textColor, { ...flat(cfg.background), align: 'center' })).setOrigin(0.5).setDepth(depth);
  items.push(head);
  let winnerPic: { x: number; y: number; scale: number } | undefined;
  const left = SAFE.centered.x;
  const barX = left + 190;
  const barW = SAFE.centered.x + SAFE.centered.w - barX;
  const barH = 44;
  const max = Math.max(...votes.map((v) => v.n));
  const fillMs = Math.round(cfg.votesMs * 0.45);
  votes.forEach((v, i) => {
    const def = ctx.data.heroes.find((h) => h.id === v.hero);
    const team = heroTeamOf(ctx.data, v.hero);
    const y = top + i * rowH;
    const key = def ? `unit_${def.visual}` : '';
    if (key && scene.textures.exists(key)) {
      const pic = scene.add.image(left + 80, y, key, 0).setDepth(depth);
      const k = Math.max(1, Math.floor(250 / pic.height));
      pic.setScale(k);
      items.push(pic);
      if (i === 0) winnerPic = { x: pic.x, y: pic.y, scale: k };
    }
    const color = i === 0 ? cfg.accentColor : team ? TEAM_COLORS[team].main : cfg.textColor;
    const hex = Number.parseInt(color.slice(1), 16);
    const label = scene.add.text(barX, y - 14, (def?.name ?? v.hero).toUpperCase(), textStyle(TEXT.M, color, { ...flat(cfg.background), align: 'left' })).setOrigin(0, 1).setDepth(depth);
    if (label.width > barW) label.setScale(barW / label.width);
    // Barre : cadre noir (contour de la charte), fond gris clair, remplissage dans la couleur de la ligne.
    const frame = scene.add.rectangle(barX, y + 4, barW, barH, 0xe8e2da).setOrigin(0, 0).setStrokeStyle(6, 0x000000).setDepth(depth);
    const bar = scene.add.rectangle(barX + 3, y + 7, 0, barH - 6, hex).setOrigin(0, 0).setDepth(depth);
    const count = scene.add.text(barX + barW - 12, y + 4 + barH / 2, '0', textStyle(TEXT.M, '#ffffff', { align: 'right' })).setOrigin(1, 0.5).setDepth(depth + 1);
    const target = Math.max(8, ((barW - 6) * v.n) / max);
    const tick = { n: 0 };
    scene.tweens.add({ targets: bar, width: target, duration: fillMs, delay: 120 + i * 90, ease: 'Quad.easeOut' });
    scene.tweens.add({
      targets: tick,
      n: v.n,
      duration: fillMs,
      delay: 120 + i * 90,
      onUpdate: () => count.setText(`${Math.round(tick.n)} ${Math.round(tick.n) > 1 ? 'VOTES' : 'VOTE'}`),
      onComplete: () => count.setText(`${v.n} ${v.n > 1 ? 'VOTES' : 'VOTE'}`),
    });
    items.push(label, frame, bar, count);
  });
  return { items, winnerPic };
}

function heroTeamOf(data: GameData, heroId: string): TeamId | undefined {
  const hero = data.heroes.find((h) => h.id === heroId);
  return hero ? data.units.find((u) => u.id === hero.base)?.team : undefined;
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
  // Héros imposé par l'auteur dans le camp qui a gagné la série : pas de « ont perdu » (il serait faux).
  if (score && score[loser] < score[winner]) {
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
