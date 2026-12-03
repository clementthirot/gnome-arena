// Fin de manche (journée en 5 manches) : victoire et célébration courte dans l'arène (ArenaScene, le point s'ajoute au
// compteur de la série), le rideau en pain d'épice se ferme sur « VOTE EN COMMENTAIRE » incrusté dans son pan haut
// (temps de lecture), puis se rouvre sur la carte de vote de la journée, toute dans la zone sûre des réseaux sociaux :
//   « QUEL HÉROS DÉBLOQUE DEMAIN SON TALENT CACHÉ ? », le score de la série, les héros de l'arc (portrait, nom en grand) qui
//   sautillent à tour de rôle, une seule ligne d'instruction « ÉCRIS LE NOM DE TON HÉROS ! » et l'heure de clôture ;
//   fin : un rideau se ferme puis se rouvre sur la première image de la vidéo : elle boucle.
// Le vote se fait par nom, sur les cinq vidéos de la journée ; c'est la défaite de la série qui décide quel camp reçoit
// le talent caché (src/data/arc.ts). Pas de boutons : rejouer ou changer de seed se fait depuis la régie.
import Phaser from 'phaser';
import type { TeamId } from '../../data/schema';
import { sound } from '../audio';
import { closeCurtain, type CurtainPortrait, heroPortrait, openCurtain } from '../curtain';
import { FRAME_INSET, FRAME_SCALE, goldFrame, hasGoldFrame } from '../frame';
import { CHARTE } from '../charte';
import { ConfettiRain, type ConfettiSnapshot } from '../confetti';
import { manifest } from '../manifest';
import { drawOpeningTitle, fill, lastOpeningTitle, OPENING_FRAME } from '../reveal';
import { SAFE } from '../safeZone';
import { fitIcon } from '../slotMachine';
import { RoundBoard } from '../arena/roundBoard';
import { DEFAULT_VOTE_CLOSE, ROUNDS_PER_DAY } from '../../data/arc';
import { TEAM_COLORS, textStyle } from '../text';
import type { ArenaParams } from './ArenaScene';

export interface ResultData {
  params: ArenaParams;
  winner: TeamId | 'draw';
  reason: 'elimination' | 'timeout';
  duration: number;
  survivors: Record<TeamId, number>;
  heroes: { name: string; label: string; team: TeamId; kills: number; alive: boolean; hp: number }[];
  /** Meilleur raté de l'épisode : héros et nombre d'alliés touchés. */
  friendlyFire?: [number, number];
  friendlyFireName?: string;
  /** MVP désigné dans l'arène (plan du vainqueur), repris tel quel sur l'écran de fin. */
  mvpName?: string;
  /** Pluie de confettis de l'arène, qui continue sur l'écran de vote. */
  confetti?: ConfettiSnapshot;
  /** Arrivée depuis le rideau : il se rouvre sur l'écran. */
  curtain?: boolean;
  /** Score de la série une fois cette manche comptée (journée en 5 manches). */
  series?: { gnomes: number; goblins: number };
}

/** Carte de vote : les héros arrivent, puis long temps de lecture (ms). */
const VOTE_MS = 9500;
/** Réouverture du rideau sur l'écran de fin (ms). */
const OPEN_MS = 800;
/** Sans carte de vote (match nul) : titre seul (ms). */
const NO_VOTE_MS = 4500;
/** Rideau de boucle : fermeture, pause fermée, réouverture sur la première image (ms). */
const LOOP_CLOSE_MS = 900;
const LOOP_HOLD_MS = 500;
const LOOP_OPEN_MS = 800;
const LOOP_MS = LOOP_CLOSE_MS + LOOP_HOLD_MS + 120 + LOOP_OPEN_MS;
/** Durée de l'écran de fin jusqu'à la dernière image (ms), avec carte de vote. */
export const RESULT_HOLD_MS = VOTE_MS + LOOP_MS;
/** Sans carte de vote (match nul). */
export const RESULT_HOLD_NO_VOTE_MS = NO_VOTE_MS + LOOP_MS;

const CX = SAFE.centered.x + SAFE.centered.w / 2;

/** Hachage entier → [0, 1) : confettis identiques d'une lecture à l'autre. */
function hash01(n: number): number {
  let t = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35) >>> 0;
  return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
}
type Vote = NonNullable<NonNullable<ArenaParams['episode']>['vote']>;

