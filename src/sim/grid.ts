// Grille spatiale reconstruite à chaque tick pour trouver les voisins sans tout parcourir.
// Tableau plat de cases bornées aux unités présentes : ni Map ni allocation d'un tick à l'autre.
// L'ordre de visite (colonnes, puis lignes, puis ordre d'insertion) fait partie du déterminisme : ne pas le changer.
export interface Positioned {
  x: number;
  y: number;
}

export class SpatialGrid<T extends Positioned> {
  private buckets: T[][] = [];
  private cx0 = 0;
  private cy0 = 0;
  private cols = 0;
  private rows = 0;

  constructor(private readonly cellSize: number) {}

  rebuild(items: readonly T[], include: (item: T) => boolean): void {
    const cs = this.cellSize;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const item of items) {
      if (!include(item)) continue;
      const cx = Math.floor(item.x / cs);
      const cy = Math.floor(item.y / cs);
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
    }
    for (let i = 0; i < this.cols * this.rows; i++) this.buckets[i].length = 0;
    if (minX > maxX) {
      this.cols = this.rows = 0;
      return;
    }
    this.cx0 = minX;
    this.cy0 = minY;
    this.cols = maxX - minX + 1;
    this.rows = maxY - minY + 1;
    for (let i = this.buckets.length; i < this.cols * this.rows; i++) this.buckets.push([]);
    for (const item of items) {
      if (!include(item)) continue;
      const cx = Math.floor(item.x / cs) - this.cx0;
      const cy = Math.floor(item.y / cs) - this.cy0;
      this.buckets[cx * this.rows + cy].push(item);
    }
  }

  /** Appelle visit pour chaque élément dont la cellule recoupe le disque (filtrage fin à la charge de l'appelant). */
  query(x: number, y: number, radius: number, visit: (item: T) => void): void {
    const cs = this.cellSize;
    const x0 = Math.max(Math.floor((x - radius) / cs) - this.cx0, 0);
    const x1 = Math.min(Math.floor((x + radius) / cs) - this.cx0, this.cols - 1);
    const y0 = Math.max(Math.floor((y - radius) / cs) - this.cy0, 0);
    const y1 = Math.min(Math.floor((y + radius) / cs) - this.cy0, this.rows - 1);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const bucket = this.buckets[cx * this.rows + cy];
        for (let i = 0; i < bucket.length; i++) visit(bucket[i]);
      }
    }
  }

  /**
   * Comme query, sans fonction de rappel : remplit `out` (vidé d'abord) dans le même ordre et le renvoie.
   * Pour les boucles chaudes ; `out` est un tableau de travail réutilisé, à ne pas garder.
   */
  gather(x: number, y: number, radius: number, out: T[]): T[] {
    out.length = 0;
    const cs = this.cellSize;
    const x0 = Math.max(Math.floor((x - radius) / cs) - this.cx0, 0);
    const x1 = Math.min(Math.floor((x + radius) / cs) - this.cx0, this.cols - 1);
    const y0 = Math.max(Math.floor((y - radius) / cs) - this.cy0, 0);
    const y1 = Math.min(Math.floor((y + radius) / cs) - this.cy0, this.rows - 1);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const bucket = this.buckets[cx * this.rows + cy];
        for (let i = 0; i < bucket.length; i++) out.push(bucket[i]);
      }
    }
    return out;
  }
}
