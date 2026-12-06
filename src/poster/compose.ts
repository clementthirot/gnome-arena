// Affiche des vidéos courtes (affiche.html) : image de couverture verticale 1080 × 1920 composée comme une affiche de
// cinéma. Le héros du pouvoir du jour en vedette (sheet « giga » de boss_tailles, de face), ses deux coéquipiers en
// retrait de chaque côté, le camp adverse qui plane en ombre menaçante au-dessus, l'accroche en grosse légende en haut,
// le nom du héros sur une étiquette et le « LUTINS VS VILAINS » en bas, à la façon d'un bloc de générique.
// Dessin en Canvas 2D (pas de Phaser) : la même fonction sert à la page et au rendu automatique (npm run render).
// Tout ce qui informe tient dans le recadrage 3:4 des grilles de profil (TikTok, Instagram : 1080 × 1440 au centre).
import { CHARTE } from '../render/charte';
import { recolorPixels, type RecolorRule } from '../render/recolor';

export const W = 1080;
export const H = 1920;
/** Recadrage 3:4 centré des grilles de profil : rien d'important au-dessus ni en dessous. */
export const GRID_CROP = { top: (H - (W * 4) / 3) / 2, bottom: H - (H - (W * 4) / 3) / 2 };

const DIRS = ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west'] as const;
type Dir = (typeof DIRS)[number];

const BASE = 'sprites/themes/noel/';
/** Sheet giga de chaque héros (boss_tailles), et recoloration éventuelle (le Grunch part du gobelin vert, comme en jeu). */
const GIGA: Record<string, { file: string; recolor?: RecolorRule[] }> = {
  carl: { file: 'chad' },
  triple_t: { file: 'triple_t' },
  dj_grelot: { file: 'dj' },
  patate: { file: 'patate' },
  glacon: { file: 'glacon' },
  gobbo: {
    file: 'grunch',
    recolor: [
      { hue: [60, 170], to: 285, sat: 0.55, light: 0.9 },
      { hue: [330, 30], to: 190, sat: 0.5, light: 0.7 },
    ],
  },
};
export const POSTER_HEROES = Object.keys(GIGA);

export interface PosterHero {
  id: string;
  team: 'gnomes' | 'goblins';
}

export interface PosterSpec {
  /** Héros en vedette (pouvoir du jour) ; absent : le premier lutin, sans étiquette de pouvoir. */
  star?: string;
  heroes: PosterHero[];
  /** Petite ligne du haut (« L'ARÈNE DE L'AVENT · JOUR 4 »). */
  tagline: string;
  /** Accroche ; *texte* en jaune. Retours à la ligne permis. */
  hook: string;
  /** Étiquette sous la vedette : nom, puis pouvoir. */
  plate?: { name: string; power?: string };
  teams: { gnomes: { label: string; color: string }; goblins: { label: string; color: string } };
  /** Jour en grand, et manche (« MANCHE 3/5 ») dessous quand l'affiche vise une manche. */
  day?: number;
  round?: string;
  /** Score de la série avant la manche (jamais le vainqueur) ; panneau du jeu, vilains à gauche. */
  score?: { gnomes: number; goblins: number; decisive?: boolean };
  /** Ligne du bas (appel au vote). */
  footer: string;
  /** Repères : recadrage 3:4 et zone sûre des vidéos. */
  guides?: boolean;
  /** Graine des flocons. */
  seed?: number;
}

interface Sheet {
  img: CanvasImageSource;
  fw: number;
  fh: number;
  body: number;
}

const images = new Map<string, Promise<HTMLImageElement>>();
function loadImage(url: string): Promise<HTMLImageElement> {
  let p = images.get(url);
  if (!p) {
    p = new Promise((ok, ko) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => ko(new Error(`image introuvable : ${url}`));
      img.src = url;
    });
    images.set(url, p);
  }
  return p;
}

