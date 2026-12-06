// Capacités spéciales : attaque d'une upgrade, sort du rôle, signature de héros. Portée, recharge, plafond
// d'utilisations, raté éventuel, anticipation (windup) et déclenchement automatique (trigger.hpBelow).
import type { SpecialDef } from '../data/schema';
import { nearest } from './ai';
import type { Battle } from './battle';
import { cos, hypot, sin } from './detmath';
import { canCast, runEffects, type EffectContext } from './effects';
import type { Unit } from './types';

/** Attaque spéciale d'une upgrade ou sort du rôle, avec son éventuel raté. Renvoie vrai si elle a été utilisée. */
export function trySpecial(b: Battle, u: Unit, target: Unit, gap: number): boolean {
  // Copie de Triple T pendant l'hypnose : elle ne frappe qu'à la batte, sans les capacités du héros qu'elle était.
  if (b.hypno && b.hypno.source !== u.index && b.hypno.casters.includes(u.index)) return false;
  for (let i = 0; i < u.abilities.length; i++) {
    const ability = u.abilities[i];
    const sp = ability.special;
    if (!sp || sp.trigger || !ready(u, i, sp) || gap < sp.minRange || gap > sp.maxRange) continue;
    if (ability.signature && b.time < b.nextSignatureAt + (u.team === b.lastSignatureTeam ? b.tuning.signatureTurn : 0)) continue;
    const ctx: EffectContext = { source: u, team: u.team, x: target.x, y: target.y, target, fromX: u.x, fromY: u.y };
    // Rien à transformer ou à avaler : on garde la capacité pour plus tard (sans tirage aléatoire).
    if (!canCast(b, sp.effects, ctx)) continue;
    u.specialCooldowns[i] = sp.cooldown * b.rng.range(...b.tuning.cooldownJitter);
    let misfire = false;
    if (sp.misfire && b.rng.chance(sp.misfire.chance)) {
      misfire = true;
      // Le tir part de travers et n'épargne plus personne.
      ctx.team = null;
      if (sp.misfire.mode === 'self') {
        Object.assign(ctx, { x: u.x, y: u.y, target: u });
      } else if (sp.misfire.mode === 'ally') {
        const ally = nearest(b, u, (o) => o.team === u.team && o !== u);
        if (ally) Object.assign(ctx, { x: ally.x, y: ally.y, target: ally });
      } else {
        const a = b.rng.range(0, Math.PI * 2);
        const d = hypot(target.x - u.x, target.y - u.y);
        Object.assign(ctx, { x: u.x + cos(a) * d, y: u.y + sin(a) * d, target: undefined });
      }
    }
    useAbility(b, u, i, sp, ctx, misfire);
    return true;
  }
  return false;
}

/** Capacités à déclenchement automatique (seuil de PV) : mode Giga. */
export function tryTriggered(b: Battle, u: Unit): void {
  for (let i = 0; i < u.abilities.length; i++) {
    const sp = u.abilities[i].special;
    if (!sp?.trigger || !ready(u, i, sp) || u.hp > u.maxHp * sp.trigger.hpBelow) continue;
    u.specialCooldowns[i] = sp.cooldown;
    useAbility(b, u, i, sp, { source: u, team: u.team, x: u.x, y: u.y, target: u, fromX: u.x, fromY: u.y }, false);
  }
}

/**
 * Pouvoir du jour : à tuning.powerAt, le héros le déclenche sur l'ennemi le plus proche, à n'importe quelle distance.
 * Interrompu pendant sa préparation (utilisation rendue), il réessaie au tick suivant.
 */
export function tryPower(b: Battle, u: Unit): void {
  const p = b.power;
  if (!p || p.unit !== u.index || u.specialUses[p.ability] > 0 || b.time < b.tuning.powerAt) return;
  if (u.castUntil > b.time || u.stunTimer > 0 || u.transformUntil > b.time || u.swallowed) return;
  const sp = u.abilities[p.ability].special!;
  const target = nearest(b, u, (o) => o.team !== u.team) ?? u;
  const ctx: EffectContext = { source: u, team: u.team, x: target.x, y: target.y, target, fromX: u.x, fromY: u.y };
  if (!canCast(b, sp.effects, ctx)) return;
  u.specialCooldowns[p.ability] = sp.cooldown;
  useAbility(b, u, p.ability, sp, ctx, false);
}

/** Recharge terminée et plafond d'utilisations (maxUses) pas encore atteint. */
function ready(u: Unit, i: number, sp: SpecialDef): boolean {
  return u.specialCooldowns[i] <= 0 && (sp.maxUses === undefined || u.specialUses[i] < sp.maxUses);
}

/** Lance une capacité : tout de suite, ou après son anticipation (windup) si rien ne l'interrompt. */
export function useAbility(b: Battle, u: Unit, i: number, sp: SpecialDef, ctx: EffectContext, misfire: boolean): void {
  const ability = u.abilities[i];
  u.specialUses[i]++;
  // Une signature (même déclenchée, comme le mode Giga) repousse la suivante : les grands moments restent rares.
  if (ability.signature) {
    b.nextSignatureAt = b.time + b.rng.range(...b.tuning.signatureGap);
    b.lastSignatureTeam = u.team;
  }
  // Talent caché : il s'arrête et se prépare au moins tuning.talentWindup, le temps du zoom (le rendu lit l'événement).
  const windup = ability.talent ? Math.max(sp.windup, b.tuning.talentWindup) : sp.windup;
  const talent = ability.talent ? { talent: true } : {};
  if (windup <= 0) {
    b.events.push({ type: 'special', unit: u.index, ability: ability.id, misfire, ...talent });
    runEffects(b, sp.effects, ctx);
    return;
  }
  const until = b.time + windup;
  u.castUntil = until;
  u.charging = false;
  // Prise d'élan : il recule face à sa cible avant de s'élancer (sur l'anticipation propre de la capacité seulement).
  const [bx, by] = [ctx.x - u.x, ctx.y - u.y];
  const bl = hypot(bx, by) || 1;
  const back = sp.windup > 0 ? sp.windupBack * (sp.windup / windup) : 0;
  u.vx = (-bx / bl) * u.speed * back;
  u.vy = (-by / bl) * u.speed * back;
  if (Math.abs(bx) > 1) u.facing = bx > 0 ? 1 : -1;
  b.events.push({ type: 'special', unit: u.index, ability: ability.id, misfire, windup, ...talent });
  b.defer(windup, () => {
    // Interrompu (sonné, projeté, transformé, avalé, K.O.) : le coup ne part pas et l'utilisation est rendue.
    if (u.castUntil !== until || u.state === 'dead' || u.z > 0 || u.swallowed || u.transformUntil > b.time) {
      if (u.castUntil === until) u.castUntil = 0;
      u.specialUses[i]--;
      // Talent (pouvoir voté) coupé net : il retente vite, au lieu d'attendre toute sa recharge (on doit le voir).
      if (ability.talent) u.specialCooldowns[i] = Math.min(u.specialCooldowns[i], b.tuning.talentRetry);
      return;
    }
    u.castUntil = 0;
    u.vx = u.vy = 0;
    const t = ctx.target;
    // La cible a bougé pendant l'anticipation : on vise là où elle est maintenant.
    if (t && t !== u && t.state !== 'dead' && !t.swallowed) Object.assign(ctx, { x: t.x, y: t.y });
    Object.assign(ctx, { fromX: u.x, fromY: u.y });
    b.events.push({ type: 'cast', unit: u.index, ability: ability.id });
    runEffects(b, sp.effects, ctx);
  });
}
