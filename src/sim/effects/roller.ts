// Rouleau (bûche qui dévale) : part des gradins, traverse le terrain en ligne droite et renverse chaque unité au sol
// qu'il touche, une fois. Avancé à chaque tick par updateRollers ; le rendu suit b.rollers. Aucun tirage aléatoire.
import type { Battle } from '../battle';
import { applyDamage } from '../combat';
import { hypot } from '../detmath';
import { launchUnit } from '../movement';
import type { Unit } from '../types';
import { canHit, direction } from './shared';
import type { EffectHandler, EffectOf } from './types';

export const roller: EffectHandler<EffectOf<'roller'>> = {
  apply(b, effect, ctx) {
    const [dx, dy] = direction(ctx.fromX, ctx.fromY, ctx.x, ctx.y);
    const start = () => {
      const r = { id: b.nextRollerId++, x: ctx.fromX, y: ctx.fromY, dx, dy, travelled: 0, effect, hit: [] as number[] };
      b.rollers.push(r);
      b.events.push({ type: 'roller', id: r.id, phase: 'start', visual: effect.visual, radius: effect.radius });
    };
    if (effect.delay <= 0) return start();
    // Trace au sol pendant le délai : la ligne de la bûche, jusqu'au bord opposé du terrain.
    const f = b.field;
    const tx = dx > 0 ? (f.x + f.width - ctx.fromX) / dx : dx < 0 ? (f.x - ctx.fromX) / dx : Infinity;
    const ty = dy > 0 ? (f.y + f.height - ctx.fromY) / dy : dy < 0 ? (f.y - ctx.fromY) / dy : Infinity;
    const len = Math.min(tx, ty);
    b.events.push({
      type: 'beamCharge',
      visual: effect.visual,
      width: effect.radius * 2,
      duration: effect.delay,
      source: -1,
      segments: [{ fromX: ctx.fromX, fromY: ctx.fromY, toX: ctx.fromX + dx * len, toY: ctx.fromY + dy * len }],
    });
    b.defer(effect.delay, start);
  },
};

/** Les rouleaux avancent, renversent ce qu'ils touchent, et disparaissent une fois sortis du terrain. */
export function updateRollers(b: Battle): void {
  const f = b.field;
  for (let i = b.rollers.length - 1; i >= 0; i--) {
    const r = b.rollers[i];
    const e = r.effect;
    const step = e.speed * b.dt;
    r.x += r.dx * step;
    r.y += r.dy * step;
    r.travelled += step;
    const victims: Unit[] = [];
    const ctx = { source: null, team: null, x: r.x, y: r.y, fromX: r.x, fromY: r.y };
    b.grid.query(r.x, r.y, e.radius + b.maxRadius, (u) => {
      if (u.z > 0 || r.hit.includes(u.index) || !canHit(u, ctx, e.friendlyFire)) return;
      if (hypot(u.x - r.x, u.y - r.y) <= e.radius + u.radius) victims.push(u);
    });
    victims.sort((a, c) => a.index - c.index);
    for (const u of victims) {
      r.hit.push(u.index);
      // Projetée sur le côté de la trajectoire, un peu vers l'avant.
      const side = (u.x - r.x) * -r.dy + (u.y - r.y) * r.dx >= 0 ? 1 : -1;
      const px = r.dx * 0.6 + -r.dy * side;
      const py = r.dy * 0.6 + r.dx * side;
      const pl = hypot(px, py) || 1;
      applyDamage(b, u, e.amount, null, px / pl, py / pl, e.knockback);
      if (u.state !== 'dead' && e.lift > 0) launchUnit(b, u, e.lift / Math.sqrt(u.mass));
    }
    // Sortie : au-delà du bord opposé (avec une marge, la bûche finit sa course dans les gradins).
    const m = 30;
    const out = r.travelled > 40 && (r.x < f.x - m || r.x > f.x + f.width + m || r.y < f.y - m || r.y > f.y + f.height + m);
    if (out) {
      b.rollers.splice(i, 1);
      b.events.push({ type: 'roller', id: r.id, phase: 'end', visual: e.visual, radius: e.radius });
    }
  }
}
