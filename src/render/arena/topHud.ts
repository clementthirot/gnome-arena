// Interface permanente en haut de l'arène (charte, brief du 29/11) : jauge de rapport de force horizontale sous le
// compteur de la série, vilains à gauche, lutins à droite, effectifs à chaque bout ; le bandeau d'annonce juste dessous.
import Phaser from 'phaser';
import { Announcer } from '../announcer';
import { CHARTE } from '../charte';
import { manifest } from '../manifest';
import { TEAM_COLORS, TEXT, textStyle } from '../text';
import type { ArenaScene } from '../scenes/ArenaScene';

/** Jauge de rapport de force horizontale, en haut, juste sous l'en-tête des réseaux (charte). */
const BALANCE = CHARTE.gauge;
/** Gain de la jauge : part affichée = 0,5 + 0,5 × tanh(AMP × écart relatif des PV). */
const AMP = 4;
/** Seuils du chevron d'avantage (écart de la part affichée à 0,5). */
const LEAD_ON = 0.06;
const LEAD_OFF = 0.03;

/** Rayures diagonales en deux couleurs, raccordées verticalement (tuile de la barre sucre d'orge). */
function stripeCanvas(height: number, period: number, [a, b]: [string, string]): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = period;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < period; x++) {
      ctx.fillStyle = (x + y) % period < period / 2 ? a : b;
      ctx.fillRect(x, y, 1, 1);
    }
  return canvas;
}

export class TopHud {
  readonly announcer: Announcer;
  /** Barre de rapport de force : part des gnomes affichée (lissée), éclat de la jonction. */
  private readonly bar: Phaser.GameObjects.Graphics;
  private shown = 0.5;
  /** Secousse de la jonction (gros coups), 0 à 1. */
  kick = 0;
  /** Éclat de toute la jauge (héros K.O.), 0 à 1. */
  flash = 0;
  /** Rayures sucre d'orge du thème (staging.balance.stripes) : une bande par camp, et leur défilement. */
  private readonly stripes?: Record<'gnomes' | 'goblins', Phaser.GameObjects.TileSprite>;
  private scroll = 0;
  /** Camp qui a l'avantage (chevron et effectif grossi), undefined si c'est serré. */
  leader?: 'gnomes' | 'goblins';
  private readonly texts: { left: Phaser.GameObjects.Text; right: Phaser.GameObjects.Text; clock: Phaser.GameObjects.Text };

  /** Dernières valeurs affichées : le texte n'est refait que s'il change. */
  private last: { gnomes: number; goblins: number; clock: number; paused: boolean; leader?: 'gnomes' | 'goblins' } = { gnomes: -1, goblins: -1, clock: -1, paused: false };

  constructor(private readonly s: ArenaScene) {
    this.bar = s.add.graphics().setDepth(9902);
    const stripes = manifest.staging.balance.stripes;
    if (stripes) {
      const make = (team: 'gnomes' | 'goblins') => {
        const key = `balance_stripes_h_${team}`;
        if (!s.textures.exists(key)) s.textures.addCanvas(key, stripeCanvas(BALANCE.h, manifest.staging.balance.period, stripes[team]));
        return s.add.tileSprite(BALANCE.x, BALANCE.y, 1, BALANCE.h, key).setOrigin(0).setDepth(9901);
      };
      this.stripes = { goblins: make('goblins'), gnomes: make('gnomes') };
    }
    const cy = BALANCE.y + BALANCE.h / 2;
    this.texts = {
      // Vilains à gauche de la jauge, lutins à droite.
      right: s.add.text(BALANCE.x - 14, cy, '', textStyle(TEXT.M + 6, TEAM_COLORS.goblins.main)).setOrigin(1, 0.5).setDepth(9903),
      left: s.add.text(BALANCE.x + BALANCE.w + 14, cy, '', textStyle(TEXT.M + 6, TEAM_COLORS.gnomes.main)).setOrigin(0, 0.5).setDepth(9903),
      // Chrono discret, sous le bout gauche de la jauge ; absent de la vidéo enregistrée (il n'apporte rien).
      clock: s.add.text(BALANCE.x - 16, cy + 30, '', textStyle(TEXT.XS, '#ffffff')).setOrigin(1, 0).setDepth(9903).setAlpha(0.7).setVisible(!s.params.record),
    };
    this.announcer = new Announcer(s, { x: s.scale.width / 2, y: CHARTE.banner.y, w: CHARTE.banner.w, h: CHARTE.banner.h, depth: 9960 }, CHARTE.banner, (text) => {
      // Le héros dont le nom figure dans l'annonce (le plus long d'abord : « Gros Glaçon » avant « Glaçon »).
      const lower = text.toLowerCase();
      const hero = s.battle.units
        .filter((u) => u.hero && lower.includes(u.hero.name.toLowerCase()))
        .sort((a, b) => b.hero!.name.length - a.hero!.name.length)[0];
      const view = hero && s.views[hero.index];
      return view ? { texture: view.sprite.texture.key, frame: 0 } : undefined;
    });
    // La seed n'a rien à faire dans la vidéo : seulement hors enregistrement, dans la zone basse.
    if (!s.params.record) {
      s.add
        .text(s.scale.width / 2, s.scale.height - 20, `seed ${s.params.seed}`, textStyle(18, '#d8d0e8'))
        .setOrigin(0.5, 1)
        .setDepth(9901)
        .setAlpha(0.8);
    }
  }