export class ResultScene extends Phaser.Scene {
  private pattern?: Phaser.GameObjects.TileSprite;
  private confetti?: ConfettiRain;

  constructor() {
    super('result');
  }

  update(_time: number, delta: number): void {
    if (this.confetti) {
      this.confetti.tick(Math.min(0.05, delta / 1000));
      this.confetti.draw();
    }
    // Motif du fond qui glisse en diagonale, en boucle, calé sur l'horloge comme le rideau de la roulette.
    if (!this.pattern) return;
    const off = ((performance.now() / 1000) * manifest.art.menu.scroll) / this.pattern.tileScaleX;
    this.pattern.setTilePosition(-off, -off);
  }

  create(r: ResultData): void {
    // Match nul : pas de vainqueur de manche, pas de carte. Sans arc, tous les héros engagés sont sur la carte.
    const vote = r.winner === 'draw' ? undefined : (r.params.episode?.vote ?? this.autoVote(r));
    this.background(r.winner);
    if (vote?.heroes.length) this.voteCard(vote, r);
    else this.noVote(r);
    // Même rideau que celui qui a fermé l'arène (« VOTE EN COMMENTAIRE » incrusté), qui se rouvre.
    // Même texte que celui de l'arène, {n} rempli (sinon « 1 À {N} » apparaît le temps de la réouverture).
    const engraved = r.winner !== 'draw' ? fill(manifest.staging.reveal.curtainVote, { n: vote?.heroes.length ?? 6 }) : undefined;
    if (r.curtain) openCurtain(this, 150, OPEN_MS, { title: null, frame: false, engraved });
    const hold = vote?.heroes.length ? RESULT_HOLD_MS : RESULT_HOLD_NO_VOTE_MS;
    // Les confettis de l'arène continuent de tomber tant que la carte est là : au-dessus du rideau qui s'ouvre, puis
    // derrière les cartes. Ils cessent d'en lancer avant le rideau de boucle et ne disparaissent qu'une fois tombés.
    this.confetti = undefined;
    if (r.confetti && vote?.heroes.length) {
      const rain = new ConfettiRain(this, 9995);
      rain.resume(r.confetti, (hold - LOOP_MS) / 1000 - 1.5);
      this.time.delayedCall(150 + OPEN_MS, () => rain.setDepth(-5));
      this.confetti = rain;
    }
    // Rideau de boucle : un héros du camp vainqueur de la manche dans le cadre, en couleurs.
    const loopPortrait = heroPortrait(r.params, vote?.heroes.find((h) => h.team === r.winner)?.name ?? vote?.heroes[0]?.name);
    this.time.delayedCall(hold - LOOP_MS, () => this.loopToFirstFrame(loopPortrait));
    // Boucle terminée : hors enregistrement, la page relance le combat (main.ts).
    if (!r.params.record) this.time.delayedCall(hold + 400, () => this.game.events.emit('episode-looped'));

    // Marge après la réouverture du rideau : l'enregistreur rend ses dernières images avec un peu de retard,
    // et la vidéo doit finir sur la première image, rideau ouvert.
    // Rendu hors écran : pas de retard d'enregistreur, la vidéo s'arrête avec la boucle.
    if (r.params.record) this.time.delayedCall(hold + (r.params.render ? 400 : 1500), () => this.game.events.emit('episode-finished'));
  }

