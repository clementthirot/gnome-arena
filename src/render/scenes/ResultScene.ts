// Fin de vidéo en 4 temps : (1) victoire et célébration dans l'arène (ArenaScene), puis le rideau se ferme
// (« LE MEILLEUR ET LE PIRE... ») et se rouvre sur cet écran, tout dans la zone sûre des réseaux sociaux :
//   0 - 4 s      (2) le MVP à gauche qui fête, le pire à droite qui boude (bulle « DEMAIN JE REVIENS PLUS FORT ! »), côte à côte ;
//   4 - 5,5 s    (3) titre de la partie vote (« AIDEZ LES VILAINS EN COMMENTAIRE », camp du perdant) ;
//   5,5 s - …    la carte de vote : le pire reçoit le prochain cadeau, options dévoilées une à une, appel au vote, temps de lecture ;
//   fin          (4) un rideau nu se ferme puis se rouvre sur la première image de la vidéo : elle boucle.
// Pas de boutons : rejouer ou changer de seed se fait depuis la régie. En enregistrement, la fin du fondu clôt la vidéo.
import Phaser from 'phaser';
import { heroRole, votablePool } from '../../data/arc';
import type { TeamId } from '../../data/schema';
import { hashSeed, Rng } from '../../sim/rng';
import { theme } from '../themes';
import { closeCurtain, type CurtainPortrait, heroPortrait, openCurtain } from '../curtain';
import { FRAME_INSET, FRAME_SCALE, goldFrame, hasGoldFrame } from '../frame';
import { manifest } from '../manifest';
import { drawOpeningTitle, fill, lastOpeningTitle, OPENING_FRAME } from '../reveal';
import { SAFE } from '../safeZone';
import { accessoryReel, accessoryTexture, fitIcon, revealOption } from '../slotMachine';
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
  /** Arrivée depuis le rideau de la roulette : il se rouvre sur l'écran. */
  curtain?: boolean;
}

/** Fin du premier temps (vainqueur + MVP), début du titre de la partie vote (ms). */
const VERDICT_MS = 4000;
/** Titre de la partie vote seul à l'écran (ms). */
const GIFTS_TITLE_MS = 1500;
/** Carte de vote : dévoilement des options (≈ 3 s) puis temps pour lire les upgrades (ms). */
const VOTE_MS = 7500;
/** Rideau de boucle : fermeture, pause fermée, réouverture sur la première image (ms). */
const LOOP_CLOSE_MS = 700;
const LOOP_HOLD_MS = 350;
const LOOP_OPEN_MS = 600;
const LOOP_MS = LOOP_CLOSE_MS + LOOP_HOLD_MS + 120 + LOOP_OPEN_MS;
/** Durée de l'écran de fin jusqu'à la dernière image (ms), avec carte de vote. */
export const RESULT_HOLD_MS = VERDICT_MS + GIFTS_TITLE_MS + VOTE_MS + LOOP_MS;
/** Sans carte de vote (aperçu, seed simple, match nul) : vainqueur et MVP seulement. */
export const RESULT_HOLD_NO_VOTE_MS = 5500 + LOOP_MS;

const CX = SAFE.centered.x + SAFE.centered.w / 2;

