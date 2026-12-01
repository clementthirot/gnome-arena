// Bouchée (brique libre ; ancienne signature du Mimique) : la victime quitte le combat dans la bouche du lanceur, puis est recrachée.
// Tant que `u.swallowed` est défini, Battle.step la colle à son mangeur et la grille l'ignore.
import { releaseTarget } from '../ai';
import type { Battle } from '../battle';
import { applyDamage, rollDamage } from '../combat';
import { hypot } from '../detmath';
import { clampToField, launchUnit } from '../movement';
import type { Unit } from '../types';
import { canHit, emitVisual, nearestAt, spellbound } from './shared';
import type { EffectContext, EffectHandler, EffectOf } from './types';

export const swallow: EffectHandler<EffectOf<'swallow'>> = {
  apply(b, effect, ctx) {
    if (!ctx.source) return;
    const victim = swallowTarget(b, effect, ctx);
    if (!victim) return;
    emitVisual(b, effect.visual, victim.x, victim.y, 0, ctx);
    swallowUnit(b, victim, ctx.source, effect);
  },
  // Personne à avaler à portée : la capacité attend.
  canCast: (b, effect, ctx) => swallowTarget(b, effect, ctx) !== undefined,
};

/** Victime d'une bouchée : la cible visée si elle est à portée, sinon l'ennemi valable le plus proche du lanceur. */
function swallowTarget(b: Battle, effect: EffectOf<'swallow'>, ctx: EffectContext): Unit | undefined {
  const src = ctx.source!;
  const ok = (u: Unit) =>
    u !== src && u.z <= 0 && canHit(u, ctx, false) && (!u.hero || effect.heroes) && !spellbound(b, u) && hypot(u.x - src.x, u.y - src.y) - u.radius - src.radius <= effect.reach;
  if (ctx.target && ok(ctx.target)) return ctx.target;
  return nearestAt(b, src.x, src.y, effect.reach + src.radius, ok);
}

/** La victime disparaît dans la bouche du lanceur. */
export function swallowUnit(b: Battle, victim: Unit, by: Unit, effect: EffectOf<'swallow'>): void {
  if (victim.state === 'dead' || victim.swallowed) return;
  victim.swallowed = { by: by.index, until: b.time + effect.duration, effect };
  victim.vx = victim.vy = victim.kx = victim.ky = 0;
  victim.charging = false;
  victim.castUntil = 0;
  victim.stunTimer = 0;
  victim.gag = 'none';
  victim.x = by.x;
  victim.y = by.y;
  releaseTarget(b, victim);
  // Ceux qui la visaient la perdent de vue (ils choisiront une autre cible à leur prochaine décision).
  for (const o of b.units) if (o.target === victim.index) releaseTarget(b, o);
  b.events.push({ type: 'swallow', unit: victim.index, by: by.index, duration: effect.duration });
}

/** Recrachée devant son mangeur, en vrille (envol) ; hurt : dégâts de sortie (pas après la fin du combat). */
export function spit(b: Battle, u: Unit, hurt: boolean): void {
  const { by: byIndex, effect } = u.swallowed!;
  u.swallowed = null;
  const by = b.units[byIndex];
  const t = by.target >= 0 ? b.units[by.target] : undefined;
  let dx = t && t.state !== 'dead' && t !== u ? t.x - by.x : by.facing;
  let dy = t && t.state !== 'dead' && t !== u ? t.y - by.y : 0;
  const l = hypot(dx, dy) || 1;
  dx /= l;
  dy /= l;
  u.x = by.x + dx * (by.radius + u.radius + 2);
  u.y = by.y + dy * (by.radius + u.radius + 2);
  clampToField(b, u);
  b.events.push({ type: 'spit', unit: u.index, by: byIndex });
  if (!hurt) return;
  u.kx = (dx * effect.force) / u.mass;
  u.ky = (dy * effect.force) / u.mass;
  launchUnit(b, u, effect.lift / Math.sqrt(u.mass));
  const source = by.state === 'dead' ? null : by;
  const dmg = (source && effect.power > 0 ? rollDamage(b, source, source.damage * effect.power) : 0) + effect.amount;
  if (dmg > 0) applyDamage(b, u, dmg, source, dx, dy, 0);
}