const sheets = new Map<string, Promise<Sheet>>();
function loadSheet(url: string, recolor?: RecolorRule[]): Promise<Sheet> {
  const key = url + (recolor ? '#recolor' : '');
  let p = sheets.get(key);
  if (!p) {
    p = (async () => {
      const [img, meta] = await Promise.all([loadImage(`${url}.png`), fetch(`${url}.directions.json`).then((r) => r.json() as Promise<{ frameWidth: number; frameHeight: number; bodyHeight?: number }>)]);
      let src: CanvasImageSource = img;
      if (recolor) {
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height);
        recolorPixels(d.data, recolor);
        g.putImageData(d, 0, 0);
        src = c;
      }
      return { img: src, fw: meta.frameWidth, fh: meta.frameHeight, body: meta.bodyHeight ?? meta.frameHeight };
    })();
    sheets.set(key, p);
  }
  return p;
}

/** Une image de la sheet (ligne = direction, colonne 0 = pose fixe), recadrée sur ses pixels opaques. */
function frameCanvas(s: Sheet, dir: Dir, col = 0): HTMLCanvasElement {
  const row = DIRS.indexOf(dir);
  const c = document.createElement('canvas');
  c.width = s.fw;
  c.height = s.fh;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(s.img, col * s.fw, row * s.fh, s.fw, s.fh, 0, 0, s.fw, s.fh);
  const d = g.getImageData(0, 0, s.fw, s.fh).data;
  let x0 = s.fw, y0 = s.fh, x1 = -1, y1 = -1;
  for (let y = 0; y < s.fh; y++)
    for (let x = 0; x < s.fw; x++)
      if (d[(y * s.fw + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return c;
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(c, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

/** Agrandit une image en pixels nets (échelle entière). */
function scaled(src: HTMLCanvasElement, k: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width * k;
  c.height = src.height * k;
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = false;
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** Copie unie (silhouette) d'une image. */
function silhouette(src: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const g = c.getContext('2d')!;
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

interface Figure {
  id: string;
  team: 'gnomes' | 'goblins';
  dir: Dir;
  /** Hauteur visée de la silhouette (px) : l'échelle entière la plus proche. */
  height: number;
  /** Centre horizontal et pieds. */
  x: number;
  feet: number;
  /** 0 : en pleine lumière ; 1 : ombre (camp adverse qui plane). */
  shade: number;
  glow: number;
  /** Fondu vers le bas (part de la hauteur gardée nette). */
  fade?: number;
}

async function drawFigure(ctx: CanvasRenderingContext2D, f: Figure, color: string): Promise<{ top: number; bottom: number }> {
  const giga = GIGA[f.id];
  if (!giga) return { top: f.feet, bottom: f.feet };
  const sheet = await loadSheet(BASE + 'boss_tailles/' + giga.file + '_giga', giga.recolor);
  const frame = frameCanvas(sheet, f.dir);
  const k = Math.max(1, Math.round(f.height / sheet.body));
  const img = scaled(frame, k);
  if (f.shade > 0) {
    const g = img.getContext('2d')!;
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = rgba(CHARTE.palette.ink, f.shade);
    g.fillRect(0, 0, img.width, img.height);
  }
  if (f.fade !== undefined) {
    const g = img.getContext('2d')!;
    g.globalCompositeOperation = 'destination-in';
    const grad = g.createLinearGradient(0, 0, 0, img.height);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(f.fade, 'rgba(0,0,0,1)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, img.width, img.height);
  }
  const x = Math.round(f.x - img.width / 2);
  const y = Math.round(f.feet - img.height);
  // Halo du camp : silhouette floue derrière le personnage (contre-jour de cinéma).
  if (f.glow > 0) {
    const sil = silhouette(img, color);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = f.glow;
    ctx.filter = `blur(${Math.round(img.height / 22)}px)`;
    ctx.drawImage(sil, x, y);
    ctx.filter = `blur(${Math.round(img.height / 70)}px)`;
    ctx.drawImage(sil, x, y);
    ctx.restore();
  }
  ctx.drawImage(img, x, y);
  return { top: y, bottom: f.feet };
}

/** Coupe l'accroche en lignes de mots colorés (*…* en accent), à la largeur donnée. */
interface Word {
  text: string;
  accent: boolean;
}
function words(hook: string): Word[][] {
  const paragraphs = hook.split('\n');
  let accent = false;
  return paragraphs.map((p) => {
    const out: Word[] = [];
    for (const raw of p.split(/\s+/).filter(Boolean)) {
      // Un mot peut ouvrir et/ou fermer l'accent ; on découpe aux astérisques.
      let cur = '';
      let curAccent = accent;
      const parts: Word[] = [];
      for (const ch of raw) {
        if (ch === '*') {
          if (cur) parts.push({ text: cur, accent: curAccent });
          cur = '';
          accent = !accent;
          curAccent = accent;
        } else cur += ch;
      }
      if (cur) parts.push({ text: cur, accent: curAccent });
      if (parts.length) out.push({ text: parts.map((x) => x.text).join(''), accent: parts.some((x) => x.accent) });
    }
    return out;
  });
}

function layoutHook(ctx: CanvasRenderingContext2D, hook: string, size: number, maxWidth: number): Word[][] {
  ctx.font = `700 ${size}px ${CHARTE.font.css}`;
  const space = ctx.measureText(' ').width;
  const lines: Word[][] = [];
  for (const para of words(hook)) {
    let line: Word[] = [];
    let width = 0;
    for (const w of para) {
      const ww = ctx.measureText(w.text).width;
      if (line.length && width + space + ww > maxWidth) {
        lines.push(line);
        line = [];
        width = 0;
      }
      width += (line.length ? space : 0) + ww;
      line.push(w);
    }
    if (line.length) lines.push(line);
  }
  return lines;
}

/** Texte contouré noir d'un pixel de police (1/11 de la taille), ombre portée encre. */
function outlined(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, weight = 700) {
  ctx.font = `${weight} ${size}px ${CHARTE.font.css}`;
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  const px = size / CHARTE.font.grid;
  ctx.fillStyle = CHARTE.palette.ink;
  ctx.strokeStyle = CHARTE.palette.ink;
  ctx.lineWidth = 2 * px;
  ctx.strokeText(text, x + px, y + px * 1.5);
  ctx.fillText(text, x + px, y + px * 1.5);
  ctx.strokeStyle = CHARTE.outline.color;
  ctx.lineWidth = 2 * px;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

/**
 * Accroche : chaque ligne voulue (retours à la ligne du texte) a sa propre taille (multiple de 11). L'amorce, sans accent,
 * tient d'un seul tenant et plafonne à 110 px ; la ligne choc (*en jaune*) prend la plus grande taille qui la fait tenir
 * sur une ligne dès 110 px, sinon sur deux. Le tout ramené sous 380 px de haut.
 */
function drawHook(ctx: CanvasRenderingContext2D, hook: string, top: number): number {
  const maxWidth = W - 100;
  const paras = hook.split('\n').filter((p) => p.trim());
  // Ligne d'amorce (sans accent) plus petite et d'un seul tenant ; ligne choc (en jaune) la plus grande possible.
  const pick = (p: string, capAll: number) => {
    const punch = p.includes('*');
    const cap = punch ? capAll : Math.min(capAll, 110);
    const single = punch ? 110 : 55;
    let fallback: { size: number; lines: Word[][] } | undefined;
    for (let k = cap; k >= 55; k -= 11) {
      const lines = layoutHook(ctx, p, k, maxWidth);
      if (lines.length === 1 && k >= single) return { size: k, lines };
      if (!fallback && lines.length <= 2) fallback = { size: k, lines };
    }
    return fallback ?? { size: 55, lines: layoutHook(ctx, p, 55, maxWidth) };
  };
  let cap = 165;
  let blocks = paras.map((p) => pick(p, cap));
  const height = () => blocks.reduce((h, b) => h + b.lines.length * b.size * 1.08, 0);
  while (height() > 380 && cap > 66) {
    cap -= 11;
    blocks = paras.map((p) => pick(p, cap));
  }
  let y = top;
  for (const { size, lines } of blocks) {
    ctx.font = `700 ${size}px ${CHARTE.font.css}`;
    const space = ctx.measureText(' ').width;
    for (const line of lines) {
      y += size;
      const widths = line.map((w) => ctx.measureText(w.text).width);
      const total = widths.reduce((acc, v) => acc + v, 0) + space * (line.length - 1);
      let x = (W - total) / 2;
      line.forEach((w, i) => {
        outlined(ctx, w.text, x, y, size, w.accent ? CHARTE.palette.accent : CHARTE.palette.text);
        x += widths[i] + space;
      });
      y += size * 0.08;
    }
  }
  return y;
}

function centered(ctx: CanvasRenderingContext2D, text: string, y: number, size: number, color: string, weight = 700) {
  ctx.font = `${weight} ${size}px ${CHARTE.font.css}`;
  outlined(ctx, text, (W - ctx.measureText(text).width) / 2, y, size, color, weight);
}

/** Étiquette de la charte : aplat du thème, contour noir, texte contouré (nom en accent, pouvoir en blanc). */
function plate(ctx: CanvasRenderingContext2D, name: string, power: string | undefined, cy: number) {
  const size = 55;
  const small = 44;
  ctx.font = `700 ${size}px ${CHARTE.font.css}`;
  const wName = ctx.measureText(name).width;
  ctx.font = `700 ${small}px ${CHARTE.font.css}`;
  const sep = power ? '  ·  ' : '';
  const wPower = power ? ctx.measureText(sep + power).width : 0;
  const w = Math.round(wName + wPower + 64);
  const h = 84;
  const x = Math.round((W - w) / 2);
  const y = Math.round(cy - h / 2);
  ctx.fillStyle = '#000000';
  ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
  ctx.fillStyle = '#4a2a1c';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(x, y, w, 6);
  const base = y + h / 2 + size * 0.36;
  outlined(ctx, name, x + 32, base, size, CHARTE.palette.accent);
  if (power) outlined(ctx, sep + power, x + 32 + wName, base - 2, small, CHARTE.palette.text);
}

/**
 * Panneau de score du jeu (src/render/arena/roundBoard.ts, CHARTE.board) : plaque de bois clouée, deux chiffres dans la
 * couleur de chaque camp, vilains à gauche comme la jauge, liseré rouge en match décisif. Agrandi (k) pour l'affiche.
 */
function scoreBoard(ctx: CanvasRenderingContext2D, score: NonNullable<PosterSpec['score']>, teams: PosterSpec['teams'], cx: number, cy: number, k: number) {
  const w = Math.round(CHARTE.board.w * k);
  const h = Math.round(CHARTE.board.h * k);
  const size = Math.round((CHARTE.board.size * k) / 11) * 11;
  const x = Math.round(cx - w / 2);
  const y = Math.round(cy - h / 2);
  ctx.fillStyle = '#000000';
  ctx.fillRect(x - 6, y - 6, w + 12, h + 12);
  ctx.fillStyle = score.decisive ? CHARTE.palette.bad : '#000000';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#4a2a1c';
  ctx.fillRect(x + 5, y + 5, w - 10, h - 10);
  const n = Math.round(16 * k * 0.8);
  for (const nx of [x + n * 1.3, x + w - n * 1.3]) {
    ctx.fillStyle = '#000000';
    ctx.fillRect(nx - n / 2, y + n * 0.6, n, n);
    ctx.fillStyle = CHARTE.palette.accent;
    ctx.fillRect(nx - n / 2 + 3, y + n * 0.6 + 3, n - 6, n - 6);
  }
  const base = cy + size * 0.36;
  const off = w / 2 - 62 * k;
  const digit = (text: string, cx: number, color: string, sz = size) => {
    ctx.font = `700 ${sz}px ${CHARTE.font.css}`;
    outlined(ctx, text, cx - ctx.measureText(text).width / 2, base, sz, color);
  };
  digit(String(score.goblins), cx - off, teams.goblins.color);
  digit('–', cx, CHARTE.palette.text, Math.round((size * 0.8) / 11) * 11);
  digit(String(score.gnomes), cx + off, teams.gnomes.color);
}

function drawGuides(ctx: CanvasRenderingContext2D) {
  ctx.save();
  ctx.fillStyle = 'rgba(255,0,80,0.22)';
  ctx.fillRect(0, 0, W, GRID_CROP.top);
  ctx.fillRect(0, GRID_CROP.bottom, W, H - GRID_CROP.bottom);
  ctx.strokeStyle = '#ff2a6a';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 12]);
  ctx.strokeRect(2, GRID_CROP.top, W - 4, GRID_CROP.bottom - GRID_CROP.top);
  ctx.setLineDash([]);
  ctx.font = `700 33px ${CHARTE.font.css}`;
  ctx.fillStyle = '#ffffff';
  ctx.fillText('Hors grille de profil (recadrage 3:4)', 24, GRID_CROP.top - 20);
  ctx.restore();
}

/** Dessine l'affiche entière dans un canvas de 1080 × 1920. */
export async function drawPoster(canvas: HTMLCanvasElement, spec: PosterSpec): Promise<void> {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const rand = rng(spec.seed ?? 25);
  const teamOf = (id: string) => spec.heroes.find((h) => h.id === id)?.team ?? 'gnomes';
  const star = spec.star && GIGA[spec.star] ? spec.star : spec.heroes.find((h) => h.team === 'gnomes')?.id ?? spec.heroes[0]?.id;
  const starTeam = star ? teamOf(star) : 'gnomes';
  const foeTeam = starTeam === 'gnomes' ? 'goblins' : 'gnomes';
  const allies = spec.heroes.filter((h) => h.team === starTeam && h.id !== star).map((h) => h.id);
  const foes = spec.heroes.filter((h) => h.team === foeTeam).map((h) => h.id);
  const starColor = spec.teams[starTeam].color;
  const foeColor = spec.teams[foeTeam].color;

  const [stands, ground, fanG, fanB] = await Promise.all([
    loadImage(BASE + 'arena/stands_gingerbread.png'),
    loadImage(BASE + 'arena/ground_snow.png'),
    loadSheet(BASE + 'fan_gnome'),
    loadSheet(BASE + 'fan_goblin'),
  ]);

  // 1. Fond : nuit d'encre, gradins en pain d'épices tout en haut, plongés dans l'ombre.
  ctx.fillStyle = CHARTE.palette.ink;
  ctx.fillRect(0, 0, W, H);
  const tile = 32 * CHARTE.pixelScale;
  ctx.globalAlpha = 0.55;
  for (let y = 0; y < 1250; y += tile) for (let x = 0; x < W; x += tile) ctx.drawImage(stands, x, y, tile, tile);
  ctx.globalAlpha = 1;
  let grad = ctx.createLinearGradient(0, 0, 0, 1250);
  grad.addColorStop(0, rgba(CHARTE.palette.ink, 0.55));
  grad.addColorStop(0.6, rgba(CHARTE.palette.ink, 0.8));
  grad.addColorStop(1, rgba(CHARTE.palette.ink, 0.95));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, 1250);

  // 2. Lueurs des camps : l'adversaire embrase le ciel, le camp de la vedette monte du sol.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  let rad = ctx.createRadialGradient(540, 760, 40, 540, 760, 760);
  rad.addColorStop(0, rgba(foeColor, 0.42));
  rad.addColorStop(1, rgba(foeColor, 0));
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // 3. Le camp adverse plane au-dessus, en ombre, et nous regarde.
  const foeSlots = [
    { x: 165, feet: 1170, height: 500 },
    { x: 915, feet: 1170, height: 500 },
    { x: 540, feet: 1010, height: 470 },
  ];
  const foeOrder = foes.length === 3 ? [foes[0], foes[2], foes[1]] : foes;
  for (let i = 0; i < foeOrder.length && i < foeSlots.length; i++) {
    const s = foeSlots[i];
    await drawFigure(ctx, { id: foeOrder[i], team: foeTeam, dir: 'south', height: s.height, x: s.x, feet: s.feet, shade: 0.45, glow: 0.7, fade: 0.6 }, foeColor);
  }

  // 4. Brume qui avale leurs pieds, puis le sol de neige qui monte vers nous.
  grad = ctx.createLinearGradient(0, 860, 0, 1230);
  grad.addColorStop(0, rgba(CHARTE.palette.ink, 0));
  grad.addColorStop(1, rgba(CHARTE.palette.ink, 1));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 860, W, 370);
  const gTileW = ground.width * CHARTE.pixelScale;
  const gTileH = ground.height * CHARTE.pixelScale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 1230, W, H - 1230);
  ctx.clip();
  for (let y = 1230; y < H; y += gTileH) for (let x = 0; x < W; x += gTileW) ctx.drawImage(ground, x, y, gTileW, gTileH);
  ctx.restore();
  grad = ctx.createLinearGradient(0, 1230, 0, H);
  grad.addColorStop(0, rgba(CHARTE.palette.ink, 1));
  grad.addColorStop(0.18, rgba(CHARTE.palette.ink, 0.55));
  grad.addColorStop(0.55, rgba(CHARTE.palette.ink, 0.45));
  grad.addColorStop(1, rgba(CHARTE.palette.ink, 0.95));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 1230, W, H - 1230);

  // 5. Projecteur : cône de lumière depuis le haut, flaque claire sous la vedette.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  grad = ctx.createLinearGradient(0, 0, 0, 1500);
  grad.addColorStop(0, 'rgba(255,240,200,0.0)');
  grad.addColorStop(0.45, 'rgba(255,240,200,0.07)');
  grad.addColorStop(1, 'rgba(255,240,200,0.13)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(470, 0);
  ctx.lineTo(610, 0);
  ctx.lineTo(880, 1500);
  ctx.lineTo(200, 1500);
  ctx.closePath();
  ctx.fill();
  rad = ctx.createRadialGradient(540, 1470, 10, 540, 1470, 380);
  rad.addColorStop(0, rgba(starColor, 0.38));
  rad.addColorStop(0.5, 'rgba(255,240,200,0.12)');
  rad.addColorStop(1, 'rgba(255,240,200,0)');
  ctx.fillStyle = rad;
  ctx.save();
  ctx.translate(540, 1470);
  ctx.scale(1, 0.3);
  ctx.translate(-540, -1470);
  ctx.fillRect(0, 1000, W, 940);
  ctx.restore();
  ctx.restore();

  // 6. Les coéquipiers, en retrait de chaque côté, tournés vers la vedette ; puis la vedette, de face.
  const allySlots = [
    { x: 200, dir: 'south-east' as Dir },
    { x: 880, dir: 'south-west' as Dir },
  ];
  // Sans vedette (aucun pouvoir encore) : les trois du camp côte à côte, celui du milieu à peine plus grand.
  const ensemble = !spec.star;
  for (let i = 0; i < allies.length && i < 2; i++) {
    await drawFigure(ctx, { id: allies[i], team: starTeam, dir: allySlots[i].dir, height: ensemble ? 440 : 360, x: allySlots[i].x, feet: 1450, shade: ensemble ? 0 : 0.12, glow: 0.5 }, starColor);
  }
  if (star) await drawFigure(ctx, { id: star, team: starTeam, dir: 'south', height: ensemble ? 500 : 600, x: 540, feet: 1478, shade: 0, glow: ensemble ? 0.5 : 0.75 }, starColor);

  // 7. Le public au premier plan, de dos, en ombre chinoise (hors du recadrage de la grille).
  const fans = [fanG, fanB];
  for (let row = 0; row < 2; row++) {
    for (let i = -1; i < 10; i++) {
      const sheet = fans[(i + row) & 1];
      const frame = frameCanvas(sheet, rand() < 0.5 ? 'north' : rand() < 0.5 ? 'north-east' : 'north-west');
      const img = silhouette(scaled(frame, row ? 7 : 6), CHARTE.palette.ink);
      const x = i * 118 + (row ? 60 : 0) + Math.round(rand() * 30);
      const feet = row ? H + 40 : H - 60;
      ctx.save();
      ctx.globalAlpha = row ? 1 : 0.9;
      ctx.drawImage(img, x, feet - img.height);
      ctx.restore();
    }
  }

  // 8. Neige qui tombe, quelques flocons flous au premier plan.
  ctx.save();
  for (let i = 0; i < 170; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const big = rand() < 0.08;
    const r = big ? 6 + rand() * 6 : 2 + Math.floor(rand() * 3) * 2;
    ctx.globalAlpha = big ? 0.35 : 0.55 + rand() * 0.4;
    ctx.fillStyle = '#ffffff';
    if (big) {
      ctx.filter = 'blur(3px)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.filter = 'none';
    } else ctx.fillRect(Math.round(x), Math.round(y), r, r);
  }
  ctx.restore();

  // 9. Vignette.
  rad = ctx.createRadialGradient(540, 900, 500, 540, 900, 1250);
  rad.addColorStop(0, 'rgba(0,0,0,0)');
  rad.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, W, H);

  // 10. Textes : ligne du haut, accroche, étiquette, générique.
  // Petite ligne du titre, puis sur une même rangée le JOUR en grand (manche dessous) et le panneau de score en grand,
  // comme en ouverture de la vidéo : on s'y retrouve au premier coup d'œil (Clément, 06/12/2026).
  const top = GRID_CROP.top + 22;
  let tagSize = 44;
  for (; tagSize > 33; tagSize -= 11) {
    ctx.font = `700 ${tagSize}px ${CHARTE.font.css}`;
    if (ctx.measureText(spec.tagline).width <= W - 80) break;
  }
  centered(ctx, spec.tagline, top + 40, tagSize, CHARTE.palette.text, 700);
  let hookTop = top + 62;
  if (spec.day !== undefined || spec.score) {
    const rowTop = top + 66;
    const sub = spec.round ? 44 : 0;
    const rowH = 150 + (sub ? sub + 16 : 0);
    const cy = rowTop + 75;
    const k = 1.75;
    const boardW = spec.score ? Math.round(CHARTE.board.w * k) + 12 : 0;
    const dayText = spec.day !== undefined ? `JOUR ${spec.day}` : '';
    let daySize = 154;
    const gap = 44;
    for (; daySize > 88; daySize -= 11) {
      ctx.font = `700 ${daySize}px ${CHARTE.font.css}`;
      if (ctx.measureText(dayText).width + (boardW ? gap + boardW : 0) <= W - 60) break;
    }
    ctx.font = `700 ${daySize}px ${CHARTE.font.css}`;
    const dayW = dayText ? ctx.measureText(dayText).width : 0;
    const total = dayW + (dayW && boardW ? gap : 0) + boardW;
    let x = (W - total) / 2;
    // Le jour, centré sur toute la hauteur de la rangée (manche comprise).
    if (dayText) outlined(ctx, dayText, x, rowTop + rowH / 2 + daySize * 0.36, daySize, CHARTE.palette.accent);
    x += dayW + (dayW ? gap : 0);
    if (spec.score) scoreBoard(ctx, spec.score, spec.teams, x + boardW / 2, cy, k);
    // « MANCHE 3/5 » sous le panneau (ou sous le jour sans panneau).
    if (spec.round) {
      const mx = spec.score ? x + boardW / 2 : W / 2;
      ctx.font = `700 ${sub}px ${CHARTE.font.css}`;
      outlined(ctx, spec.round, mx - ctx.measureText(spec.round).width / 2, rowTop + rowH - 6, sub, CHARTE.palette.text);
    }
    hookTop = rowTop + rowH + 8;
  }
  drawHook(ctx, spec.hook, hookTop);
  if (spec.plate) plate(ctx, spec.plate.name, spec.plate.power, 1528);
  const vsSize = 66;
  ctx.font = `700 ${vsSize}px ${CHARTE.font.css}`;
  const a = spec.teams[starTeam].label;
  const b = spec.teams[foeTeam].label;
  const vs = '  VS  ';
  const wa = ctx.measureText(a).width;
  const wv = ctx.measureText(vs).width;
  const wb = ctx.measureText(b).width;
  let x = (W - wa - wv - wb) / 2;
  const yVs = 1622;
  outlined(ctx, a, x, yVs, vsSize, starColor);
  x += wa;
  outlined(ctx, vs, x, yVs, vsSize, CHARTE.palette.text);
  x += wv;
  outlined(ctx, b, x, yVs, vsSize, foeColor);
  centered(ctx, spec.footer, 1668, 33, CHARTE.palette.accent, 400);

  if (spec.guides) drawGuides(ctx);
}
