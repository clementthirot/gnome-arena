// Bonus temporaire du lanceur (mode Giga de Chad, géant en cône) : dégâts, cadence, vitesse, armure, soin au déclenchement.
import type { Battle } from '../battle';
import type { Unit } from '../types';
import { emitVisual } from './shared';
import type { EffectHandler, EffectOf } from './types';

export const buff: EffectHandler<EffectOf<'buff'>> = {
  apply(b, effect, ctx) {
    if (!ctx.source) return;
    emitVisual(b, effect.visual, ctx.source.x, ctx.source.y, 0, ctx);
    buffUnit(b, ctx.source, effect);
  },
};

/** Multiplicateur du bonus en cours (1 sans bonus). */
export function buffOf(b: Battle, u: Unit, key: 'damage' | 'rate' | 'speed' | 'armor'): number {
  return u.buff && u.buff.until > b.time ? u.buff[key] : 1;
}

export function buffUnit(b: Battle, u: Unit, effect: EffectOf<'buff'>): void {
  if (u.state === 'dead') return;
  // Un bonus qui arrive pendant le géant (mode Giga à bout de PV) ne lui retire pas ses coups en cône.
  const prev = u.buff && u.buff.until > b.time ? u.buff : null;
  const cleave = effect.cleave ?? prev?.cleave;
  const until = Math.max(b.time + effect.duration, prev?.cleave && !effect.cleave ? prev.until : 0);
  u.buff = { until, damage: effect.damage, rate: effect.rate, speed: effect.speed, armor: effect.armor, ...(cleave ? { cleave } : {}) };
  if (effect.heal > 0) u.hp = Math.min(u.maxHp, u.hp + effect.heal * u.maxHp);
  // Le comeback : il se relève d'un coup, sans peur.
  u.morale = 1;
  u.stunTimer = 0;
  if (u.state === 'flee') u.state = 'choose';
  b.events.push({ type: 'buff', unit: u.index, duration: effect.duration, ...(effect.skin ? { skin: effect.skin } : {}), ...(effect.scale ? { scale: effect.scale } : {}), ...(effect.look === 'plain' ? { look: 'plain' as const } : {}) });
}
