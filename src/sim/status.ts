// États subis par une unité, partagés par plusieurs règles : étourdie, transformée.
import type { Battle } from './battle';
import type { Unit } from './types';

export function stunUnit(b: Battle, u: Unit, duration: number): void {
  // Une roulade lancée ne s'arrête pas : on ne sonne pas une boule de neige.
  if (u.state === 'dead' || u.roll) return;
  u.stunTimer = Math.max(u.stunTimer, duration);
  u.charging = false;
  u.castUntil = 0;
  b.events.push({ type: 'stun', unit: u.index, duration });
}

export function transformUnit(b: Battle, u: Unit, duration: number, skin: string): void {
  if (u.state === 'dead') return;
  u.transformUntil = Math.max(u.transformUntil, b.time + duration);
  u.transformSkin = skin;
  u.disableAnim = '';
  u.charging = false;
  u.castUntil = 0;
  b.events.push({ type: 'transform', unit: u.index, skin, duration });
}

/** Hors jeu (danse, bouderie) : comme une transformation, immobile et inoffensive, mais l'unité garde son apparence. */
export function disableUnit(b: Battle, u: Unit, duration: number, anim: 'dance' | 'sulk'): void {
  if (u.state === 'dead') return;
  u.transformUntil = Math.max(u.transformUntil, b.time + duration);
  u.transformSkin = '';
  u.disableAnim = anim;
  u.charging = false;
  u.castUntil = 0;
  if (u.gag === 'dance') u.gag = 'none';
  b.events.push({ type: 'disable', unit: u.index, anim, duration });
}
