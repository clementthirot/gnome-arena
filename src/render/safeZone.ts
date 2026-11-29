// Zone sûre des overlays des réseaux sociaux (union TikTok / Reels / Shorts) sur le canvas 1080 × 1920.
// Tout texte important doit tenir dans SAFE.text ; l'action peut descendre jusqu'à SAFE.action.bottom.
// Le côté gauche est le seul sans overlay : c'est là que va l'interface permanente.
// `?safe=1` dessine ces zones par-dessus la vidéo pour vérifier un cadrage ; `?safe=tiktok`, `reels`, `shorts` ou `all`
// dessinent les masques d'une plateforme (ou des trois, chacune sa couleur).

export const SAFE = {
  /** Barre « Suivis / Pour toi », recherche, dégradé du haut. */
  top: 220,
  /** Pseudo, légende courte, musique, barre de navigation (y > 1500). */
  bottom: 420,
  /** Légende longue (2-3 lignes) : rien d'important sous cette ligne. */
  captionTop: 1240,
  /** Rail j'aime / commentaires / partage, à droite, entre railY[0] et railY[1]. */
  right: 140,
  railY: [700, 1500] as const,
  left: 40,
  /** Rectangle garanti pour le texte important. */
  text: { x: 40, y: 220, w: 900, h: 1020 },
  /** Bande centrée sur l'écran (x 540) qui évite aussi le rail de droite : titres et cartes centrés. */
  centered: { x: 140, w: 800 },
  /** Rectangle où l'action reste visible. */
  action: { x: 40, y: 220, w: 900, bottom: 1500 },
  /** Centre visuel de la zone utile (et non le milieu du canvas). */
  centerY: 860,
} as const;

/** Les zones couvertes par l'overlay, en rectangles écran (pour le debug et les tests). */
export function overlayRects(width = 1080, height = 1920): { x: number; y: number; w: number; h: number; name: string }[] {
  return [
    { name: 'haut', x: 0, y: 0, w: width, h: SAFE.top },
    { name: 'légende', x: 0, y: SAFE.captionTop, w: width, h: height - SAFE.captionTop },
    { name: 'rail', x: width - SAFE.right, y: SAFE.railY[0], w: SAFE.right, h: SAFE.railY[1] - SAFE.railY[0] },
  ];
}

/** Vrai si un rectangle écran (bornes d'un texte, d'une carte) mord sur une zone d'overlay. */
export function hitsOverlay(r: { x: number; y: number; width: number; height: number }, width = 1080, height = 1920): string | null {
  for (const o of overlayRects(width, height)) {
    if (r.x < o.x + o.w && r.x + r.width > o.x && r.y < o.y + o.h && r.y + r.height > o.y) return o.name;
  }
  return null;
}

/**
 * Overlays par plateforme (px sur 1080 × 1920), relevés le 29/11/2026 dans le guide
 * https://postplanify.com/blog/social-media-safe-zones-2026-complete-guide (non officiel, à recouper sur un vrai envoi) :
 * TikTok haut 108 / bas 320 (370 en pub) / gauche 60 / droite 120 ; Reels haut 210 / bas 310 / droite 84 ;
 * Shorts haut 120 / bas 300 (360 description ouverte) / droite 96. Aucune source ne donne la hauteur du rail de boutons :
 * on garde 700-1500 (SAFE.railY). SAFE ci-dessus reste plus prudent que l'union de ces trois relevés
 * (haut 220, légende longue dès 1240) : c'est lui qui fait foi pour placer l'information.
 */
export const PLATFORMS = {
  tiktok: { label: 'TikTok', color: 0xff0050, top: 108, bottom: 370, left: 60, right: 120 },
  reels: { label: 'Reels', color: 0xc13584, top: 210, bottom: 310, left: 0, right: 84 },
  shorts: { label: 'Shorts', color: 0xff9900, top: 120, bottom: 360, left: 0, right: 96 },
} as const;
export type PlatformId = keyof typeof PLATFORMS;

/** Rectangles couverts par l'interface d'une plateforme. */
export function platformRects(id: PlatformId, width = 1080, height = 1920): { x: number; y: number; w: number; h: number; name: string }[] {
  const p: { label: string; top: number; bottom: number; left: number; right: number } = PLATFORMS[id];
  const rects: { x: number; y: number; w: number; h: number; name: string }[] = [
    { name: `${p.label} haut`, x: 0, y: 0, w: width, h: p.top },
    { name: `${p.label} bas`, x: 0, y: height - p.bottom, w: width, h: p.bottom },
    { name: `${p.label} rail`, x: width - p.right, y: SAFE.railY[0], w: p.right, h: SAFE.railY[1] - SAFE.railY[0] },
  ];
  if (p.left) rects.push({ name: `${p.label} gauche`, x: 0, y: p.top, w: p.left, h: height - p.top - p.bottom });
  return rects;
}