  /**
   * Fond de l'écran de fin aux couleurs du vainqueur, celles de sa jauge dans le combat : ses bandes en diagonale
   * (staging.balance.stripes) qui défilent, sinon le motif du thème teinté de sa couleur. Match nul : fond neutre.
   */
  private background(winner: TeamId | 'draw'): void {
    const { width: w, height: h } = this.scale;
    const menu = manifest.art.menu;
    this.pattern = undefined;
    if (winner === 'draw') {
      this.add.rectangle(0, 0, w, h, 0x1c1826).setOrigin(0).setDepth(-20);
      if (this.textures.exists('ui_pattern')) this.pattern = this.add.tileSprite(0, 0, w, h, 'ui_pattern').setOrigin(0).setTileScale(4).setAlpha(menu.patternAlpha).setDepth(-19);
      return;
    }
    const bar = TEAM_COLORS[winner].bar;
    const dark = Phaser.Display.Color.IntegerToColor(bar).darken(55).color;
    this.add.rectangle(0, 0, w, h, dark).setOrigin(0).setDepth(-20);
    const stripes = manifest.staging.balance.stripes?.[winner];
    if (stripes) {
      const key = `result_stripes_${winner}`;
      if (!this.textures.exists(key)) {
        const period = 16;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = period;
        const ctx = canvas.getContext('2d')!;
        for (let y = 0; y < period; y++)
          for (let x = 0; x < period; x++) {
            ctx.fillStyle = (x + y) % period < period / 2 ? stripes[0] : stripes[1];
            ctx.fillRect(x, y, 1, 1);
          }
        this.textures.addCanvas(key, canvas);
      }
      this.pattern = this.add.tileSprite(0, 0, w, h, key).setOrigin(0).setTileScale(4).setAlpha(menu.patternAlpha).setDepth(-19);
      return;
    }
    if (this.textures.exists('ui_pattern')) {
      this.pattern = this.add.tileSprite(0, 0, w, h, 'ui_pattern').setOrigin(0).setTileScale(4).setAlpha(menu.patternAlpha).setTint(bar).setDepth(-19);
    } else {
      for (let y = 0; y < h; y += 36) this.add.rectangle(0, y, w, 32, y % 72 ? Phaser.Display.Color.IntegerToColor(bar).darken(45).color : dark).setOrigin(0).setDepth(-19);
    }
  }

  /** Vote d'aperçu (sans arc) : tous les héros engagés dans le combat. */
  private autoVote(r: ResultData): Vote | undefined {
    const roster = r.params.heroes ?? r.params.data.heroes;
    const heroes = r.heroes.flatMap((h) => {
      const def = roster.find((e) => e.name === h.name);
      return def ? [{ id: def.id, name: def.name, portrait: `unit_${def.visual}`, team: h.team }] : [];
    });
    return heroes.length ? { heroes } : undefined;
  }

  /** Plaque de titre en haut de la zone sûre (cadre du thème), texte réduit pour tenir dans la bande. */
  private titlePlaque(text: string, y: number, color = '#ffe14a', size = 56, lineSpacing = 16): Phaser.GameObjects.GameObject[] {
    const t = this.add.text(CX, y, text, textStyle(size, color, { align: 'center', lineSpacing })).setOrigin(0.5).setScale(0.4).setAlpha(0);
    const fit = Math.min(1, (SAFE.centered.w - 2 * FRAME_INSET.x - 40) / t.width);
    const items = [...this.plaque(y, t.height * fit + 2 * FRAME_INSET.y + 40), t];
    if (!hasGoldFrame(this) && manifest.staging.reveal.textBacking) items.unshift(this.backing(CX, y, SAFE.centered.w, t.height + 60));
    this.tweens.add({ targets: t, alpha: 1, scale: fit, duration: 320, ease: 'Back.easeOut' });
    return items;
  }

