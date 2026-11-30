// Briques pures du mixage (sans WebAudio, testées dans tests/audio.test.ts) : catégories et bus, hasard du son
// à seed fixe, limiteur de voix (écart minimal, plafond par clé, plafond global) et réglages de la régie.

export const SOUND_CATEGORIES = ['music', 'sfx', 'voice', 'ui'] as const;
export type SoundCategory = (typeof SOUND_CATEGORIES)[number];

export const CATEGORY_LABEL: Record<SoundCategory, string> = { music: 'Musiques', sfx: 'Bruitages', voice: 'Voix et cris', ui: 'Interface et jingles' };

/** Plafond global de bruitages simultanés (les musiques n'y comptent pas). */
export const MAX_VOICES = 8;
/** Plafond par clé quand l'emplacement n'a pas de champ max. */
export const DEFAULT_MAX = 3;

/**
 * Hasard du son (variante, hauteur) : un petit générateur à seed fixe, à part du hasard des images (random.ts) pour
 * ne décaler aucun tirage visuel. Même seed, même suite de sons joués : même rendu sonore.
 */
export function soundRng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Variante à jouer parmi n, tirée de r ∈ [0, 1) ; jamais deux fois la même de suite quand il y en a plusieurs. */
export function pickVariant(n: number, last: number | undefined, r: number): number {
  if (n <= 1) return 0;
  if (last === undefined || last < 0 || last >= n) return Math.min(n - 1, Math.floor(r * n));
  // Une des n - 1 autres.
  const k = Math.min(n - 2, Math.floor(r * (n - 1)));
  return k >= last ? k + 1 : k;
}

/** Vitesse de lecture (hauteur) dans [1 - amplitude, 1 + amplitude], tirée de r ∈ [0, 1). */
export function pitchRate(amplitude: number, r: number): number {
  return 1 + (r * 2 - 1) * Math.max(0, amplitude);
}

export interface AdmitOptions {
  /** Écart minimal avec le dernier son de la même clé (s). */
  gap?: number;
  /** Au plus tant de voix de cette clé en même temps. */
  max?: number;
  /** Groupe de clés qui partagent un écart minimal (les cris : au plus un toutes les 0,5 s). */
  group?: string;
  groupGap?: number;
  /** Prioritaire (voix, interface) : peut prendre la place du plus vieux bruitage ordinaire quand tout est plein. */
  priority?: boolean;
}

interface Voice {
  id: number;
  key: string;
  until: number;
  priority: boolean;
}

/**
 * Limiteur de voix. `admit` dit si un son peut partir maintenant (null : non) et quelles voix couper pour lui faire
 * place ; `add` enregistre la voix lancée, avec sa fin. Le temps est en secondes (horloge du contexte audio).
 */
export class VoiceLimiter {
  private voices: Voice[] = [];
  private last = new Map<string, number>();

  constructor(readonly maxTotal = MAX_VOICES) {}

  /** Voix en cours (pour les tests et le débogage). */
  active(now: number): number {
    this.prune(now);
    return this.voices.length;
  }

  admit(key: string, now: number, o: AdmitOptions = {}): number[] | null {
    this.prune(now);
    if (now - (this.last.get(key) ?? -Infinity) < (o.gap ?? 0)) return null;
    if (o.group && now - (this.last.get(`group:${o.group}`) ?? -Infinity) < (o.groupGap ?? 0)) return null;
    if (this.voices.filter((v) => v.key === key).length >= (o.max ?? DEFAULT_MAX)) return null;
    const evict: number[] = [];
    if (this.voices.length >= this.maxTotal) {
      // Plein : un son prioritaire coupe le plus vieux bruitage ordinaire ; sinon, il ne part pas.
      const victim = o.priority ? this.voices.find((v) => !v.priority) : undefined;
      if (!victim) return null;
      evict.push(victim.id);
      this.voices = this.voices.filter((v) => v !== victim);
    }
    this.last.set(key, now);
    if (o.group) this.last.set(`group:${o.group}`, now);
    return evict;
  }

  add(id: number, key: string, until: number, priority = false): void {
    this.voices.push({ id, key, until, priority });
  }

  reset(): void {
    this.voices = [];
    this.last.clear();
  }

  private prune(now: number): void {
    if (this.voices.some((v) => v.until <= now)) this.voices = this.voices.filter((v) => v.until > now);
  }
}

/** Gain linéaire d'une atténuation en dB (-6 dB ≈ 0,5). */
export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}

// ------------------------------------------------------------ réglages de la régie (ce navigateur)

/** Volumes des bus réglés dans la régie, gardés dans ce navigateur ; ils remplacent mix du manifeste. */
export const MIX_KEY = 'gnome-arena.mix';
export type MixLevels = Partial<Record<SoundCategory | 'master', number>>;

export function loadMixOverride(): MixLevels {
  try {
    const parsed = JSON.parse(localStorage.getItem(MIX_KEY) ?? '{}');
    if (!parsed || typeof parsed !== 'object') return {};
    const out: MixLevels = {};
    for (const k of ['master', ...SOUND_CATEGORIES] as const) if (typeof parsed[k] === 'number' && Number.isFinite(parsed[k])) out[k] = Math.max(0, Math.min(2, parsed[k]));
    return out;
  } catch {
    return {};
  }
}

export function saveMixOverride(levels: MixLevels): void {
  try {
    if (Object.keys(levels).length) localStorage.setItem(MIX_KEY, JSON.stringify(levels));
    else localStorage.removeItem(MIX_KEY);
  } catch {
    // stockage indisponible : réglage non gardé
  }
}
