// Fin de vidéo (brief du 30/11/2026, plus d'écran MVP) : victoire et célébration courte dans l'arène (ArenaScene,
// 2 s au plus), le rideau en pain d'épice se ferme sur « VOTE EN COMMENTAIRE » incrusté dans son pan haut (temps de
// lecture), puis se rouvre directement sur la carte de vote « QUI DOIT RECEVOIR SON TALENT CACHÉ ? »,
// toute dans la zone sûre des réseaux sociaux :
//   0 - ≈ 3,5 s  trois cadeaux numérotés s'ouvrent l'un après l'autre sur les héros du camp perdant (nom, « 12 K.O. ») ;
//   ensuite      « VOTE 1, 2 OU 3 EN COMMENTAIRE. » et « CELUI QUI A LE PLUS DE VOTES AURA SON AMÉLIORATION DEMAIN ! »,
//                avec un long temps de lecture ;
//   fin          un rideau nu se ferme puis se rouvre sur la première image de la vidéo : elle boucle.
// Vidéos satellites (entraînement, replay, gag) : pas de vote, renvoi vers l'épisode du jour.
// Pas de boutons : rejouer ou changer de seed se fait depuis la régie. En enregistrement, la fin du fondu clôt la vidéo.
import Phaser from 'phaser';
import type { TeamId } from '../../data/schema';
import { sound } from '../audio';
import { closeCurtain, type CurtainPortrait, heroPortrait, openCurtain } from '../curtain';
import { badgeText } from '../badge';
import { FRAME_INSET, FRAME_SCALE, goldFrame, hasGoldFrame } from '../frame';
import { manifest } from '../manifest';
import { drawOpeningTitle, fill, lastOpeningTitle, OPENING_FRAME } from '../reveal';
import { SAFE } from '../safeZone';
import { fitIcon, revealOption } from '../slotMachine';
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
  /** Arrivée depuis le rideau : il se rouvre sur l'écran. */
  curtain?: boolean;
  /** Vidéo satellite (entraînement, replay, gag) : renvoi vers l'épisode du jour, jamais de vote. */
  satellite?: boolean;
}

