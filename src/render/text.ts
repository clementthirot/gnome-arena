// Texte de la vidéo (charte visuelle, docs/charte.md) : Pixelify Sans seule, toujours contourée, dessinée en basse
// résolution puis agrandie sans lissage. Chaque texte est rendu à 11 px internes (1 pixel de la police = 1 texel), puis
// agrandi d'un facteur entier : bords nets, pas de shader de pixelisation sur une police classique.
import type Phaser from 'phaser';
import { CHARTE } from './charte';
import { theme, type TeamLook } from './themes';

export const FONT = CHARTE.font.css;

/** Nom et couleurs des camps à l'écran ; un thème peut les changer (teams). */
function teamLook(base: { main: string; bar: number; label: string }, look: TeamLook | undefined) {
  return {
    main: look?.main ?? base.main,
    bar: look?.bar ? parseInt(look.bar.replace('#', ''), 16) : base.bar,
    label: look?.label ?? base.label,
  };
}

export const TEAM_COLORS = {
  gnomes: teamLook({ main: '#7fb0ff', bar: 0x5b8def, label: 'GNOMES' }, theme.teams?.gnomes),
  goblins: teamLook({ main: '#9be05a', bar: 0x7cc243, label: 'GOBELINS' }, theme.teams?.goblins),
} as const;

/**
 * Échelle de texte de la vidéo (px canvas). Sur un téléphone, 1080 px s'affichent sur ~390 pt :
 * sous 26 px, la police pixel devient illisible. Aucun texte de la vidéo en dessous de XS.
 */
export const TEXT = { XL: 84, L: 56, M: 40, S: 30, XS: 26 } as const;

/**
 * Facteur d'agrandissement entier d'un texte demandé à `size` px (tailles historiques, pensées pour Press Start 2P) :
 * la police pixel est plus petite à taille égale (CHARTE.font.boost), puis arrondie à un multiple de sa grille (11 px).
 */
export function pixelScale(size: number): number {
  return Math.max(2, Math.round((size * CHARTE.font.boost) / CHARTE.font.grid));
}

/** Taille réelle (px écran) d'un texte demandé à `size` : toujours un multiple de la grille de la police. */
export function snappedSize(size: number): number {
  return pixelScale(size) * CHARTE.font.grid;
}

export function textStyle(size: number, color = '#ffffff', extra: Phaser.Types.GameObjects.Text.TextStyle = {}): Phaser.Types.GameObjects.Text.TextStyle {
  const k = pixelScale(size);
  return {
    fontFamily: FONT,
    fontSize: `${k * CHARTE.font.grid}px`,
    // Rendu à 1/k : la police tombe sur 11 texels, agrandis sans lissage (pixelArt) d'un facteur k.
    resolution: 1 / k,
    color,
    stroke: CHARTE.outline.color,
    // Contour d'un pixel de police tout autour (le trait est centré : 2 texels de large).
    strokeThickness: 2 * k * CHARTE.outline.px,
    align: 'center',
    ...extra,
    // Retour à la ligne « avancé » : il retire l'espace en fin de ligne, sinon une ligne coupée paraît décalée à gauche.
    ...(extra.wordWrap ? { wordWrap: { useAdvancedWrap: true, ...extra.wordWrap } } : {}),
  };
}

/**
 * Texte net : après chaque rendu d'un texte en police pixel, ses texels à demi transparents (anticrénelage du canvas)
 * deviennent pleins ou vides. Sans ça, l'agrandissement montrerait des blocs gris translucides au bord des lettres.
 * À appeler une fois au démarrage.
 */
export function installCrispText(TextClass: typeof Phaser.GameObjects.Text): void {
  const proto = TextClass.prototype as unknown as { updateText: () => unknown; __crisp?: boolean };
  if (proto.__crisp) return;
  proto.__crisp = true;
  const original = proto.updateText;
  proto.updateText = function (this: Phaser.GameObjects.Text) {
    const out = original.call(this);
    if (this.style.resolution >= 1 || !String(this.style.fontFamily).includes(CHARTE.font.family)) return out;
    const { canvas, context } = this;
    if (!canvas.width || !canvas.height) return out;
    // Phaser peint le fond sans tenir compte de la résolution (il n'en couvre qu'un coin) : on le repeint en entier, dessous.
    if (this.style.backgroundColor) {
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = this.style.backgroundColor;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.restore();
    }
    const img = context.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for (let i = 3; i < d.length; i += 4) {
      const a = d[i];
      if (a === 0 || a === 255) continue;
      if (a < 96) {
        d[i] = 0;
        continue;
      }
      // ImageData n'est pas prémultipliée : la couleur est déjà la bonne, seule l'opacité devient pleine.
      d[i] = 255;
    }
    context.putImageData(img, 0, 0);
    const r = this.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
    if (r && (r as unknown as { gl?: unknown }).gl) this.frame.source.glTexture = r.canvasToTexture(canvas, this.frame.source.glTexture ?? undefined, true);
    return out;
  };
}