/** Coupe après le trait d'union un mot trop long pour la carte (« Lance-poulet » → « Lance- / poulet »). */
function breakLong(label: string, maxChars: number): string {
  return label
    .split(' ')
    .map((word) => (word.length > maxChars && word.includes('-') ? word.replace(/-/g, '-\n') : word))
    .join(' ');
}
/** Hachage entier → [0, 1) : confettis identiques d'une lecture à l'autre. */
function hash01(n: number): number {
  let t = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35) >>> 0;
  return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
}
/** Classement des héros : K.O., puis vivant, puis PV restants. */
function rankHeroes(a: ResultData['heroes'][number], b: ResultData['heroes'][number]): number {
  return b.kills - a.kills || Number(b.alive) - Number(a.alive) || b.hp - a.hp;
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
    // Match nul : pas de camp perdant pour recevoir l'upgrade, le vote est reporté (pas de carte).
    // Sans vote préparé (aperçu sans arc, épisode pas encore figé), on en propose un d'office : la fin montre toujours
    // les cadeaux du pire. Un vrai épisode d'arc garde ses options figées.
    const vote = r.winner === 'draw' ? undefined : (r.params.episode?.vote ?? this.autoVote(r));
    this.background(r.winner);
    this.bottomDecor();

    const verdict = this.duel(r, vote, !vote);
    if (vote) {
      this.time.delayedCall(VERDICT_MS, () => {
        this.tweens.add({ targets: verdict, alpha: 0, duration: 220, onComplete: () => verdict.forEach((o) => o.destroy()) });
        const title = this.giftsTitle(vote.team);
        this.time.delayedCall(GIFTS_TITLE_MS, () => {
          this.tweens.add({ targets: title, alpha: 0, duration: 200, onComplete: () => title.forEach((o) => o.destroy()) });
          this.voteCard(vote, r);
        });
      });
    }
    else this.celebrate(r);
    if (r.curtain) openCurtain(this, 250, 450, { portrait: heroPortrait(r.params, r.mvpName, true) });
    const hold = vote ? RESULT_HOLD_MS : RESULT_HOLD_NO_VOTE_MS;
    // Rideau de boucle : le héros qui recevra le prochain cadeau dans le cadre, sinon le MVP, en couleurs.
    const loopPortrait = heroPortrait(r.params, vote?.recipient ?? r.mvpName);
    this.time.delayedCall(hold - LOOP_MS, () => this.loopToFirstFrame(loopPortrait));
    // Boucle terminée : hors enregistrement, la page relance le combat (main.ts).
    if (!r.params.record) this.time.delayedCall(hold + 400, () => this.game.events.emit('episode-looped'));

    // Marge après la réouverture du rideau : l'enregistreur rend ses dernières images avec un peu de retard,
    // et la vidéo doit finir sur la première image, rideau ouvert.
    if (r.params.record) this.time.delayedCall(hold + 1500, () => this.game.events.emit('episode-finished'));
  }

  /**
   * Règle « occuper tout l'écran » (brief du 29/11) : la bande du bas, couverte par la légende des réseaux, ne reste
   * pas vide ; elle montre le bas de l'arène (neige, muret, gradins), en décor seulement : aucune information dessous.
   */
  private bottomDecor(): void {
    const key = this.textures.getTextureKeys().find((k) => k.startsWith('arena_bg_'));
    if (!key) return;
    const { width: w, height: h } = this.scale;
    const src = this.textures.get(key).getSourceImage() as HTMLCanvasElement;
    const scale = w / src.width;
    // Muret et gradins du bas de l'arène (sous le terrain), empilés jusqu'à remplir la bande.
    const field = this.registry.get('arenaField') as { y: number; height: number } | undefined;
    const rows = Math.max(16, src.height - (field ? field.y + field.height : src.height - 60));
    const top = SAFE.captionTop + 40;
    for (let y = h; y > top; y -= rows * scale) {
      const img = this.add.image(0, y, key).setOrigin(0, 1).setScale(scale).setDepth(-18);
      img.setCrop(0, src.height - rows, src.width, rows);
    }
    // Liseré noir (contour unique de la charte) et léger voile : le décor reste derrière les cartes.
    this.add.rectangle(0, top, w, 6, 0x000000).setOrigin(0, 0.5).setDepth(-16);
    this.add.rectangle(0, top, w, h - top, 0x000000, 0.18).setOrigin(0).setDepth(-17);
    // Le motif du vainqueur s'arrête au-dessus du décor.
    this.pattern?.setSize(w, top);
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

  /** Vote d'aperçu : le pire du camp perdant et 3 upgrades qu'il n'a pas encore, tirées de façon déterministe. */
  private autoVote(r: ResultData): Vote | undefined {
    const data = r.params.data;
    const worst = this.worstOf(r);
    const def = worst && (r.params.heroes ?? data.heroes).find((e) => e.name === worst.name);
    if (!worst || !def) return undefined;
    const owned = new Set([...(def.upgrades ?? []), ...(r.params.upgrades?.[def.id] ?? [])]);
    const role = heroRole(data, def.id);
    const pool = votablePool({ upgrades: theme.upgrades }, data).filter((e) => !owned.has(e.id) && (!e.roles || (role !== undefined && e.roles.includes(role))));
    if (pool.length < 2) return undefined;
    const rng = new Rng(hashSeed(`apercu|${r.params.seed}|${def.id}`));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return { recipient: def.name, team: worst.team, portrait: `unit_${def.visual}`, options: pool.slice(0, 3).map((e) => ({ label: e.label, visual: e.visual })) };
  }

  /** MVP : celui désigné dans l'arène, sinon le meilleur du camp vainqueur. */
  private mvpOf(r: ResultData) {
    const winners = r.heroes.filter((e) => r.winner === 'draw' || e.team === r.winner);
    return winners.find((e) => e.name === r.mvpName) ?? [...winners].sort(rankHeroes)[0];
  }

  /** Le pire : le moins bon du camp perdant (ni le MVP). */
  private worstOf(r: ResultData) {
    const mvp = this.mvpOf(r);
    const losers = r.heroes.filter((e) => e !== mvp && (r.winner === 'draw' || e.team !== r.winner));
    return [...losers].sort(rankHeroes).at(-1);
  }

  /**
   * Deuxième temps : deux cartes côte à côte. À gauche le MVP (meilleur héros du camp vainqueur) qui saute de joie
   * sous les confettis ; à droite le pire (le héros qui recevra le cadeau quand il y a un vote, sinon le moins bon
   * du camp perdant) qui boude sous sa petite pluie.
   */
  private duel(r: ResultData, vote: Vote | undefined, postponed: boolean): Phaser.GameObjects.GameObject[] {
    const cfg = manifest.staging.reveal;
    const items: Phaser.GameObjects.GameObject[] = [];
    const ep = r.params.episode;
    if (ep) {
      const label = this.add.text(CX, 300, fill(cfg.episode, { n: ep.number }), textStyle(44, '#d8d0e8')).setOrigin(0.5);
      // Règle de texte du thème : un aplat uni sous les lettres, jamais le motif.
      if (cfg.textBacking) items.push(this.backing(label.x, label.y, label.width + 48, label.height + 24));
      items.push(label);
    }
    const draw = r.winner === 'draw';
    const mvp = this.mvpOf(r);
    const worst = (vote && r.heroes.find((e) => e.name === vote.recipient)) ?? this.worstOf(r);
    const gap = 16;
    const cardW = (SAFE.centered.w - gap) / 2;
    const top = 370;
    const cardH = 700;
    const cards: [typeof mvp | undefined, 'best' | 'worst', number][] = [
      [mvp, 'best', SAFE.centered.x + cardW / 2],
      [worst, 'worst', SAFE.centered.x + cardW + gap + cardW / 2],
    ];
    cards.forEach(([hero, kind, x], i) => {
      if (!hero) return;
      const best = kind === 'best';
      const y = top + cardH / 2;
      const card = this.add.container(x, y).setScale(0);
      card.add(goldFrame(this, 0, 0, cardW, cardH) ?? this.add.rectangle(0, 0, cardW, cardH, 0x3d3555).setStrokeStyle(6, 0x000000));
      const inner = cardW - 2 * FRAME_INSET.x - 16;
      card.add(this.fitWidth(this.add.text(0, -cardH / 2 + 80, best ? cfg.mvp : cfg.worst, textStyle(best ? 56 : 44, best ? '#ffe14a' : '#a8b0c8')).setOrigin(0.5), inner));
      const def = (r.params.heroes ?? r.params.data.heroes).find((e) => e.name === hero.name);
      const tex = def && `unit_${def.visual}`;
      let portrait: Phaser.GameObjects.Sprite | undefined;
      // Animation de fin de la sheet (vue de face) : chope levée ou bras levés pour le MVP, à genoux pour le pire.
      const pose = tex && (best ? ['toast', 'cheer'] : ['sulk']).map((a) => `${tex}_${a}_0`).find((k) => this.anims.exists(k));
      if (tex && this.textures.exists(tex)) {
        portrait = this.add.sprite(0, -40, tex, 0);
        fitIcon(portrait, Math.min(300, inner));
        if (!best) portrait.setTint(0x9aa0b8);
        card.add(portrait);
      }
      // Retour à la ligne seulement quand le nom dépasse la carte (« TRIPLE T » tient sur une ligne), jamais au milieu
      // d'un mot ; le texte pend sous le portrait (origine en haut) pour ne jamais monter dessus.
      card.add(this.fitWidth(this.add.text(0, 150, hero.name.toUpperCase(), textStyle(36, TEAM_COLORS[hero.team].main, { align: 'center', lineSpacing: 10, wordWrap: { width: inner } })).setOrigin(0.5, 0), inner));
      card.add(this.add.text(0, 270, `${hero.kills} K.O.`, textStyle(36, best ? '#ffffff' : '#a8b0c8')).setOrigin(0.5));
      items.push(card);
      const delay = 250 + i * 350;
      this.tweens.add({ targets: card, scale: 1, duration: 360, delay, ease: 'Back.easeOut' });
      if (!portrait) return;
      const p = portrait;
      const y0 = p.y;
      if (pose) this.time.delayedCall(delay + 300, () => p.play(pose));
      if (best) {
        // Fête : sa sheet fait la célébration, sinon il saute en boucle ; sous les confettis de son camp.
        if (!pose) {
          this.tweens.add({ targets: p, y: y0 - 46, duration: 260, yoyo: true, repeat: -1, ease: 'Quad.easeOut', delay: delay + 300 });
          this.tweens.add({ targets: p, angle: { from: -6, to: 6 }, duration: 260, yoyo: true, repeat: -1, delay: delay + 300 });
        }
        const colors = [Number.parseInt(TEAM_COLORS[hero.team].main.slice(1), 16), 0xffe14a, 0xffffff];
        for (let k = 0; k < 26; k++) {
          const bx = x + (hash01(k * 7 + 1) - 0.5) * cardW * 0.9;
          const bit = this.add.rectangle(bx, top + 20, 10, 6, colors[k % colors.length]).setDepth(5).setAngle(hash01(k * 7 + 2) * 180).setAlpha(0);
          items.push(bit);
          this.tweens.add({ targets: bit, alpha: 1, duration: 80, delay: delay + 300 + hash01(k * 7 + 3) * 1500 });
          this.tweens.add({ targets: bit, y: top + cardH - 30, angle: bit.angle + 360, duration: 1400 + hash01(k * 7 + 4) * 900, delay: delay + 300 + hash01(k * 7 + 3) * 1500, repeat: -1 });
        }
      } else {
        // Défaite : il s'affaisse, penche la tête et soupire, sous un petit nuage qui pleut.
        if (!pose) {
          this.tweens.add({ targets: p, y: y0 + 18, scaleY: p.scaleY * 0.9, angle: 10, duration: 500, delay: delay + 400, ease: 'Quad.easeOut' });
          this.tweens.add({ targets: p, angle: { from: 10, to: 4 }, duration: 900, yoyo: true, repeat: -1, delay: delay + 900, ease: 'Sine.easeInOut' });
        }
        items.push(...this.comebackBubble(r, hero.name, x, top + cardH, delay + 1300));
        const cloudY = top + 175;
        const menu = manifest.art.menu;
        const snow = menu.cloudFall === 'snow';
        let clouds: Phaser.GameObjects.GameObject[];
        if (this.textures.exists('ui_cloud')) {
          // Nuage PixelLab du thème (Noël : nuage boudeur aux yeux rouges), agrandi en pixels nets.
          const img = this.add.image(x, cloudY, 'ui_cloud').setDepth(5).setAlpha(0);
          img.setScale(170 / img.width);
          clouds = [img];
        } else {
          const cloud = this.add.ellipse(x, cloudY, 150, 54, 0x6a6f86).setStrokeStyle(4, 0x000000).setDepth(5).setAlpha(0);
          const cloud2 = this.add.ellipse(x - 30, cloudY - 22, 80, 50, 0x6a6f86).setDepth(5).setAlpha(0);
          clouds = [cloud2, cloud];
        }
        items.push(...clouds);
        this.tweens.add({ targets: clouds, alpha: 1, duration: 300, delay: delay + 500 });
        this.tweens.add({ targets: clouds, x: '+=10', duration: 700, yoyo: true, repeat: -1, delay: delay + 500 });
        for (let k = 0; k < 10; k++) {
          // Pluie : gouttes bleues ; neige : flocons blancs qui tombent plus lentement en dérivant.
          const drop = snow
            ? this.add.rectangle(x - 55 + k * 12, cloudY + 34, 6, 6, 0xffffff).setStrokeStyle(2, 0x9cc4ec).setDepth(5).setAlpha(0)
            : this.add.rectangle(x - 55 + k * 12, cloudY + 30, 4, 14, 0x7fb0ff).setDepth(5).setAlpha(0);
          items.push(drop);
          const fall = snow ? 1300 : 650;
          this.tweens.add({ targets: drop, alpha: { from: 1, to: 0.2 }, y: cloudY + 200, duration: fall, delay: delay + 700 + hash01(k + 31) * fall, repeat: -1 });
          if (snow) this.tweens.add({ targets: drop, x: `+=${hash01(k + 47) < 0.5 ? -12 : 12}`, angle: 90, duration: fall / 2, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: delay + 700 });
        }
      }
    });
    // Égalité d'épisode sans vote : la série continue, le vote est reporté.
    if (draw && postponed && ep) {
      const p = this.add.text(CX, top + cardH + 50, cfg.postponed, textStyle(36, '#ffe14a', { wordWrap: { width: SAFE.centered.w - 40 } })).setOrigin(0.5).setAlpha(0);
      this.tweens.add({ targets: p, alpha: 1, duration: 250, delay: 900 });
      items.push(p);
    }
    return items;
  }

  /**
   * Bulle du perdant sous sa carte, pointe vers lui : « DEMAIN JE REVIENS PLUS FORT ! » ou une variante
   * (staging.reveal.comeback), tirée au sort sur la seed et le héros : la même à chaque lecture du combat.
   */
  private comebackBubble(r: ResultData, name: string, heroX: number, cardBottom: number, delay: number): Phaser.GameObjects.GameObject[] {
    const lines = manifest.staging.reveal.comeback;
    if (!lines.length) return [];
    const line = lines[new Rng(hashSeed(`comeback|${r.params.seed}|${name}`)).int(0, lines.length - 1)];
    const w = 600;
    const x = Math.min(heroX, SAFE.centered.x + SAFE.centered.w - w / 2);
    const tail = 26;
    const text = this.add.text(0, 0, line, { ...textStyle(30, '#1c1826', { align: 'center', lineSpacing: 12, wordWrap: { width: w - 48 } }), strokeThickness: 0 }).setOrigin(0.5);
    const h = Math.max(text.height + 36, 80);
    const y = cardBottom + tail + h / 2 + 4;
    const g = this.add.graphics();
    g.fillStyle(0xffffff).lineStyle(6, 0x000000);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, 22).strokeRoundedRect(-w / 2, -h / 2, w, h, 22);
    // Pointe vers le héros, au-dessus de la bulle (tracée par-dessus le bord pour le couper).
    const tx = heroX - x;
    g.fillTriangle(tx - 20, -h / 2 + 3, tx + 20, -h / 2 + 3, tx + 6, -h / 2 - tail);
    g.lineBetween(tx - 20, -h / 2, tx + 6, -h / 2 - tail).lineBetween(tx + 20, -h / 2, tx + 6, -h / 2 - tail);
    const bubble = this.add.container(x, y, [g, text]).setDepth(6).setScale(0);
    this.tweens.add({ targets: bubble, scale: 1, duration: 320, delay, ease: 'Back.easeOut' });
    this.tweens.add({ targets: bubble, angle: { from: -1.5, to: 1.5 }, duration: 700, yoyo: true, repeat: -1, ease: 'Sine.easeInOut', delay: delay + 320 });
    return [bubble];
  }

  /** Entre le MVP et la carte de vote : « AIDEZ LES VILAINS EN COMMENTAIRE » (camp du perdant) seul, dans son cadre. */
  private giftsTitle(team: TeamId): Phaser.GameObjects.GameObject[] {
    const y = 700;
    const text = this.add.text(CX, y, fill(manifest.staging.reveal.giftsTitle, { team: TEAM_COLORS[team].label }), textStyle(64, '#ffe14a', { align: 'center', lineSpacing: 18 })).setOrigin(0.5).setScale(0.4).setAlpha(0);
    // Titre plus large que la bande (« AIDEZ LES VILAINS ») : réduit pour tenir dans le cadre.
    const fit = Math.min(1, (SAFE.centered.w - 2 * FRAME_INSET.x - 40) / text.width);
    const items = [...this.plaque(y, text.height * fit + 140), text];
    if (!hasGoldFrame(this) && manifest.staging.reveal.textBacking) items.unshift(this.backing(CX, y, SAFE.centered.w, text.height + 100));
    this.tweens.add({ targets: text, alpha: 1, scale: fit, duration: 350, ease: 'Back.easeOut' });
    return items;
  }

  /**
   * Carte de vote, d'après le croquis de Clément (29/11/2026), toute dans la zone sûre :
   *   y 250 - 620   à gauche le texte (jour, nom du bénéficiaire, « recevra le prochain cadeau »),
   *                 à droite son portrait en grand, dans un cadre orné de houx ;
   *   y 640 - 1040  trois cartes : numéro dans le coin haut droit, cadeau qui s'ouvre sur l'option, son nom en bas ;
   *   y 1060 - 1240 dans un cadre pain d'épice, l'appel au vote (« VOTEZ POUR L'AMÉLIORATION DE … ! ») et sa bulle, une fois le dernier cadeau ouvert.
   */
  private voteCard(vote: Vote, r0: ResultData): void {
    const cfg = manifest.staging.reveal;
    const band = SAFE.centered;
    const head: Phaser.GameObjects.GameObject[] = [];

    // En-tête : bloc texte à gauche, portrait à droite, même hauteur.
    const headTop = 250;
    const headH = 370;
    const gap = 16;
    const portraitW = 330;
    const textW = band.w - portraitW - gap;
    const textX = band.x + textW / 2;
    const portraitX = band.x + textW + gap + portraitW / 2;
    const headY = headTop + headH / 2;
    const textFrame = goldFrame(this, textX, headY, textW, headH);
    const portraitFrame = goldFrame(this, portraitX, headY, portraitW, headH);
    if (textFrame && portraitFrame) head.push(textFrame.setDepth(-1), portraitFrame.setDepth(-1));
    else if (cfg.textBacking) head.push(this.backing(textX, headY, textW, headH), this.backing(portraitX, headY, portraitW, headH));
    // Lignes de texte alignées à gauche, de la plus courte à la plus longue comme sur le croquis.
    const left = band.x + FRAME_INSET.x + 18;
    const lineW = textW - 2 * FRAME_INSET.x - 36;
    const ep = r0.params.episode;
    const lines: Phaser.GameObjects.Text[] = [];
    if (ep) lines.push(this.add.text(left, 0, fill(cfg.episode, { n: ep.number }), textStyle(26, '#d8d0e8', { align: 'left' })));
    // Un mot par ligne (« MARCEL / L'ENCLUME »), réduit s'il déborde.
    lines.push(this.fitWidth(this.add.text(left, 0, vote.recipient.toUpperCase().replace(/ /g, '\n'), textStyle(46, TEAM_COLORS[vote.team].main, { align: 'left', lineSpacing: 12 })), lineW));
    lines.push(this.add.text(left, 0, fill(cfg.voteFor, { hero: vote.recipient.toUpperCase() }), textStyle(24, '#ffffff', { align: 'left', lineSpacing: 10, wordWrap: { width: lineW } })));
    const spacing = 26;
    const total = lines.reduce((sum, t) => sum + t.displayHeight, 0) + spacing * (lines.length - 1);
    let ly = headY - total / 2;
    for (const t of lines) {
      t.setOrigin(0, 0).setY(ly);
      ly += t.displayHeight + spacing;
    }
    head.push(...lines);
    if (this.textures.exists(vote.portrait)) {
      const portrait = this.add.sprite(portraitX, headY + 10, vote.portrait, 0);
      fitIcon(portrait, Math.min(250, portraitW - 2 * FRAME_INSET.x - 20));
      head.push(portrait);
      // Pose de fin de la sheet (vue de face), comme sur la carte « LE PIRE » : il boude en attendant son cadeau.
      const pose = `${vote.portrait}_sulk_0`;
      if (this.anims.exists(pose)) this.time.delayedCall(400, () => portrait.play(pose));
    }
    if (this.textures.exists('ui_holly')) {
      // Houx aux deux coins hauts du cadre du portrait, en miroir.
      for (const side of [-1, 1]) {
        const holly = this.add.image(portraitX + side * (portraitW / 2 - 24), headTop + 22, 'ui_holly').setScale(2).setFlipX(side < 0).setDepth(1);
        head.push(holly);
      }
    }
    head.forEach((o) => (o as unknown as Phaser.GameObjects.Components.Alpha).setAlpha(0));
    this.tweens.add({ targets: head, alpha: 1, duration: 250, delay: this.tweens.stagger(60, { start: 100 }) });

    // Appel au vote, sous les cartes, dans le même cadre pain d'épice, avec sa bulle de commentaire à gauche.
    const callY = 1150;
    const bubbleSize = this.textures.exists('ui_bubble') ? 84 : 0;
    const callW = band.w - 2 * FRAME_INSET.x - 24 - bubbleSize - (bubbleSize ? 16 : 0);
    const call = this.add.text(0, callY, fill(cfg.voteCall, { hero: vote.recipient.toUpperCase().replace(/ /g, '\u00a0') }), textStyle(26, '#ffe14a', { wordWrap: { width: callW - 20 }, lineSpacing: 14, align: 'center' })).setOrigin(0.5);
    this.fitWidth(call, callW - 20);
    const groupW = bubbleSize + (bubbleSize ? 16 : 0) + call.displayWidth;
    call.setX(CX - groupW / 2 + groupW - call.displayWidth / 2);
    const callItems: Phaser.GameObjects.GameObject[] = [call];
    if (bubbleSize) {
      const bubble = this.add.image(CX - groupW / 2 + bubbleSize / 2, callY, 'ui_bubble');
      fitIcon(bubble, bubbleSize);
      callItems.push(bubble);
      this.tweens.add({ targets: bubble, y: callY - 8, duration: 420, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    }
    const callH = Math.max(call.displayHeight, bubbleSize) + 2 * FRAME_INSET.y + 24;
    const callFrame = goldFrame(this, CX, callY, band.w, callH);
    if (callFrame) callItems.unshift(callFrame.setDepth(-1));
    else if (cfg.textBacking) callItems.unshift(this.backing(CX, callY, band.w, call.height + 26));
    const gifts = cfg.style === 'gifts';
    callItems.forEach((o) => (o as unknown as Phaser.GameObjects.Components.Alpha).setAlpha(gifts ? 0 : 1));
    if (gifts) call.setScale(0.4);
    let lastStop = 0;

    // Trois cartes : numéro dans le coin haut droit, cadeau au centre, nom du cadeau en bas, dans la même boîte.
    const reel = accessoryReel(this);
    const n = vote.options.length;
    const cardGap = 12;
    const cardW = (band.w - cardGap * (n - 1)) / n;
    const top = 640;
    const cardH = 400;
    const inner = cardW - 2 * FRAME_INSET.x;
    vote.options.forEach((o, i) => {
      const x = band.x + cardW / 2 + i * (cardW + cardGap);
      const y = top + cardH / 2;
      const card = this.add.container(x, y).setScale(0);
      card.add(goldFrame(this, 0, 0, cardW, cardH) ?? this.add.rectangle(0, 0, cardW, cardH, 0x3d3555).setStrokeStyle(6, 0x000000));
      card.add(this.add.text(cardW / 2 - FRAME_INSET.x - 8, -cardH / 2 + FRAME_INSET.y + 4, String(i + 1), textStyle(64, '#ffe14a')).setOrigin(1, 0));
      const delay = 200 + i * 150;
      this.tweens.add({ targets: card, scale: 1, duration: 320, delay, ease: 'Back.easeOut' });

      // Nom du cadeau en bas de la carte : retour à la ligne entre les mots, réduit s'il déborde de sa zone.
      const labelZone = 84;
      const label = this.add.text(0, cardH / 2 - FRAME_INSET.y - labelZone / 2 - 4, breakLong(o.label, Math.floor((inner - 12) / 20)), textStyle(20, '#ffffff', { lineSpacing: 8, align: 'center', wordWrap: { width: inner - 12 } })).setOrigin(0.5);
      this.fitWidth(label, inner - 12);
      if (label.displayHeight > labelZone) label.setScale(Math.min(label.scaleX, labelZone / label.height));
      card.add(label);

      const target = accessoryTexture(this, o.visual);
      if (!target) return;
      // Cadeaux (thème) : ils s'ouvrent l'un après l'autre, chacun sur l'option de sa carte ; sinon rouleau.
      const id = r0.params.data.equipment.find((e) => e.visual === o.visual)?.id;
      const rarity = (id && cfg.rarity[id]) || 'common';
      const r = revealOption(this, { x, y: y - 34, size: Math.min(170, inner - 10), depth: 1, pool: reel, target, delay: gifts ? 600 + i * 750 : delay + 200, spins: 6 + i * 2, firstStep: 35, stepGrowth: 7, offset: i * 2, rarity });
      lastStop = Math.max(lastStop, r.stopsAt);
      r.container.setScale(0);
      this.tweens.add({ targets: r.container, scale: 1, duration: 320, delay, ease: 'Back.easeOut' });
      this.time.delayedCall(r.stopsAt, () => this.tweens.add({ targets: card, scale: { from: 1.08, to: 1 }, duration: 180, ease: 'Back.easeOut' }));
    });
    if (gifts) {
      const at = (lastStop || 600 + (n - 1) * 750 + 500) + 500;
      this.tweens.add({ targets: callItems, alpha: 1, duration: 200, delay: at });
      this.tweens.add({ targets: call, scale: 1, duration: 300, ease: 'Back.easeOut', delay: at });
    }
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
        openCurtain(this, 0, LOOP_OPEN_MS, { title: null, portrait });
        closed.parts.forEach((p) => p.destroy());
      },
      { title: null, portrait },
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
