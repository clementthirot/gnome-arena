// Horloge virtuelle du rendu hors écran (?render=1, scripts/render.ts) : le temps de la page n'avance plus avec la
// montre, seulement quand le script de rendu le décide (un pas fixe par image). performance.now, Date.now, setTimeout,
// setInterval et requestAnimationFrame suivent cette horloge ; Math.random est remplacé par un hasard à seed fixe
// (particules de Phaser) : deux rendus du même épisode donnent les mêmes images, quelle que soit la machine.

type Timer = { id: number; at: number; fn: () => void; every?: number };

/** Fonctions d'origine du navigateur, pour attendre réellement (chargements) pendant le rendu. */
export const realSetTimeout = window.setTimeout.bind(window);

let now = 0;
let nextId = 1;
const timers = new Map<number, Timer>();

/** Temps virtuel (ms) depuis le début du rendu. */
export function virtualNow(): number {
  return now;
}

/**
 * Avance l'horloge de `ms` et exécute dans l'ordre les minuteries échues (chacune voit l'heure de son échéance).
 * Les rappels de requestAnimationFrame ne sont jamais appelés : le script de rendu fait avancer Phaser lui-même.
 */
export function advance(ms: number): void {
  const target = now + ms;
  for (;;) {
    let due: Timer | undefined;
    for (const t of timers.values()) if (t.at <= target && (!due || t.at < due.at || (t.at === due.at && t.id < due.id))) due = t;
    if (!due) break;
    now = Math.max(now, due.at);
    if (due.every !== undefined) due.at = now + Math.max(1, due.every);
    else timers.delete(due.id);
    try {
      due.fn();
    } catch (e) {
      console.error('[rendu] minuterie', e);
    }
  }
  now = target;
}

/** Hasard à seed fixe (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Remplace les horloges de la page ; à appeler avant de créer le jeu. */
export function installVirtualTime(seed = 0x9e3779b9): void {
  const epoch = Date.UTC(2026, 11, 1);
  const add = (fn: TimerHandler, ms: number | undefined, every: boolean, args: unknown[]): number => {
    const id = nextId++;
    const call = typeof fn === 'function' ? () => (fn as (...a: unknown[]) => void)(...args) : () => {};
    const delay = Math.max(0, Number(ms) || 0);
    timers.set(id, { id, at: now + (every ? Math.max(1, delay) : delay), fn: call, every: every ? delay : undefined });
    return id;
  };
  const clear = (id?: number) => {
    if (id !== undefined) timers.delete(id);
  };
  const w = window as unknown as Record<string, unknown>;
  w.setTimeout = (fn: TimerHandler, ms?: number, ...args: unknown[]) => add(fn, ms, false, args);
  w.setInterval = (fn: TimerHandler, ms?: number, ...args: unknown[]) => add(fn, ms, true, args);
  w.clearTimeout = clear;
  w.clearInterval = clear;
  w.requestAnimationFrame = () => nextId++;
  w.cancelAnimationFrame = () => {};
  performance.now = () => now;
  Date.now = () => epoch + now;
  Math.random = seeded(seed);
}
