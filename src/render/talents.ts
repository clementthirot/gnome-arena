// Talents cachés à l'écran (brief du 30/11/2026) : chaque talent doit se voir clairement dans la mêlée.
//   - la simulation donne au talent une préparation d'au moins 1 s (tuning.talentWindup) ; l'événement « special »
//     marqué talent arrive au début de cette préparation : la caméra zoome sur le héros, retour au plan large juste
//     après le déclenchement ;
//   - une aura scintillante entoure le héros pendant la préparation et toute la durée du talent ;
//   - un talent qui dure (bonus, glissade) a une barre d'énergie sous la barre de vie, qui se vide ;
//   - deux talents en même temps : un seul zoom, sur le plus important (le plus avancé dans la liste du héros) ;
//     et jamais deux zooms de talent à moins de staging.talent.minGap secondes.
// Purement visuel : rien ici ne touche à la simulation.
import type Phaser from 'phaser';
import type { EffectDef } from '../data/schema';
import type { BattleEvent, Unit } from '../sim/types';
import { manifest } from './manifest';

export interface TalentFxContext {
  scene: Phaser.Scene;
  units(): readonly Unit[];
  sprite(index: number): Phaser.GameObjects.Sprite | undefined;
  battleTime(): number;
  /** Rang du talent dans la liste du héros (plus il est loin, plus il compte). */
  rank(unit: Unit, talentId: string): number;
  /** Plan rapproché imposé ; faux s'il n'a pas été pris. */
  zoom(target: () => { x: number; y: number }, hold: number, zoom: number): boolean;
  /** Barre d'énergie sous la barre de vie (undefined : retirée). */
  energy(index: number, frac: number | undefined): void;
}

interface Active {
  unit: number;
  /** Fin de la préparation (s de combat) : le talent part, ou il a été interrompu. */
  castAt: number;
  /** Durée du talent une fois parti (0 : instantané). */
  lasts: number;
  /** Couleur des bulles d'un talent bouillant (staging.talent.boil). */
  boil?: number;
  /** Fin de l'effet, connue au déclenchement. */
  endAt?: number;
}

/** Durée d'un talent qui dure (bonus, glissade) ; 0 pour un effet instantané. */
export function talentDuration(effects: readonly EffectDef[]): number {
  let d = 0;
  for (const e of effects) {
    if (e.type === 'buff' || e.type === 'roll' || e.type === 'hypnosis') d = Math.max(d, e.duration);
    // Pluie d'invocations : le talent dure le temps que tombent toutes les unités (barre d'énergie qui se vide).
    if (e.type === 'spawn' && e.from === 'sky') d = Math.max(d, (e.count - 1) * e.stagger + 0.4);
  }
  return d;
}

export class TalentFx {
  /** Talents en cours, par « héros:talent » (un bonus qui dure survit à la préparation du talent suivant). */
  private readonly active = new Map<string, Active>();
  /** Halo au sol, derrière les unités ; étincelles devant elles (calque des effets). */
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly sparks: Phaser.GameObjects.Graphics;
  private nextZoomAt = 0;
  /** Héros qui ont une barre d'énergie affichée. */
  private bars = new Set<number>();
  /** Zoom de talent en cours : son héros, son rang et sa fin. */
  private shot?: { unit: number; rank: number; until: number };

  constructor(private readonly ctx: TalentFxContext) {
    // Sous les unités (-400 = corps) : l'aura est un halo derrière le héros, pas un voile devant lui.
    this.g = ctx.scene.add.graphics().setDepth(-390);
    this.sparks = ctx.scene.add.graphics().setDepth(9001);
  }

  onEvent(e: BattleEvent): void {
    const now = this.ctx.battleTime();
    if (e.type === 'special' && e.talent) {
      const u = this.ctx.units()[e.unit];
      const ability = u?.abilities.find((a) => a.id === e.ability);
      if (!u || !ability?.special) return;
      const prep = e.windup ?? 0;
      const lasts = talentDuration(ability.special.effects);
      const boil = manifest.staging.talent.boil[ability.id];
      this.active.set(`${e.unit}:${e.ability}`, { unit: e.unit, castAt: now + prep, lasts, ...(boil ? { boil: Number.parseInt(boil.slice(1), 16) } : {}) });
      // Talent bouillant : plan serré sur le héros pendant la préparation, puis dézoom pour voir la pluie partout.
      this.requestZoom(u, ability.id, now, prep, !!boil);
    } else if (e.type === 'cast') {
      const a = this.active.get(`${e.unit}:${e.ability}`);
      if (a && a.endAt === undefined) a.endAt = now + a.lasts;
    }
  }

  private requestZoom(u: Unit, talentId: string, now: number, prep: number, tight = false): void {
    const cfg = manifest.staging.talent;
    const rank = this.ctx.rank(u, talentId);
    const busy = this.shot && now < this.shot.until;
    // Un seul zoom à la fois : un talent plus important prend la place, sinon on garde le plan en cours.
    if (busy && rank <= this.shot!.rank) return;
    if (!busy && now < this.nextZoomAt) return;
    const sprite = this.ctx.sprite(u.index);
    if (!sprite) return;
    const hold = prep + cfg.after;
    // Talent bouillant : plan plus serré, le héros et la pluie autour de lui remplissent l'écran.
    if (!this.ctx.zoom(() => ({ x: sprite.x, y: sprite.y - sprite.displayHeight * 0.4 }), hold, tight ? Math.min(3, cfg.zoom * 1.35) : cfg.zoom)) return;
    this.shot = { unit: u.index, rank, until: now + hold };
    this.nextZoomAt = now + hold + cfg.minGap;
  }

