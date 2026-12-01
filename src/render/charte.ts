// Charte visuelle en code (docs/charte.md fait foi ; ce fichier en est la traduction).
// Toute valeur de mise en page ou de style partagée par plusieurs écrans vient d'ici : palette, contour, cadres,
// échelle des pixels, police, emplacement de la jauge et du bandeau d'annonce.
import { SAFE } from './safeZone';

export const CHARTE = {
  /** Échelle des pixels : 1 pixel d'art du monde = 4 px écran (arène, unités, décor). */
  pixelScale: 4,
  /** Contour unique : noir, 1 pixel d'art (sprites) et 1 pixel de police (textes). */
  outline: { color: '#000000', px: 1 },
  /** Police unique (OFL 1.1, @fontsource/pixelify-sans). Grille : 1 pixel de police = 1/11 de la taille. */
  font: { family: 'Pixelify Sans', css: '"Pixelify Sans", monospace', grid: 11, boost: 1.2 },
  /** Palette limitée de l'interface (les camps : thème, teams). */
  palette: {
    text: '#ffffff',
    accent: '#ffe14a',
    warn: '#ffb347',
    bad: '#ff8080',
    ink: '#141420',
    panel: '#2a1a10',
    veil: '#000000',
  },
  /**
   * Jauge de rapport de force : horizontale, en haut, juste sous la zone couverte par l'en-tête des réseaux.
   * Vilains à gauche (couleur du camp du haut), lutins à droite ; effectifs à chaque bout.
   */
  gauge: { x: 150, y: SAFE.top + 96, w: 780, h: 30 },
  /**
   * Panneau de score de la série, petite plaque clouée sous la loge, en haut de la zone sûre, visible dès la première
   * image : seulement les deux chiffres dans la couleur de chaque camp, vilains à gauche comme la jauge (« 1 – 2 »).
   */
  board: { y: SAFE.top + 4, h: 76, w: 260, size: 64 },
  /** Bandeau d'annonce unique, juste sous la jauge, cadre fixe (cadre doré art.menu.card). */
  banner: {
    y: SAFE.top + 146,
    w: 840,
    h: 132,
    /** Taille du texte (px demandés, voir textStyle). */
    size: 46,
    /** Temps d'affichage par défaut et minimum (ms) : de quoi lire. */
    holdMs: 1700,
    minMs: 1100,
    /** Une annonce qui attend plus longtemps est oubliée (elle ne raconte plus ce qui se passe). */
    maxWaitMs: 2200,
    /** Une même annonce ne revient pas avant ce délai. */
    repeatMs: 6000,
  },
  /** Onomatopées des troupes : très petites, très brèves, au plus `maxLive` à l'écran. */
  comic: { maxLive: 3, popMs: 90, holdMs: 260, fadeMs: 180 },
  /** Unités mortes : silhouettes grisées (désaturées) et plus transparentes, puis fondues dans la neige après `meltAfterMs`. */
  corpse: { alpha: 0.42, grey: 0.85, meltAfterMs: 3500, meltMs: 1500 },
  /** Héros K.O. : barre de vie retirée tout de suite, nom estompé en `nameFadeMs` puis retiré. */
  heroDown: { nameFadeMs: 2500 },
} as const;