  /**
   * Carte de vote de la journée, toute dans la zone sûre :
   *   y 250 - 440   « QUEL HÉROS DÉBLOQUE DEMAIN SON TALENT CACHÉ ? » dans sa plaque ;
   *   y 450 - 570   le panneau de score du combat (« 0 – 1 », vilains à gauche) et « MANCHE 1 SUR 5 » ;
   *   y 580 - 1036  les héros, un rang par camp (vilains en haut, comme dans l'arène) : pastille du numéro de vote
   *                 (1 à 6, même ordre que voteOrder) à cheval sur le cadre, portrait et nom ; ils sautillent à tour de rôle ;
   *   y 1050 - 1236 cadre d'instruction : « VOTE DE 1 À 6 EN COMMENTAIRE POUR PARTICIPER ! » et l'heure de clôture.
   */
  private voteCard(vote: Vote, r: ResultData): void {
    const cfg = manifest.staging.reveal;
    const band = SAFE.centered;
    this.titlePlaque(cfg.talentTitle, 322, '#ffe14a', 44, 10);

    // Score de la série : le même panneau qu'en combat (chiffres seuls, couleur du camp, vilains à gauche), et la
    // manche en dessous (« MANCHE 1 SUR 5 »), demandé par Clément le 01/12/2026.
    const round = r.params.episode?.round;
    const series = r.series;
    const boardY = 462;
    let top = 548;
    if (series) {
      const board = new RoundBoard(this, { score: series, decisive: false }, 0, boardY);
      const fade: Phaser.GameObjects.GameObject[] = [...board.parts];
      if (round) {
        const label = this.add
          .text(CX, boardY + CHARTE.board.h / 2 + 28, fill(manifest.staging.series.roundOf, { n: round.round, total: ROUNDS_PER_DAY }), textStyle(26, '#ffffff'))
          .setOrigin(0.5);
        fade.push(label, this.backing(CX, label.y, label.displayWidth + 40, label.displayHeight + 16).setDepth(-1));
        top = label.y + label.displayHeight / 2 + 10;
      } else top = boardY + CHARTE.board.h / 2 + 10;
      fade.forEach((o) => (o as unknown as Phaser.GameObjects.Components.Alpha).setAlpha(0));
      this.tweens.add({ targets: fade, alpha: 1, duration: 250, delay: 200 });
    }

    // Un rang par camp : vilains en haut, lutins en bas (comme dans l'arène). Le numéro de vote est une pastille posée à
    // cheval sur le bord haut du cadre, hors du portrait : il ne couvre jamais le personnage (Clément, 01/12/2026).
    const rows = (['goblins', 'gnomes'] as const).map((team) => vote.heroes.filter((h) => h.team === team)).filter((row) => row.length);
    // La pastille dépasse du cadre de la moitié de sa hauteur : réservée au-dessus du premier rang et entre les rangs.
    const probe = this.add.text(0, 0, '0', textStyle(44, CHARTE.palette.accent));
    const tagH = probe.height + 8;
    probe.destroy();
    const tab = Math.ceil(tagH / 2) + 4;
    const rowGap = tab + 6;
    // Bas des cartes : laisse au cadre d'instruction la place de ses trois lignes au-dessus de la légende (y 1240).
    const bottom = 1036;
    const rowH = Math.min(300, Math.floor((bottom - top - tab - (rows.length - 1) * rowGap) / Math.max(1, rows.length)));
    const gap = 14;
    const tiles: Phaser.GameObjects.Container[] = [];
    rows.forEach((row, ri) => {
      const n = row.length;
      const w = Math.min(260, (band.w - gap * (n - 1)) / n);
      const y = top + tab + ri * (rowH + rowGap) + rowH / 2;
      row.forEach((h, i) => {
        const x = CX + (i - (n - 1) / 2) * (w + gap);
        const tile = this.add.container(x, y).setScale(0);
        tile.add(goldFrame(this, 0, 0, w, rowH) ?? this.add.rectangle(0, 0, w, rowH, 0x3d3555).setStrokeStyle(6, 0x000000));
        const nameY = rowH / 2 - FRAME_INSET.y - 30;
        const name = this.add.text(0, nameY, h.name.toUpperCase(), textStyle(30, TEAM_COLORS[h.team].main, { align: 'center', wordWrap: { width: w - 2 * FRAME_INSET.x - 8 }, lineSpacing: 4 })).setOrigin(0.5);
        this.fitWidth(name, w - 2 * FRAME_INSET.x - 8);
        if (name.displayHeight > 72) name.setScale(Math.min(name.scaleX, 72 / name.height));
        if (this.textures.exists(h.portrait)) {
          // Portrait entre la pastille du numéro (en haut) et le nom (en bas).
          // Le bas du portrait (marge transparente de l'image) peut passer derrière le nom, qui a son contour noir.
          const picTop = -rowH / 2 + tab + 6;
          const picBottom = nameY - name.displayHeight / 2 + 18;
          const size = Math.min(170, w - 50, picBottom - picTop);
          const pic = this.add.image(0, (picTop + picBottom) / 2, h.portrait, 0);
          fitIcon(pic, size);
          tile.add(pic);
          // Ils sautillent à tour de rôle (même rythme à chaque lecture), sans toucher la pastille.
          const k = tiles.length;
          this.tweens.add({ targets: pic, y: pic.y - 8, duration: 220, yoyo: true, ease: 'Quad.easeOut', delay: 900 + k * 420, repeat: -1, repeatDelay: vote.heroes.length * 420 - 440 });
        }
        tile.add(name);
        // Numéro de vote : c'est lui qu'on écrit en commentaire.
        const num = this.add.text(0, 0, String(tiles.length + 1), textStyle(44, CHARTE.palette.accent)).setOrigin(0.5);
        const tagW = Math.max(num.width + 28, 64);
        const ty = -rowH / 2;
        const tagColor = Number.parseInt((cfg.textBacking ?? CHARTE.palette.panel).slice(1), 16);
        tile.add(this.add.rectangle(0, ty, tagW, tagH, tagColor).setStrokeStyle(6, 0x000000));
        tile.add(num.setPosition(0, ty + 2));
        const delay = 150 + tiles.length * 110;
        this.tweens.add({ targets: tile, scale: 1, duration: 300, delay, ease: 'Back.easeOut' });
        this.time.delayedCall(delay, () => sound.play('vote_pop'));
        tiles.push(tile);
      });
    });

    // Cadre d'instruction (retour de Clément du 01/12/2026) : bulle à gauche, « VOTE DE 1 À 6 EN COMMENTAIRE /
    // POUR PARTICIPER ! » puis l'heure de clôture, le tout centré dans le cadre avec sa marge intérieure.
    // Sans heure fournie (aperçu sans arc), l'heure de clôture par défaut des arcs.
    const closeAt = vote.close ?? DEFAULT_VOTE_CLOSE;
    const close = cfg.voteCloses ? fill(cfg.voteCloses, { time: closeAt.replace(':', ' H ') }) : '';
    const frameTop = bottom + 14;
    const frameBottom = SAFE.captionTop - 4;
    const callY = Math.round((frameTop + frameBottom) / 2);
    const callH = frameBottom - frameTop;
    const bubbleSize = this.textures.exists('ui_bubble') ? 72 : 0;
    const padX = FRAME_INSET.x + 22;
    const textMaxW = band.w - 2 * padX - bubbleSize - (bubbleSize ? 20 : 0);
    const call = this.add.text(0, 0, fill(cfg.talentCall, { n: vote.heroes.length }), textStyle(32, '#ffe14a', { align: 'center', lineSpacing: 2 })).setOrigin(0.5);
    this.fitWidth(call, textMaxW);
    const sub = close ? this.add.text(0, 0, close, textStyle(22, '#ffffff', { align: 'center' })).setOrigin(0.5) : undefined;
    if (sub) this.fitWidth(sub, textMaxW);
    // Hauteur du texte limitée à l'intérieur du cadre.
    const innerH = callH - 2 * FRAME_INSET.y;
    const gapY = sub ? 4 : 0;
    const textH = call.displayHeight + (sub ? sub.displayHeight + gapY : 0);
    if (textH > innerH) {
      const k = innerH / textH;
      call.setScale(call.scale * k);
      sub?.setScale(sub.scale * k);
    }
    const blockH = call.displayHeight + (sub ? sub.displayHeight + gapY : 0);
    const textW = Math.max(call.displayWidth, sub?.displayWidth ?? 0);
    const groupW = bubbleSize + (bubbleSize ? 20 : 0) + textW;
    const textX = CX - groupW / 2 + groupW - textW / 2;
    call.setPosition(textX, callY - blockH / 2 + call.displayHeight / 2);
    sub?.setPosition(textX, callY + blockH / 2 - sub.displayHeight / 2);
    const callItems: Phaser.GameObjects.GameObject[] = [call, ...(sub ? [sub] : [])];
    if (bubbleSize) {
      const bubble = this.add.image(CX - groupW / 2 + bubbleSize / 2, callY, 'ui_bubble');
      fitIcon(bubble, bubbleSize);
      callItems.push(bubble);
      this.tweens.add({ targets: bubble, y: callY - 6, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    const callFrame = goldFrame(this, CX, callY, band.w, callH);
    if (callFrame) callItems.unshift(callFrame.setDepth(-1));
    else if (cfg.textBacking) callItems.unshift(this.backing(CX, callY, band.w, callH));
    callItems.forEach((o) => (o as unknown as Phaser.GameObjects.Components.Alpha).setAlpha(0));
    call.setScale(call.scale * 0.4);
    const at = 150 + tiles.length * 110 + 350;
    this.tweens.add({ targets: callItems, alpha: 1, duration: 200, delay: at });
    // Sans dépassement d'échelle : le texte ne déborde pas du cadre pendant son apparition.
    this.tweens.add({ targets: call, scale: call.scale / 0.4, duration: 300, ease: 'Quad.easeOut', delay: at });
  }

  /** Pas de vote : match nul (vote reporté) ou plus aucun héros à proposer. */
  private noVote(r: ResultData): void {
    const cfg = manifest.staging.reveal;
    const title = r.winner === 'draw' ? cfg.draw : fill(cfg.victory, { team: TEAM_COLORS[r.winner].label });
    this.titlePlaque(title, 420, r.winner === 'draw' ? '#ffffff' : TEAM_COLORS[r.winner].main, 66);

    this.celebrate(r);
  }

  /** Aplat uni (manifeste staging.reveal.textBacking) centré en (x, y), bord noir : sous un texte posé sur le motif. */
  private backing(x: number, y: number, w: number, h: number): Phaser.GameObjects.Rectangle {
    const color = Number.parseInt((manifest.staging.reveal.textBacking ?? '#000000').slice(1), 16);
    return this.add.rectangle(x, y, w, h, color).setStrokeStyle(6, 0x000000).setDepth(-1);
  }

  /** Réduit un texte trop large pour tenir dans width px. */
  private fitWidth(text: Phaser.GameObjects.Text, width: number): Phaser.GameObjects.Text {
    if (text.width > width) text.setScale(width / text.width);
    return text;
  }

  /** Même cadre doré que les cartes, sur toute la bande centrée, couronne au sommet ; rien sans l'image. */
  private plaque(y: number, height: number): Phaser.GameObjects.GameObject[] {
    const frame = goldFrame(this, CX, y, SAFE.centered.w, height);
    if (!frame) return [];
    const items: Phaser.GameObjects.GameObject[] = [frame.setDepth(-1)];
    if (this.textures.exists('ui_crown')) items.push(this.add.image(CX, y - height / 2 + 6, 'ui_crown').setOrigin(0.5, 1).setScale(FRAME_SCALE * 1.5).setDepth(-0.5));
    items.forEach((o) => (o as unknown as Phaser.GameObjects.Components.Alpha).setAlpha(0));
    this.tweens.add({ targets: items, alpha: 1, duration: 250 });
    return items;
  }

  /**
   * Boucle : un rideau nu se ferme sur l'écran de fin, la première image (photographiée à l'ouverture, sinon
   * redessinée) se pose derrière, puis le rideau se rouvre dessus. La vidéo finit sur sa première image.
   */
  private loopToFirstFrame(portrait?: CurtainPortrait): void {
    const { width: w, height: h } = this.scale;
    // Sans héros à montrer (match nul) : rideau sans cadre plutôt qu'un cadre vide.
    const look = portrait ? { title: null, portrait } : { title: null, frame: false };
    closeCurtain(
      this,
      LOOP_CLOSE_MS,
      (closed) => {
        if (this.textures.exists(OPENING_FRAME)) {
          this.add.image(0, 0, OPENING_FRAME).setOrigin(0).setDisplaySize(w, h).setDepth(5000);
        } else {
          // Sans écran d'ouverture (aperçu sans intro), on redessine le titre sur le fond de l'arène s'il existe.
          const title = lastOpeningTitle(this);
          const bg = this.textures.getTextureKeys().find((k) => k.startsWith('arena_bg_'));
          if (bg) this.add.image(0, 0, bg).setOrigin(0).setDisplaySize(w, h).setDepth(5000);
          if (title) drawOpeningTitle(this, title, 5001);
        }
        // Rideau identique qui se rouvre, posé par-dessus le premier : on peut retirer celui qui s'est fermé.
        openCurtain(this, 0, LOOP_OPEN_MS, look);
        closed.parts.forEach((p) => p.destroy());
      },
      look,
      LOOP_HOLD_MS,
    );
  }

  /** Fin sans carte de vote : la fin reste vivante (confettis du vainqueur, titre qui respire). */
  private celebrate(r: ResultData): void {
    const draw = r.winner === 'draw';
    const colors = draw ? [0xffffff, 0xa098b0, 0xffe14a] : [Number.parseInt(TEAM_COLORS[r.winner as TeamId].main.slice(1), 16), 0xffe14a, 0xffffff];
    for (let i = 0; i < (draw ? 18 : 48); i++) {
      const x = SAFE.text.x + hash01(i * 5 + 1) * SAFE.text.w;
      const size = 12 + Math.round(hash01(i * 5 + 2) * 10);
      const bit = this.add.rectangle(x, SAFE.top - 40, size, size * 0.6, colors[i % colors.length]).setDepth(10).setAngle(hash01(i * 5 + 3) * 180);
      const fall = 2600 + hash01(i * 5 + 4) * 1600;
      this.tweens.add({ targets: bit, y: 1400, x: x + (hash01(i * 5 + 5) - 0.5) * 160, angle: bit.angle + 540, duration: fall, delay: 300 + hash01(i + 77) * 1800, repeat: -1 });
    }
  }

}