  /** À chaque image : aura et barre d'énergie des talents en cours. */
  draw(): void {
    const g = this.g.clear();
    const sg = this.sparks.clear();
    if (!this.active.size && !this.bars.size) return;
    const now = this.ctx.battleTime();
    const units = this.ctx.units();
    const color = Number.parseInt(manifest.staging.talent.aura.slice(1), 16);
    const wall = this.ctx.scene.time.now / 1000;
    // Barre d'énergie : le talent qui dure le plus longtemps encore, par héros.
    const bars = new Map<number, number>();
    for (const [key, a] of this.active) {
      const i = a.unit;
      const u = units[i];
      const sprite = this.ctx.sprite(i);
      // Interrompu pendant la préparation (pas de déclenchement), terminé, ou héros tombé : l'aura s'éteint.
      const interrupted = a.endAt === undefined && now > a.castAt + 0.1;
      const over = a.endAt !== undefined && now >= a.endAt;
      if (!u || !sprite || u.state === 'dead' || interrupted || over) {
        this.active.delete(key);
        continue;
      }
      const preparing = a.endAt === undefined;
      if (!preparing && a.lasts > 0) bars.set(i, Math.max(bars.get(i) ?? 0, (a.endAt! - now) / a.lasts));
      // Halo qui respire aux pieds, plus vif pendant la préparation, et étincelles qui tournent autour du corps.
      const cx = sprite.x;
      const cy = sprite.y - sprite.displayHeight * 0.45;
      const rx = Math.max(sprite.displayWidth * 0.55, 34);
      const ry = Math.max(sprite.displayHeight * 0.6, 44);
      const pulse = 0.5 + 0.5 * Math.sin(wall * (preparing ? 14 : 8));
      g.fillStyle(color, (preparing ? 0.22 : 0.14) + pulse * 0.1).fillEllipse(sprite.x, sprite.y - 4, rx * 2.2, ry * 0.5);
      if (a.boil !== undefined) boil(sg, a.boil, sprite.x, sprite.y, rx, ry, wall, i);
      const sparks = preparing ? 10 : 7;
      for (let k = 0; k < sparks; k++) {
        const ang = wall * (preparing ? 4 : 2.4) + (k / sparks) * Math.PI * 2;
        const twinkle = Math.sin(wall * 9 + k * 1.7);
        if (twinkle < -0.2) continue;
        const sx = Math.round((cx + Math.cos(ang) * rx) / 4) * 4;
        const sy = Math.round((cy + Math.sin(ang) * ry) / 4) * 4;
        const size = twinkle > 0.6 ? 8 : 4;
        // Étoile en croix, en pixels de 4 px (échelle de la charte), cœur blanc.
        sg.fillStyle(0x000000, 1).fillRect(sx - size - 2, sy - 4, size * 2 + 4, 8).fillRect(sx - 4, sy - size - 2, 8, size * 2 + 4);
        sg.fillStyle(color, 1).fillRect(sx - size, sy - 2, size * 2, 4).fillRect(sx - 2, sy - size, 4, size * 2);
        sg.fillStyle(0xffffff, 1).fillRect(sx - 2, sy - 2, 4, 4);
      }
    }
    for (const i of this.bars) if (!bars.has(i)) this.ctx.energy(i, undefined);
    for (const [i, frac] of bars) this.ctx.energy(i, frac);
    this.bars = new Set(bars.keys());
  }
}

/**
 * Effet bouillant : bulles en pixels de 4 px (contour noir, reflet blanc) qui naissent aux pieds du héros, montent en
 * grossissant le long de son corps et éclatent en haut, en boucle. Purement décoratif, réglé sur l'horloge murale.
 */
function boil(g: Phaser.GameObjects.Graphics, color: number, x: number, feet: number, rx: number, ry: number, wall: number, seed: number): void {
  const n = 12;
  for (let k = 0; k < n; k++) {
    const period = 0.9 + ((k * 37 + seed * 13) % 7) * 0.08;
    const t = (wall / period + k / n) % 1;
    const side = Math.sin(k * 2.3 + seed) * rx * 0.9;
    const bx = Math.round((x + side + Math.sin(wall * 5 + k) * 6) / 4) * 4;
    const by = Math.round((feet - t * ry * 2.1) / 4) * 4;
    if (t > 0.88) {
      // Éclat : quatre gouttes qui s'écartent.
      const r = 8 + (t - 0.88) * 120;
      g.fillStyle(color, 1);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) g.fillRect(bx + dx * r - 2, by + dy * r - 2, 4, 4);
      continue;
    }
    const size = 8 + Math.round(t * 3) * 4;
    g.fillStyle(0x000000, 1).fillRect(bx - size / 2 - 4, by - size / 2 - 4, size + 8, size + 8);
    g.fillStyle(color, 1).fillRect(bx - size / 2, by - size / 2, size, size);
    g.fillStyle(0xffffff, 1).fillRect(bx - size / 2, by - size / 2, 4, 4);
  }
}