  /** Lissage, défilement des rayures, secousse et éclat : avancés au rythme des ticks (rien ne dépend du framerate). */
  tick(dt: number): void {
    const battle = this.s.battle;
    const sg = battle.strength('gnomes');
    const sb = battle.strength('goblins');
    // Les combats sont serrés : la part brute des PV ne bouge que de quelques pixels avant la fin (game design du
    // 01/12/2026). L'écart relatif est amplifié (tanh, gain AMP) pour que l'avantage se lise dès le premier tiers.
    const d = sg + sb > 0 ? (sg - sb) / (sg + sb) : 0;
    const target = 0.5 + 0.5 * Math.tanh(AMP * d);
    const step = (target - this.shown) * Math.min(1, dt * 1.5);
    this.shown += step;
    // Les rayures défilent vers le camp qui gagne du terrain (la jonction monte quand les gnomes gagnent).
    const bal = manifest.staging.balance;
    this.scroll += dt * bal.idle * (target >= 0.5 ? 1 : -1) + step * bal.push;
    // Chevron d'avantage, avec hystérésis : il ne bascule qu'au-delà de LEAD_ON, ne disparaît qu'en deçà de LEAD_OFF.
    const lead = this.shown - 0.5;
    if (Math.abs(lead) > LEAD_ON) this.leader = lead > 0 ? 'gnomes' : 'goblins';
    else if (Math.abs(lead) < LEAD_OFF) this.leader = undefined;
    this.kick = Math.max(0, this.kick - dt * 3);
    this.flash = Math.max(0, this.flash - dt * 2.5);
  }

  /** Effectifs et chrono (à chaque image ; le texte n'est refait que s'il change). */
  update(): void {
    let gnomes = 0;
    let goblins = 0;
    for (const u of this.s.battle.units) {
      if (u.state === 'dead') continue;
      if (u.team === 'gnomes') gnomes++;
      else if (u.team === 'goblins') goblins++;
    }
    const last = this.last;
    if (gnomes !== last.gnomes) this.texts.left.setText(`${(last.gnomes = gnomes)}`);
    if (goblins !== last.goblins) this.texts.right.setText(`${(last.goblins = goblins)}`);
    // L'effectif du camp en tête passe à la taille au-dessus (grille de la police respectée).
    if (this.leader !== last.leader) {
      last.leader = this.leader;
      this.texts.left.setStyle(textStyle(this.leader === 'gnomes' ? TEXT.L + 6 : TEXT.M + 6, TEAM_COLORS.gnomes.main));
      this.texts.right.setStyle(textStyle(this.leader === 'goblins' ? TEXT.L + 6 : TEXT.M + 6, TEAM_COLORS.goblins.main));
    }
    const t = Math.floor(this.s.battle.time);
    const paused = this.s.paused;
    if (t !== last.clock || paused !== last.paused) {
      last.clock = t;
      last.paused = paused;
      this.texts.clock.setText(`${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}${paused ? ' II' : ''}`);
    }
  }

  /**
   * Une seule barre partagée entre les deux camps, selon les PV restants (la mesure de la victoire aux points) :
   * vilains à gauche, lutins à droite. La jonction tremble sur les gros coups et flashe quand un héros tombe.
   */
  draw(): void {
    const g = this.bar;
    // Jauge en place dès la première image, scénette comprise (audit : plus d'apparition par étapes).
    const { x, y, w: bw, h: bh } = BALANCE;
    // La jonction tremble sur les gros coups (oscillation en temps de combat, pas de tirage).
    const jitter = Math.sin(this.s.battle.time * 97) * 14 * this.kick;
    // Vilains à gauche (leur part : 1 - shown), lutins à droite.
    const split = Math.round(Phaser.Math.Clamp(x + bw * (1 - this.shown) + jitter, x, x + bw));
    g.clear();
    const stripes = this.stripes;
    // Contour noir unique (charte) ; les rayures passent dedans.
    g.fillStyle(0x000000, 1).fillRect(x - 5, y - 5, bw + 10, 5).fillRect(x - 5, y + bh, bw + 10, 5).fillRect(x - 5, y, 5, bh).fillRect(x + bw, y, 5, bh);
    if (stripes) {
      stripes.goblins.setPosition(x, y).setSize(Math.max(1, split - x), bh).setVisible(split > x);
      stripes.gnomes.setPosition(split, y).setSize(Math.max(1, x + bw - split), bh).setVisible(x + bw > split);
      stripes.goblins.tilePositionX = this.scroll;
      stripes.gnomes.tilePositionX = this.scroll + (split - x);
    } else {
      g.fillStyle(TEAM_COLORS.goblins.bar, 1).fillRect(x, y, split - x, bh);
      g.fillStyle(TEAM_COLORS.gnomes.bar, 1).fillRect(split, y, x + bw - split, bh);
    }
    // Reflet en haut, jonction qui brille sur les gros coups (et flashe quand un héros tombe).
    g.fillStyle(0xffffff, 0.25).fillRect(x, y, bw, 6);
    const glow = 0.6 + 0.4 * this.kick;
    g.fillStyle(0xffffff, glow).fillRect(split - 3, y - 8, 6, bh + 16);
    // Chevron blanc à la jonction, pointé vers le camp qui recule (il pousse la jonction).
    if (this.leader) {
      const dir = this.leader === 'gnomes' ? -1 : 1;
      const cy = y + bh / 2;
      const tip = split + dir * 26;
      g.fillStyle(0x000000, 1).fillTriangle(tip + dir * 6, cy, split - dir * 4, cy - 26, split - dir * 4, cy + 26);
      g.fillStyle(0xffffff, 1).fillTriangle(tip, cy, split, cy - 18, split, cy + 18);
    }
    if (this.flash > 0) {
      g.fillStyle(0xffffff, this.flash * 0.7).fillRect(x, y, bw, bh);
      g.fillStyle(0xffe14a, this.flash).fillRect(split - 6, y - 12, 12, bh + 24);
    }
  }
}