/** Carte de vote : cadeaux qui s'ouvrent sur les héros (≈ 3,5 s), appel au vote, temps de lecture (ms). */
const VOTE_MS = 11500;
/** Réouverture du rideau sur l'écran de fin (ms). */
const OPEN_MS = 800;
/** Satellite : renvoi vers l'épisode du jour (ms). */
const SATELLITE_MS = 4500;
/** Rideau de boucle : fermeture, pause fermée, réouverture sur la première image (ms). */
const LOOP_CLOSE_MS = 900;
const LOOP_HOLD_MS = 500;
const LOOP_OPEN_MS = 800;
const LOOP_MS = LOOP_CLOSE_MS + LOOP_HOLD_MS + 120 + LOOP_OPEN_MS;
/** Durée de l'écran de fin jusqu'à la dernière image (ms), avec carte de vote. */
export const RESULT_HOLD_MS = VOTE_MS + LOOP_MS;
/** Sans carte de vote (match nul, plus aucun héros à proposer) ou satellite. */
export const RESULT_HOLD_NO_VOTE_MS = SATELLITE_MS + LOOP_MS;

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

  constructor() {
    super('result');
  }

  update(): void {
    // Motif du fond qui glisse en diagonale, en boucle, calé sur l'horloge comme le rideau de la roulette.
    if (!this.pattern) return;
    const off = ((performance.now() / 1000) * manifest.art.menu.scroll) / this.pattern.tileScaleX;
    this.pattern.setTilePosition(-off, -off);
  }

  create(r: ResultData): void {
    // Match nul : pas de camp perdant, le vote est reporté (pas de carte). Sans vote préparé (aperçu sans arc, épisode
    // pas encore figé), on propose d'office les héros du camp perdant. Un vrai épisode d'arc garde ses héros figés.
    const vote = r.satellite || r.winner === 'draw' ? undefined : (r.params.episode?.vote ?? this.autoVote(r));
    this.background(r.winner);
    if (r.satellite) this.satelliteCard(r);
    else if (vote?.candidates.length) this.voteCard(vote, r);
    else this.noVote(r);
    // Même rideau que celui qui a fermé l'arène (« VOTE EN COMMENTAIRE » incrusté), qui se rouvre.
    const engraved = !r.satellite && r.winner !== 'draw' ? manifest.staging.reveal.curtainVote : undefined;
    if (r.curtain) openCurtain(this, 150, OPEN_MS, { title: null, frame: false, engraved });
    const hold = vote?.candidates.length ? RESULT_HOLD_MS : RESULT_HOLD_NO_VOTE_MS;
    // Rideau de boucle : le premier héros proposé au vote dans le cadre, en couleurs.
    const loopPortrait = heroPortrait(r.params, vote?.candidates[0]?.name);
    this.time.delayedCall(hold - LOOP_MS, () => this.loopToFirstFrame(loopPortrait));
    // Boucle terminée : hors enregistrement, la page relance le combat (main.ts).
    if (!r.params.record) this.time.delayedCall(hold + 400, () => this.game.events.emit('episode-looped'));

    // Marge après la réouverture du rideau : l'enregistreur rend ses dernières images avec un peu de retard,
    // et la vidéo doit finir sur la première image, rideau ouvert.
    if (r.params.record) this.time.delayedCall(hold + 1500, () => this.game.events.emit('episode-finished'));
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

  /** Vote d'aperçu : les héros du camp perdant, dans l'ordre du roster (pas d'exclusion sans arc). */
  private autoVote(r: ResultData): Vote | undefined {
    if (r.winner === 'draw') return undefined;
    const roster = r.params.heroes ?? r.params.data.heroes;
    const candidates = r.heroes
      .filter((h) => h.team !== r.winner)
      .flatMap((h) => {
        const def = roster.find((e) => e.name === h.name);
        return def ? [{ id: def.id, name: def.name, portrait: `unit_${def.visual}` }] : [];
      })
      .slice(0, 3);
    return candidates.length ? { team: r.winner === 'gnomes' ? 'goblins' : 'gnomes', candidates } : undefined;
  }

  /** Plaque de titre en haut de la zone sûre (cadre du thème), texte réduit pour tenir dans la bande. */
  private titlePlaque(text: string, y: number, color = '#ffe14a', size = 56): Phaser.GameObjects.GameObject[] {
    const t = this.add.text(CX, y, text, textStyle(size, color, { align: 'center', lineSpacing: 16 })).setOrigin(0.5).setScale(0.4).setAlpha(0);
    const fit = Math.min(1, (SAFE.centered.w - 2 * FRAME_INSET.x - 40) / t.width);
    const items = [...this.plaque(y, t.height * fit + 2 * FRAME_INSET.y + 40), t];
    if (!hasGoldFrame(this) && manifest.staging.reveal.textBacking) items.unshift(this.backing(CX, y, SAFE.centered.w, t.height + 60));
    this.tweens.add({ targets: t, alpha: 1, scale: fit, duration: 320, ease: 'Back.easeOut' });
    return items;
  }

  /**
   * Carte de vote « Qui doit recevoir son talent caché ? », toute dans la zone sûre :
   *   y 250 - 450   le titre dans sa plaque ;
   *   y 480 - 1040  une carte par héros du camp perdant : numéro en haut à droite, cadeau qui s'ouvre sur son portrait,
   *                 son nom et une ligne pour le mettre en avant (« 12 K.O. ») ;
   *   y 1070 - 1240 l'appel au vote en commentaire, avec sa bulle, et la promesse (« … aura son amélioration demain ! »).
   */
  private voteCard(vote: Vote, r: ResultData): void {
    const cfg = manifest.staging.reveal;
    const band = SAFE.centered;
    this.titlePlaque(cfg.talentTitle, 350);

    const n = vote.candidates.length;
    const cardGap = 14;
    const cardW = (band.w - cardGap * (n - 1)) / n;
    const top = 480;
    const cardH = 560;
    const inner = cardW - 2 * FRAME_INSET.x;
    let lastStop = 0;
    vote.candidates.forEach((c, i) => {
      const x = band.x + cardW / 2 + i * (cardW + cardGap);
      const y = top + cardH / 2;
      const card = this.add.container(x, y).setScale(0);
      card.add(goldFrame(this, 0, 0, cardW, cardH) ?? this.add.rectangle(0, 0, cardW, cardH, 0x3d3555).setStrokeStyle(6, 0x000000));
      if (n > 1) card.add(this.add.text(cardW / 2 - FRAME_INSET.x - 8, -cardH / 2 + FRAME_INSET.y + 4, String(i + 1), textStyle(66, '#ffe14a')).setOrigin(1, 0));
      const hero = r.heroes.find((h) => h.name === c.name);
      // Nom (couleur du camp) et la ligne qui le met en avant, en bas de la carte.
      // La ligne tout en bas, le nom posé juste au-dessus (deux lignes au plus, réduit sinon) : jamais l'un sur l'autre.
      const line = this.add.text(0, cardH / 2 - FRAME_INSET.y - 36, fill(cfg.talentLine, { hero: c.name.toUpperCase(), kills: hero?.kills ?? 0 }), textStyle(n > 2 ? 26 : 32, '#ffffff')).setOrigin(0.5);
      this.fitWidth(line, inner - 12);
      const name = this.add.text(0, line.y - line.displayHeight / 2 - 14, c.name.toUpperCase(), textStyle(n > 2 ? 30 : 40, TEAM_COLORS[vote.team].main, { align: 'center', lineSpacing: 10, wordWrap: { width: inner - 12 } })).setOrigin(0.5, 1);
      this.fitWidth(name, inner - 12);
      const maxH = 96;
      if (name.displayHeight > maxH) name.setScale(Math.min(name.scaleX, maxH / name.height));
      card.add([name, line]);
      const delay = 150 + i * 150;
      this.tweens.add({ targets: card, scale: 1, duration: 320, delay, ease: 'Back.easeOut' });
      this.time.delayedCall(delay, () => sound.play('vote_pop'));
      if (!this.textures.exists(c.portrait)) return;
      // Cadeau (thème) qui s'ouvre sur le héros, l'un après l'autre ; sinon rouleau qui s'arrête sur lui.
      const reveal = revealOption(this, {
        x,
        y: y - 90,
        size: Math.min(280, inner + 20),
        depth: 1,
        pool: vote.candidates.map((o) => o.portrait).filter((k) => this.textures.exists(k)),
        target: c.portrait,
        frame: 0,
        delay: 500 + i * 750,
        spins: 6 + i * 2,
        firstStep: 35,
        stepGrowth: 7,
        offset: i,
        rarity: 'legendary',
        tag: false,
      });
      lastStop = Math.max(lastStop, reveal.stopsAt);
      reveal.container.setScale(0);
      this.tweens.add({ targets: reveal.container, scale: 1, duration: 320, delay, ease: 'Back.easeOut' });
      this.time.delayedCall(reveal.stopsAt, () => this.tweens.add({ targets: card, scale: { from: 1.08, to: 1 }, duration: 180, ease: 'Back.easeOut' }));
    });

    // Appel au vote, sous les cartes, dans le même cadre, avec sa bulle de commentaire à gauche et l'heure de clôture.
    const numbers = n === 1 ? '1' : `${vote.candidates.slice(0, -1).map((_, i) => i + 1).join(', ')} OU ${n}`;
    const callText = n === 1 ? fill(cfg.talentGets, { hero: vote.candidates[0].name.toUpperCase() }) : fill(cfg.talentCall, { numbers }).replace('1, 2 OU 3', numbers);
    const close =
      n > 1 && cfg.talentPromise
        ? cfg.talentPromise
        : r.params.publish?.voteClose && n > 1 && cfg.voteCloses
          ? fill(cfg.voteCloses, { time: r.params.publish.voteClose.replace(':', ' H ') })
          : '';
    const callY = 1158;
    const bubbleSize = this.textures.exists('ui_bubble') ? 84 : 0;
    const callW = band.w - 2 * FRAME_INSET.x - 24 - bubbleSize - (bubbleSize ? 16 : 0);
    const call = this.add.text(0, callY - (close ? 34 : 0), callText, textStyle(30, '#ffe14a', { wordWrap: { width: callW - 20 }, lineSpacing: 14, align: 'center' })).setOrigin(0.5);
    this.fitWidth(call, callW - 20);
    const sub = close ? this.add.text(0, callY + 34, close, textStyle(26, '#ffffff', { align: 'center', lineSpacing: 8 })).setOrigin(0.5) : undefined;
    if (sub) this.fitWidth(sub, callW - 20);
    const textW = Math.max(call.displayWidth, sub?.displayWidth ?? 0);
    const groupW = bubbleSize + (bubbleSize ? 16 : 0) + textW;
    const textX = CX - groupW / 2 + groupW - textW / 2;
    call.setX(textX);
    sub?.setX(textX);
    const callItems: Phaser.GameObjects.GameObject[] = [call, ...(sub ? [sub] : [])];
    if (bubbleSize) {
      const bubble = this.add.image(CX - groupW / 2 + bubbleSize / 2, callY, 'ui_bubble');
      fitIcon(bubble, bubbleSize);
      callItems.push(bubble);
      this.tweens.add({ targets: bubble, y: callY - 8, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    const callH = Math.min(190, Math.max(call.displayHeight + (sub ? sub.displayHeight + 12 : 0), bubbleSize) + 2 * FRAME_INSET.y + 20);
    const callFrame = goldFrame(this, CX, callY, band.w, callH);
    if (callFrame) callItems.unshift(callFrame.setDepth(-1));
    else if (cfg.textBacking) callItems.unshift(this.backing(CX, callY, band.w, callH));
    callItems.forEach((o) => (o as unknown as Phaser.GameObjects.Components.Alpha).setAlpha(0));
    call.setScale(call.scale * 0.4);
    const at = (lastStop || 500 + (n - 1) * 750 + 600) + 400;
    this.tweens.add({ targets: callItems, alpha: 1, duration: 200, delay: at });
    this.tweens.add({ targets: call, scale: call.scale / 0.4, duration: 300, ease: 'Back.easeOut', delay: at });
  }

  /** Satellite : son badge en haut, puis le renvoi vers l'épisode du jour, avec la bulle de commentaire. */
  private satelliteCard(r: ResultData): void {
    const cfg = manifest.staging.reveal;
    const kind = r.params.publish?.kind ?? 'training';
    this.titlePlaque(badgeText(kind, r.params.publish?.day), 350, '#d8d0e8', 44);
    const items = this.titlePlaque(cfg.satelliteCall, 720, '#ffe14a', 66);
    if (this.textures.exists('ui_bubble')) {
      const bubble = this.add.image(CX, 960, 'ui_bubble').setAlpha(0);
      fitIcon(bubble, 160);
      this.tweens.add({ targets: bubble, alpha: 1, duration: 200, delay: 300 });
      this.tweens.add({ targets: bubble, y: 948, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      items.push(bubble);
    }
  }

  /** Pas de vote : match nul (vote reporté) ou plus aucun héros à proposer. */
  private noVote(r: ResultData): void {
    const cfg = manifest.staging.reveal;
    const title = r.winner === 'draw' ? cfg.draw : fill(cfg.victory, { team: TEAM_COLORS[r.winner].label });
    this.titlePlaque(title, 420, r.winner === 'draw' ? '#ffffff' : TEAM_COLORS[r.winner].main, 66);
    if (r.params.episode) {
      const p = this.add.text(CX, 700, cfg.postponed, textStyle(40, '#ffe14a', { wordWrap: { width: SAFE.centered.w - 40 } })).setOrigin(0.5).setAlpha(0);
      this.tweens.add({ targets: p, alpha: 1, duration: 250, delay: 600 });
    }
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
    // Sans héros à montrer (satellite, nul) : rideau sans cadre plutôt qu'un cadre vide.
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
