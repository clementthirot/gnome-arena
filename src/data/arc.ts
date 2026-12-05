// Arcs et épisodes : l'état du feuilleton. Un arc est un fichier JSON versionné.
// Talents cachés (brief du 30/11/2026) : à chaque journée, le public vote pour un héros, tous camps confondus (règle
// de Clément du 03/12/2026 : le plus voté l'emporte), qui débloque son prochain talent (src/data/talents.json, dans l'ordre) à l'épisode suivant. L'état des talents
// de chaque épisode figé est recopié dans l'arc, avec les événements maître du jeu, pour rejouer à l'identique.
import { z } from 'zod';
import gmCatalog from './gmEvents.json';
import type { EquipmentDef, GameData } from './schema';
import { TeamId } from './schema';

const id = z.string().regex(/^[a-z0-9_-]+$/);
const fraction = z.number().min(0).max(1);

/**
 * Réglages de la régie pour un arc : biome, effectifs, fréquence des incidents et des gags.
 * Chaque épisode figé en garde une copie, pour rester rejouable même si l'arc change ensuite.
 */
export const ArcSettingsSchema = z.object({
  biome: id.optional(),
  armies: z.record(TeamId, z.record(id, z.number().int().min(0))).optional(),
  eventsPerMinute: z.number().min(0).optional(),
  /** Poids des incidents (0 = désactivé). */
  eventWeights: z.record(id, z.number().min(0)).optional(),
  gagChances: z.object({ headClash: fraction, victoryDance: fraction, lostWeapon: fraction }).partial().optional(),
  /** Scénette d'ouverture (id dans src/data/scenettes.json) ; sans elle, la scénette tourne avec le numéro de l'épisode. */
  scenette: z.string().optional(),
});
export type ArcSettings = z.infer<typeof ArcSettingsSchema>;

/** Type de fin d'un combat : le scout évite d'enchaîner deux fois le même. */
export const EndType = z.enum(['lastStand', 'comeback', 'timeout', 'blowout', 'close']);
export type EndType = z.infer<typeof EndType>;

// ------------------------------------------------------------------ événements maître du jeu

/** Effet d'un événement maître du jeu : retirer des talents, ou affaiblir le héros (multiplicateurs de stats). */
export const GmEffectSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('removeTalent'), count: z.number().int().positive().default(1) }),
  z.object({
    kind: z.literal('stats'),
    hp: z.number().positive().default(1),
    damage: z.number().positive().default(1),
    speed: z.number().positive().default(1),
  }),
]);
export type GmEffect = z.infer<typeof GmEffectSchema>;

/** Catalogue (src/data/gmEvents.json) : ce que la régie peut proposer. */
export const GmEventDefSchema = z.object({
  id,
  label: z.string(),
  /** Annonce dans la vidéo ({hero}, {talent}). */
  announce: z.string(),
  effect: GmEffectSchema,
  /** Durée en journées. */
  duration: z.number().int().positive(),
});
export type GmEventDef = z.infer<typeof GmEventDefSchema>;
export const GM_EVENTS: GmEventDef[] = z.array(GmEventDefSchema).parse(gmCatalog);

/**
 * Événement déclenché par l'auteur, enregistré dans l'arc : copie de l'effet, de l'annonce et de la durée au moment
 * du déclenchement, pour que l'épisode reste rejouable même si le catalogue change ensuite.
 */
export const GmEventSchema = z.preprocess(
  // Ancien champ `episode` (premier épisode touché) : ramené à sa journée.
  (raw) => (raw && typeof raw === 'object' && 'episode' in raw && !('day' in raw) ? { ...raw, day: Math.ceil(Number((raw as { episode: number }).episode) / 5) } : raw),
  z.object({
    event: id,
    target: id,
    /** Première journée touchée (les cinq manches de la journée subissent l'événement). */
    day: z.number().int().positive(),
    /** Durée en journées. */
    duration: z.number().int().positive(),
    effect: GmEffectSchema,
    announce: z.string(),
  }),
);
export type GmEvent = z.infer<typeof GmEventSchema>;

// ------------------------------------------------------------------ épisodes, journées et arcs

/** Une journée = cinq manches (brief « Journée en 5 manches ») : chaque vidéo est une manche qui compte. */
export const ROUNDS_PER_DAY = 5;

/** Journée d'un épisode (manche) : les épisodes 1 à 5 forment la journée 1, 6 à 10 la journée 2… */
export const dayOf = (n: number) => Math.ceil(n / ROUNDS_PER_DAY);
/** Numéro de la manche dans sa journée (1 à 5). */
export const roundOf = (n: number) => ((n - 1) % ROUNDS_PER_DAY) + 1;
/** Premier épisode d'une journée. */
export const firstOfDay = (d: number) => (d - 1) * ROUNDS_PER_DAY + 1;

/** Clôture du vote par défaut (arc sans réglage, aperçu sans arc). */
export const DEFAULT_VOTE_CLOSE = '23:00';

export const EpisodeSchema = z.object({
  number: z.number().int().positive(),
  seed: z.string(),
  /**
   * Résultat attendu, vérifié à la planification (même seed + même état = même combat).
   * Match nul : une manche doit avoir un vainqueur ; un tel épisode ne peut pas être figé (choisir une autre seed).
   */
  winner: z.union([TeamId, z.literal('draw')]),
  duration: z.number().positive(),
  /** Talents actifs de chaque héros pendant ce combat (ids), malédictions comprises : copie pour rejouer à l'identique. */
  talents: z.record(id, z.array(id)).default({}),
  publishedAt: z.string().optional(),
  /** K.O. de chaque héros dans ce combat (statistiques cumulées de l'arc, départage du vote). */
  heroKills: z.record(z.string(), z.number().int().min(0)).optional(),
  endType: EndType.optional(),
  /**
   * Retournements de situation joués (heure, levier, camp mené) : tirés par la seed, recopiés ici pour vérifier que
   * l'épisode rejoue à l'identique (src/sim/twists.ts).
   */
  twists: z
    .array(z.object({ t: z.number().min(0), lever: z.enum(['incident', 'reinforcement', 'rage']), team: TeamId }))
    .max(3)
    .optional(),
  /** Réglages au moment où l'épisode a été figé. */
  settings: ArcSettingsSchema.optional(),
});
export type Episode = z.infer<typeof EpisodeSchema>;

const Score = z.object({ gnomes: z.number().int().min(0), goblins: z.number().int().min(0) });
export type Score = z.infer<typeof Score>;

/**
 * Bilan d'une journée, écrit dans l'arc : score de la série (tenu à jour à chaque manche figée), vainqueur une fois
 * les cinq manches jouées, puis le vote du public (voix par héros, et par plateforme) et le héros qui débloque son
 * prochain talent pour la journée suivante.
 */
export const DaySchema = z.object({
  number: z.number().int().positive(),
  score: Score,
  winner: TeamId.optional(),
  /** Voix par héros (id), toutes plateformes ; null tant que le vote n'est pas validé. */
  votes: z.record(id, z.number().int().min(0)).nullable().default(null),
  /** Voix par plateforme puis par héros (contrôle de la régie). */
  byPlatform: z.record(z.string(), z.record(id, z.number().int().min(0))).optional(),
  /** Héros le plus voté, qui débloque son prochain talent ; null : vote pas encore validé, ou personne à récompenser. */
  unlocked: id.nullable().default(null),
  /** Vote validé (même sans héros récompensé : tous exclus). */
  closed: z.boolean().default(false),
  /** Héros récompensé imposé par l'auteur (égalité, correction à la main) plutôt que le plus voté. */
  chosen: z.boolean().optional(),
});
export type Day = z.infer<typeof DaySchema>;

/** Réglages de publication : cinq manches par jour, aux heures données, et le vote de la journée. */
export const PublishingSchema = z.object({
  /** Heure de clôture du vote de la journée (HH:MM, heure de l'auteur). */
  voteClose: z.string().regex(/^\d{2}:\d{2}$/).default(DEFAULT_VOTE_CLOSE),
  /** Heure de publication de chaque manche (HH:MM), espacées d'au moins 2 h. */
  times: z.array(z.string().regex(/^\d{2}:\d{2}$/)).length(ROUNDS_PER_DAY).default(['09:00', '12:00', '15:00', '18:00', '21:00']),
  /** Plateformes dont on compte les commentaires. */
  platforms: z.array(z.string().min(1)).min(1).default(['tiktok', 'youtube', 'instagram']),
  /** Hashtags ajoutés à chaque légende. */
  hashtags: z.string().default('#noel #calendrierdelavent #lutins #pixelart #arene'),
});
export type Publishing = z.infer<typeof PublishingSchema>;

export const ArcSchema = z.object({
  id,
  title: z.string(),
  /** Héros engagés dans l'arc (les autres sont mis de côté). */
  heroes: z.array(id).min(2),
  status: z.enum(['open', 'closed']).default('open'),
  /** Biome de l'arène pour tout l'arc (ancien emplacement ; settings.biome prime). */
  biome: id.optional(),
  /** Thème visuel de l'arc (src/render/themes/<id>.json) : l'arène et la régie l'ouvrent dans ce thème. */
  theme: id.optional(),
  /** Réglages courants de la régie, appliqués à la prochaine journée. */
  settings: ArcSettingsSchema.default({}),
  publishing: PublishingSchema.default({}),
  /** Événements maître du jeu déclenchés par l'auteur. */
  gmEvents: z.array(GmEventSchema).default([]),
  episodes: z.array(EpisodeSchema).default([]),
  days: z.array(DaySchema).default([]),
});
export type Arc = z.infer<typeof ArcSchema>;

/**
 * Héros retirés (01/12/2026) : un arc qui cite l'ancien identifiant passe au héros de Noël qui le remplace. Les héros
 * de base suivent le costume qu'ils portaient en thème Noël (Kevin → Chad, Gertrude → Triple T, Grok → Mr Fridge,
 * Snik → La Patate Raclette, Morva → Le Grunch) ; Bob, qui portait celui de Marcel, passe à DJ Grelot.
 */
const RENAMED_HEROES: Record<string, string> = {
  pain_epices: 'dj_grelot',
  mimic: 'patate',
  bob: 'dj_grelot',
  kevin: 'carl',
  gertrude: 'triple_t',
  grok: 'glacon',
  snik: 'patate',
  morva: 'gobbo',
};

function migrateHeroIds(raw: unknown): unknown {
  if (Array.isArray(raw)) return raw.map(migrateHeroIds);
  if (typeof raw === 'string') return RENAMED_HEROES[raw] ?? raw;
  if (!raw || typeof raw !== 'object') return raw;
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [RENAMED_HEROES[k] ?? k, migrateHeroIds(v)]));
}

export function parseArc(input: unknown, data: GameData): Arc {
  const raw = migrateHeroIds(input);
  const eps = (raw as { episodes?: Record<string, unknown>[] } | undefined)?.episodes ?? [];
  if (eps.some((e) => e && 'options' in e && !('candidates' in e))) {
    throw new Error('Arc à l’ancien format (vote pour une upgrade) : les arcs votent désormais pour un héros (talents cachés). Repartir d’un arc sans épisode.');
  }
  if (eps.some((e) => e && typeof e.unlocked === 'string')) {
    throw new Error('Arc à l’ancien format (un vote par épisode) : le vote se fait maintenant sur une journée de 5 manches. Repartir d’un arc sans épisode.');
  }
  const result = ArcSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Arc invalide :\n${result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n')}`);
  }
  const arc = result.data;
  const heroIds = new Set(data.heroes.map((h) => h.id));
  const problems: string[] = [];
  for (const h of arc.heroes) {
    if (!heroIds.has(h)) problems.push(`héros inconnu : ${h}`);
    else if (!data.talents[h]) problems.push(`${h} n'a pas de liste de talents (src/data/talents.json)`);
  }
  const checkSettings = (s: ArcSettings | undefined, where: string) => {
    if (!s) return;
    if (s.biome && !data.biomes.some((b) => b.id === s.biome)) problems.push(`${where} : biome inconnu ${s.biome}`);
    for (const [team, army] of Object.entries(s.armies ?? {}))
      for (const unitId of Object.keys(army)) {
        const unit = data.units.find((u) => u.id === unitId);
        if (!unit || unit.team !== team) problems.push(`${where} : unité ${unitId} invalide pour ${team}`);
      }
    for (const ev of Object.keys(s.eventWeights ?? {})) if (!data.events.some((e) => e.id === ev)) problems.push(`${where} : incident inconnu ${ev}`);
  };
  checkSettings(arc.settings, 'réglages');
  arc.episodes.forEach((ep) => checkSettings(ep.settings, `épisode ${ep.number}`));
  for (const g of arc.gmEvents) if (!arc.heroes.includes(g.target)) problems.push(`événement ${g.event} : ${g.target} n'est pas dans l'arc`);
  arc.episodes.forEach((ep, i) => {
    if (ep.number !== i + 1) problems.push(`épisode ${i + 1} numéroté ${ep.number}`);
    if (ep.winner === 'draw') problems.push(`épisode ${ep.number} : match nul, une manche doit avoir un vainqueur (choisir une autre seed)`);
    for (const [hero, list] of Object.entries(ep.talents))
      for (const t of list) if (!data.equipment.some((e) => e.id === t && e.talent)) problems.push(`épisode ${ep.number} : talent inconnu ${t} (${hero})`);
  });
  arc.days.forEach((d, i) => {
    if (d.number !== i + 1) problems.push(`journée ${i + 1} numérotée ${d.number}`);
    const played = arc.episodes.filter((e) => dayOf(e.number) === d.number);
    const score = scoreOf(played);
    if (score.gnomes !== d.score.gnomes || score.goblins !== d.score.goblins) problems.push(`journée ${d.number} : score ${d.score.gnomes}–${d.score.goblins} enregistré, ${score.gnomes}–${score.goblins} d'après ses manches`);
    if (d.closed && played.length < ROUNDS_PER_DAY) problems.push(`journée ${d.number} : vote validé avant la fin des ${ROUNDS_PER_DAY} manches`);
    if (d.unlocked) {
      if (!arc.heroes.includes(d.unlocked)) problems.push(`journée ${d.number} : ${d.unlocked} n'est pas dans l'arc`);
    }
  });
  const lastDay = arc.episodes.length ? dayOf(arc.episodes.length) : 0;
  if (arc.days.length !== lastDay) problems.push(`${arc.days.length} journée(s) enregistrée(s) pour ${lastDay} journée(s) jouée(s)`);
  for (let d = 1; d < lastDay; d++) if (!arc.days[d - 1]?.closed) problems.push(`journée ${d + 1} commencée avant la validation du vote de la journée ${d}`);
  if (problems.length) throw new Error(`Arc ${arc.id} incohérent :\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  return arc;
}

// ------------------------------------------------------------------ score de la série

/** Score (manches gagnées) d'une liste de manches. */
export function scoreOf(eps: readonly Pick<Episode, 'winner'>[]): Score {
  return { gnomes: eps.filter((e) => e.winner === 'gnomes').length, goblins: eps.filter((e) => e.winner === 'goblins').length };
}

/** Manches figées d'une journée, dans l'ordre. */
export function dayEpisodes(arc: Arc, d: number): Episode[] {
  return arc.episodes.filter((e) => dayOf(e.number) === d);
}

/** Score de la série avant la manche n (les manches précédentes de sa journée). */
export function scoreBefore(arc: Arc, n: number): Score {
  return scoreOf(arc.episodes.filter((e) => dayOf(e.number) === dayOf(n) && e.number < n));
}

/** Vainqueur de la série : celui qui a le plus de manches une fois les cinq jouées (jamais d'égalité, 5 est impair). */
export function seriesWinner(score: Score): TeamId | undefined {
  if (score.gnomes + score.goblins < ROUNDS_PER_DAY) return undefined;
  return score.gnomes > score.goblins ? 'gnomes' : 'goblins';
}

/** Manche décisive : la cinquième, à 2–2. */
export function isDecisive(n: number, before: Score): boolean {
  return roundOf(n) === ROUNDS_PER_DAY && before.gnomes === before.goblins;
}

/** Bilan d'une journée tenu à jour avec ses manches (vote conservé). */
function withDayScore(arc: Arc, d: number): Arc {
  const next = structuredClone(arc);
  const score = scoreOf(dayEpisodes(next, d));
  const winner = seriesWinner(score);
  const day = next.days.find((x) => x.number === d);
  if (day) Object.assign(day, { score, ...(winner ? { winner } : {}) });
  else next.days.push({ number: d, score, ...(winner ? { winner } : {}), votes: null, unlocked: null, closed: false });
  return next;
}

/** Arc avec une manche ajoutée (le bilan de sa journée suit). */
export function addEpisode(arc: Arc, ep: Episode): Arc {
  const next = structuredClone(arc);
  next.episodes.push(ep);
  return withDayScore(next, dayOf(ep.number));
}

// ------------------------------------------------------------------ talents

/** Liste complète d'un héros : ses talents dans l'ordre, puis sa réserve. */
export function talentList(data: GameData, heroId: string): string[] {
  const t = data.talents[heroId];
  return t ? [...t.talents, ...t.reserve] : [];
}

/** Talents débloqués par chaque héros avant l'épisode n (votes des journées précédentes), sans les malédictions. */
export function unlockedBefore(arc: Arc, n: number, data: GameData): Record<string, string[]> {
  const count: Record<string, number> = {};
  for (const d of arc.days) if (d.number < dayOf(n) && d.unlocked) count[d.unlocked] = (count[d.unlocked] ?? 0) + 1;
  return Object.fromEntries(Object.entries(count).map(([hero, k]) => [hero, talentList(data, hero).slice(0, k)]));
}

/** Événements maître du jeu en cours à l'épisode n (ils durent des journées entières). */
export function activeGmEvents(arc: Arc, n: number): GmEvent[] {
  const d = dayOf(n);
  return arc.gmEvents.filter((g) => g.day <= d && d < g.day + g.duration);
}

/** Talents actifs de chaque héros à l'épisode n : copie figée de l'épisode s'il l'est, sinon déblocages moins malédictions. */
export function talentsAt(arc: Arc, n: number, data: GameData): Record<string, string[]> {
  const ep = arc.episodes.find((e) => e.number === n);
  if (ep) return structuredClone(ep.talents);
  const out = unlockedBefore(arc, n, data);
  for (const g of activeGmEvents(arc, n)) {
    if (g.effect.kind !== 'removeTalent' || !out[g.target]) continue;
    out[g.target] = out[g.target].slice(0, Math.max(0, out[g.target].length - g.effect.count));
  }
  return Object.fromEntries(Object.entries(out).filter(([, l]) => l.length));
}

/** Talent qu'un héros débloquerait en gagnant le vote de la journée d ; undefined s'il n'en a plus. */
export function nextTalent(arc: Arc, d: number, heroId: string, data: GameData): string | undefined {
  const owned = unlockedBefore(arc, firstOfDay(d + 1), data)[heroId]?.length ?? 0;
  const mine = arc.days.find((x) => x.number === d)?.unlocked === heroId ? 1 : 0;
  return talentList(data, heroId)[owned - mine];
}

/** Héros qui vient de débloquer un talent (vote de la veille) : il ne peut pas en recevoir un nouveau le lendemain. */
export function excludedFromVote(arc: Arc, d: number): string | undefined {
  return arc.days.find((x) => x.number === d - 1)?.unlocked ?? undefined;
}

export interface Candidate {
  hero: string;
  /** Exclu d'office (vient de débloquer un talent, ou n'en a plus). */
  excluded?: 'noTalentLeft';
  /** Talent qu'il débloquerait. */
  talent?: string;
}

/**
 * Héros candidats au vote de la journée d (tous, ou ceux d'un camp), dans l'ordre de l'arc, avec le talent qu'ils
 * débloqueraient. Seul un héros qui a tout débloqué est exclu (règle du 03/12/2026 : le plus voté l'emporte).
 */
export function voteCandidates(arc: Arc, d: number, team: TeamId | undefined, data: GameData): Candidate[] {
  return arc.heroes
    .filter((h) => !team || heroTeam(data, h) === team)
    .map((hero) => {
      const talent = nextTalent(arc, d, hero, data);
      return { hero, talent, ...(!talent ? { excluded: 'noTalentLeft' } : {}) } as Candidate;
    });
}

// ------------------------------------------------------------------ réglages et mise en place d'un épisode

/** K.O. cumulés de chaque héros sur les épisodes précédents. */
export function killsBefore(arc: Arc, episodeNumber: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const ep of arc.episodes) {
    if (ep.number >= episodeNumber || !ep.heroKills) continue;
    for (const [hero, k] of Object.entries(ep.heroKills)) out[hero] = (out[hero] ?? 0) + k;
  }
  return out;
}

/** Réglages qui s'appliquent à l'épisode n : sa copie s'il est figé, sinon les réglages courants de l'arc. */
export function settingsFor(arc: Arc, episodeNumber: number): ArcSettings {
  const ep = arc.episodes.find((e) => e.number === episodeNumber);
  return ep?.settings ?? { ...arc.settings, biome: arc.settings.biome ?? arc.biome };
}

/** Données de jeu avec les réglages de la régie appliqués (copie ; l'original n'est pas modifié). */
export function withSettings(data: GameData, s: ArcSettings): GameData {
  const d = structuredClone(data);
  if (s.biome) d.battle.biome = s.biome;
  if (s.armies) d.battle.armies = { ...d.battle.armies, ...s.armies };
  if (s.eventsPerMinute !== undefined) d.battle.events.perMinute = s.eventsPerMinute;
  if (s.eventWeights) {
    d.events = d.events
      .map((e) => (s.eventWeights![e.id] === undefined ? e : { ...e, weight: s.eventWeights![e.id] }))
      .filter((e) => e.weight > 0);
  }
  const g = s.gagChances ?? {};
  if (g.headClash !== undefined) d.battle.gags.headClash.chance = g.headClash;
  if (g.victoryDance !== undefined) d.battle.gags.victoryDance.chance = g.victoryDance;
  if (g.lostWeapon !== undefined) d.battle.gags.lostWeapon.chance = g.lostWeapon;
  return d;
}

/** Équipement caché qui porte un affaiblissement « stats » d'un événement maître du jeu. */
function gmMalus(g: GmEvent, i: number): EquipmentDef | undefined {
  if (g.effect.kind !== 'stats') return undefined;
  const { hp, damage, speed } = g.effect;
  return {
    id: `gm_${g.event}_${g.day}_${i}`,
    label: g.event,
    short: g.event.slice(0, 14),
    visual: 'acc_none',
    innate: true,
    talent: false,
    stats: { hp, damage, speed, mass: 1, size: 1 },
    lifesteal: 0,
    thorns: 0,
  };
}

/** Tout ce qu'il faut pour simuler l'épisode n d'un arc : réglages, héros, talents, événements maître du jeu. */
export function episodeSetup(arc: Arc, n: number, seed: string, data: GameData) {
  const settings = settingsFor(arc, n);
  const d = withSettings(data, settings);
  const upgrades: Record<string, string[]> = {};
  activeGmEvents(arc, n).forEach((g, i) => {
    const malus = gmMalus(g, i);
    if (!malus) return;
    d.equipment.push(malus);
    (upgrades[g.target] ??= []).push(malus.id);
  });
  // Pouvoir du jour : seulement si le héros porte bien ce talent dans cette manche (copie figée ou déblocages).
  const talents = talentsAt(arc, n, data);
  const pod = powerOfDay(arc, n, data);
  const power = pod && talents[pod.recipient]?.includes(pod.talent) ? { hero: pod.recipient, talent: pod.talent } : undefined;
  return {
    data: d,
    setup: { seed, heroes: arcHeroes(arc, data), upgrades, talents, biome: settings.biome, ...(power ? { power } : {}) },
    settings,
    gm: gmAnnouncements(arc, n, data),
  };
}

/** Annonces des événements maître du jeu de l'épisode n, prêtes à afficher. */
export function gmAnnouncements(arc: Arc, n: number, data: GameData): string[] {
  const unlocked = unlockedBefore(arc, n, data);
  return activeGmEvents(arc, n).map((g) => {
    const hero = data.heroes.find((h) => h.id === g.target)?.name ?? g.target;
    const lost = g.effect.kind === 'removeTalent' ? unlocked[g.target]?.at(-1) : undefined;
    const talent = (lost && data.equipment.find((e) => e.id === lost)?.label) ?? '';
    return g.announce.replace(/\{hero\}/g, hero.toUpperCase()).replace(/\{talent\}/g, talent.toUpperCase());
  });
}

/** Journée qui recevra un événement déclenché maintenant : la prochaine à commencer (jamais en cours de journée). */
export function nextGmDay(arc: Arc): number {
  const n = arc.episodes.length + 1;
  return roundOf(n) === 1 ? dayOf(n) : dayOf(n) + 1;
}

/** Copie de l'arc avec un événement maître du jeu déclenché par l'auteur (sur la prochaine journée à commencer). */
export function triggerGmEvent(arc: Arc, eventId: string, target: string, data: GameData): Arc {
  const def = GM_EVENTS.find((g) => g.id === eventId);
  if (!def) throw new Error(`événement inconnu : ${eventId}`);
  if (!arc.heroes.includes(target)) throw new Error(`${target} n'est pas dans l'arc`);
  const day = nextGmDay(arc);
  const first = firstOfDay(day);
  if (def.effect.kind === 'removeTalent' && !(unlockedBefore(arc, first, data)[target]?.length)) throw new Error(`${target} n'a encore aucun talent à perdre`);
  if (activeGmEvents(arc, first).some((g) => g.target === target)) throw new Error(`${target} subit déjà un événement à la journée ${day}`);
  const next = structuredClone(arc);
  next.gmEvents.push({ event: def.id, target, day, duration: def.duration, effect: def.effect, announce: def.announce });
  return next;
}

/** Retire un événement pas encore joué (aucune manche figée de sa journée). */
export function cancelGmEvent(arc: Arc, index: number): Arc {
  const g = arc.gmEvents[index];
  if (!g) throw new Error('événement introuvable');
  if (arc.episodes.some((e) => dayOf(e.number) >= g.day)) throw new Error('événement déjà joué dans une manche figée');
  const next = structuredClone(arc);
  next.gmEvents.splice(index, 1);
  return next;
}

/** Héros de l'arc, avec leur définition (pour lancer un combat). */
export function arcHeroes(arc: Arc, data: GameData) {
  return data.heroes.filter((h) => arc.heroes.includes(h.id));
}

// ------------------------------------------------------------------ vote de la journée (par nom, partagé par la CLI et la régie)

/** Camp d'un héros (celui de son unité de base). */
export function heroTeam(data: GameData, heroId: string): TeamId | undefined {
  const hero = data.heroes.find((h) => h.id === heroId);
  return data.units.find((u) => u.id === hero?.base)?.team;
}

/** Rôle d'un héros (celui de son unité de base). */
export function heroRole(data: GameData, heroId: string): string | undefined {
  const hero = data.heroes.find((h) => h.id === heroId);
  return data.units.find((u) => u.id === hero?.base)?.role;
}

/** Camp perdant d'un combat ou d'une série ; aucun en cas de match nul. */
export function loserOf(winner: TeamId | 'draw' | undefined): TeamId | undefined {
  return winner === 'gnomes' ? 'goblins' : winner === 'goblins' ? 'gnomes' : undefined;
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").toLowerCase();
const ARTICLE = /^(le|la|les|l')\s*/;

/**
 * Noms qui comptent pour un héros dans les commentaires : son nom affiché (thème compris), sans l'article (« Grunch »
 * pour « Le Grunch »), son identifiant, et ses surnoms (heroes.json, aliases). Majuscules et accents ignorés.
 */
export function heroNames(data: GameData, heroId: string, displayName?: string): string[] {
  const hero = data.heroes.find((h) => h.id === heroId);
  const raw = [displayName, hero?.name, heroId.replace(/_/g, ' '), ...(hero?.aliases ?? [])].filter((x): x is string => !!x);
  const out = new Set<string>();
  for (const n of raw) {
    const f = fold(n).trim();
    if (f) out.add(f);
    const bare = f.replace(ARTICLE, '');
    if (bare.length >= 3) out.add(bare);
  }
  return [...out];
}

/**
 * Ordre des numéros de la carte de vote (1 à 6) : les vilains d'abord (rang du haut), puis les lutins, chacun dans
 * l'ordre de l'arc. La carte et le décompte des commentaires utilisent la même fonction.
 */
export function voteOrder(data: GameData, heroIds: readonly string[]): string[] {
  const rank = (id: string) => (heroTeam(data, id) === 'goblins' ? 0 : 1);
  return heroIds.map((id, i) => ({ id, i })).sort((a, b) => rank(a.id) - rank(b.id) || a.i - b.i).map((x) => x.id);
}

/** Héros du décompte avec leurs noms et leur numéro sur la carte de vote (1 = premier de voteOrder). */
export function voteRoster(data: GameData, heroIds: readonly string[], displayName?: (id: string) => string): { id: string; names: string[]; number: number }[] {
  return voteOrder(data, heroIds).map((id, i) => ({ id, names: heroNames(data, id, displayName?.(id)), number: i + 1 }));
}

export interface VoteSource {
  /** Plateforme (tiktok, youtube…) : une voix par personne et par plateforme sur la journée. */
  platform: string;
  /** Export des commentaires des cinq vidéos de la journée sur cette plateforme, un commentaire par ligne. */
  text: string;
}

export interface DayCount {
  /** Voix par héros, toutes plateformes. */
  totals: Record<string, number>;
  /** Voix par plateforme puis par héros. */
  byPlatform: Record<string, Record<string, number>>;
  /** Commentaires lus et commentaires qui citent un héros. */
  comments: number;
  recognized: number;
}

/**
 * Compte les voix des commentaires des cinq vidéos de la journée : le numéro du héros sur la carte de vote (1 à 6,
 * voir voteRoster) ou, à défaut, son nom. Une ligne par commentaire,
 * éventuellement précédée de l'auteur ("auteur<TAB>texte", ou "auteur;texte" si l'auteur ne contient ni chiffre ni
 * espace). Une voix par personne et par plateforme sur la journée, même si elle commente plusieurs vidéos : son dernier
 * commentaire qui cite un héros compte. Un commentaire qui cite plusieurs héros compte pour le premier cité.
 */
export function countDayVotes(sources: readonly VoteSource[], heroes: readonly { id: string; names: readonly string[]; number?: number }[]): DayCount {
  const patterns = heroes.flatMap((h) => [
    ...h.names.filter(Boolean).map((n) => ({ id: h.id, len: n.length, re: new RegExp(`(^|[^a-z0-9])${fold(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[^a-z0-9]|$)`) })),
    // Numéro de la carte de vote : un chiffre seul (« 3 », « #3 », « n°3 », « le 3 ! »), pas « 10/10 » ni « 3,5 ».
    ...(h.number ? [{ id: h.id, len: 1, re: new RegExp(`(^|[^a-z0-9.,])${h.number}(?![0-9]|[.,][0-9])`) }] : []),
  ]);
  const totals: Record<string, number> = Object.fromEntries(heroes.map((h) => [h.id, 0]));
  const byPlatform: Record<string, Record<string, number>> = {};
  let comments = 0;
  let recognized = 0;
  for (const src of sources) {
    const platform = src.platform.trim().toLowerCase() || 'autre';
    const counts = (byPlatform[platform] ??= Object.fromEntries(heroes.map((h) => [h.id, 0])));
    const byAuthor = new Map<string, string>();
    let anonymous = 0;
    for (const line of src.text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      comments++;
      const tab = line.indexOf('\t');
      const semi = line.indexOf(';');
      const sep = tab > 0 ? tab : semi > 0 && !/[\s\d]/.test(line.slice(0, semi)) ? semi : -1;
      const author = sep > 0 ? line.slice(0, sep).trim().toLowerCase() : `#${anonymous++}`;
      // Export à plusieurs colonnes (auteur, texte, likes…) : seul le texte compte.
      const rest = sep > 0 ? line.slice(sep + 1) : line;
      const body = fold(sep > 0 && sep === tab ? rest.split('\t')[0] : rest);
      let best: { id: string; at: number; len: number } | undefined;
      for (const p of patterns) {
        const m = p.re.exec(body);
        if (!m) continue;
        const at = m.index + m[1].length;
        if (!best || at < best.at || (at === best.at && p.len > best.len)) best = { id: p.id, at, len: p.len };
      }
      if (!best) continue;
      recognized++;
      byAuthor.set(author, best.id);
    }
    for (const id of byAuthor.values()) {
      counts[id]++;
      totals[id]++;
    }
  }
  return { totals, byPlatform, comments, recognized };
}

/** K.O. de chaque héros sur les manches de la journée (départage des égalités de voix). */
export function dayKills(arc: Arc, d: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const ep of dayEpisodes(arc, d)) for (const [hero, k] of Object.entries(ep.heroKills ?? {})) out[hero] = (out[hero] ?? 0) + k;
  return out;
}

export interface Attribution {
  /** Camp qui a perdu la série (affichage). */
  team: TeamId;
  /** Tous les héros, du plus au moins cité (égalité : le plus de K.O. sur la journée, puis l'ordre de l'arc). */
  ranking: (Candidate & { votes: number; kills: number })[];
  /** Le plus cité qui peut recevoir un talent ; absent si tous sont exclus. */
  winner?: string;
  /** Le héros récompensé n'a reçu aucune voix (il l'emporte au départage). */
  noVotes?: boolean;
  /** Héros imposé par l'auteur (égalité, correction) plutôt que le plus voté. */
  chosen?: boolean;
}

/** Attribution du talent de la journée d : le héros le plus cité, tous camps confondus (sauf s'il a tout débloqué). */
export function dayAttribution(arc: Arc, d: number, votes: Record<string, number>, data: GameData, chosen?: string): Attribution {
  const day = arc.days.find((x) => x.number === d);
  const team = loserOf(day?.winner);
  if (!day || !team) throw new Error(`la journée ${d} n'est pas terminée (${ROUNDS_PER_DAY} manches)`);
  const kills = dayKills(arc, d);
  const ranking = voteCandidates(arc, d, undefined, data)
    .map((c, order) => ({ ...c, votes: votes[c.hero] ?? 0, kills: kills[c.hero] ?? 0, order }))
    .sort((a, b) => b.votes - a.votes || b.kills - a.kills || a.order - b.order)
    .map(({ order: _order, ...c }) => c);
  if (chosen) {
    // Choix de l'auteur : le public a désigné ce héros (de n'importe quel camp) ; il lui faut un talent à débloquer.
    if (!arc.heroes.includes(chosen)) throw new Error(`${chosen} n'est pas un héros de l'arc`);
    if (!nextTalent(arc, d, chosen, data)) throw new Error(`${chosen} n'a plus de talent à débloquer`);
    return { team, ranking, winner: chosen, chosen: true };
  }
  const best = ranking.find((c) => !c.excluded);
  return { team, ranking, ...(best ? { winner: best.hero, ...(best.votes === 0 ? { noVotes: true } : {}) } : {}) };
}

/** Journée dont les cinq manches sont jouées et dont le vote n'est pas encore validé. */
export function pendingDay(arc: Arc): Day | undefined {
  return arc.days.find((d) => !d.closed && d.winner);
}

/** Copie de l'arc avec le vote de la journée d validé (voix par héros et par plateforme). */
export function recordDayVote(arc: Arc, d: number, votes: Record<string, number>, data: GameData, byPlatform?: Record<string, Record<string, number>>, chosen?: string): { arc: Arc; attribution: Attribution } {
  const day = arc.days.find((x) => x.number === d);
  if (!day?.winner) throw new Error(`la journée ${d} n'est pas terminée (${ROUNDS_PER_DAY} manches)`);
  if (day.closed) throw new Error(`le vote de la journée ${d} est déjà validé (l'annuler d'abord)`);
  if (arc.episodes.some((e) => dayOf(e.number) > d)) throw new Error(`la journée ${d + 1} a commencé : vote non modifiable`);
  for (const [hero, v] of Object.entries(votes)) {
    if (!arc.heroes.includes(hero)) throw new Error(`héros inconnu dans le vote : ${hero}`);
    if (!Number.isInteger(v) || v < 0) throw new Error(`voix invalides pour ${hero} : ${v}`);
  }
  const attribution = dayAttribution(arc, d, votes, data, chosen);
  const next = structuredClone(arc);
  const target = next.days.find((x) => x.number === d)!;
  target.votes = { ...votes };
  if (byPlatform) target.byPlatform = structuredClone(byPlatform);
  target.unlocked = attribution.winner ?? null;
  target.closed = true;
  if (attribution.chosen) target.chosen = true;
  else delete target.chosen;
  return { arc: next, attribution };
}

/**
 * Dernière journée figée qu'on peut défaire (mauvaise manip) : ses manches sont retirées de l'arc, tant que son vote
 * n'est pas validé (l'annuler d'abord). Rend son numéro, ou undefined.
 */
export function undoableDay(arc: Arc): number | undefined {
  const last = arc.episodes.at(-1);
  if (!last) return undefined;
  const d = dayOf(last.number);
  return arc.days.find((x) => x.number === d)?.closed ? undefined : d;
}

/** Copie de l'arc sans les manches de sa dernière journée figée (ni son bilan) : à recomposer et refiger. */
export function unfreezeDay(arc: Arc): Arc {
  const d = undoableDay(arc);
  if (d === undefined) throw new Error(arc.episodes.length ? 'le vote de la dernière journée est validé : l’annuler d’abord' : 'aucune journée figée');
  const next = structuredClone(arc);
  next.episodes = next.episodes.filter((e) => dayOf(e.number) !== d);
  next.days = next.days.filter((x) => x.number !== d);
  return next;
}

/** Le vote de la journée d peut être annulé tant que la journée suivante n'a pas commencé. */
export function canCancelVote(arc: Arc, d: number): boolean {
  return !!arc.days.find((x) => x.number === d)?.closed && !arc.episodes.some((e) => dayOf(e.number) > d);
}

/** Copie de l'arc avec le vote de la journée d annulé (refusé si la journée suivante a commencé). */
export function cancelVote(arc: Arc, d: number): Arc {
  if (!arc.days.find((x) => x.number === d)?.closed) throw new Error(`la journée ${d} n'a pas de vote validé`);
  if (!canCancelVote(arc, d)) throw new Error(`la journée ${d + 1} a déjà commencé avec le talent de la journée ${d} : vote non annulable`);
  const next = structuredClone(arc);
  const target = next.days.find((x) => x.number === d)!;
  Object.assign(target, { votes: null, unlocked: null, closed: false });
  delete target.chosen;
  delete target.byPlatform;
  return next;
}

export interface PreviousVote {
  /** Héros qui a débloqué son talent (id). */
  recipient: string;
  /** Son camp : celui qui a perdu la série de la veille. */
  team: TeamId;
  /** Talent débloqué (id d'équipement marqué talent). */
  talent: string;
  /** Score de la série de la veille. */
  score?: Score;
  /** Voix de la veille par héros (id), pour le tableau des votes de l'écran concept. */
  votes?: Record<string, number>;
}

/** Vote de la veille, à révéler dans la première manche de la journée ; null ailleurs ou s'il n'y en a pas. */
export function previousVote(arc: Arc, n: number, data: GameData): PreviousVote | null {
  if (roundOf(n) !== 1) return null;
  return voteOfDay(arc, dayOf(n) - 1, n, data);
}

/**
 * Pouvoir de la journée de la manche n (écran concept) : le talent donné par le dernier vote validé avec un gagnant,
 * la veille en principe, sinon le plus récent avant (vote de la veille pas encore validé : on garde le dernier pouvoir
 * reçu, Clément 03/12/2026) ; valable dans les cinq manches. null si aucun vote n'a encore donné de pouvoir.
 */
export function powerOfDay(arc: Arc, n: number, data: GameData): PreviousVote | null {
  for (let d = dayOf(n) - 1; d >= 1; d--) {
    const v = voteOfDay(arc, d, n, data);
    if (v) return v;
  }
  return null;
}

/** Le vote de la journée d (héros, talent, score, voix), vu depuis la manche n ; null sans gagnant. */
function voteOfDay(arc: Arc, d: number, n: number, data: GameData): PreviousVote | null {
  const day = arc.days.find((x) => x.number === d);
  const team = day?.unlocked ? heroTeam(data, day.unlocked) : undefined;
  // Talent gagné : celui qu'il a maintenant et qu'il n'avait pas pendant la journée d (copie figée de ses manches ;
  // l'ordre de talents.json a pu changer depuis), sinon le dernier de sa liste.
  const now = day?.unlocked ? (unlockedBefore(arc, n, data)[day.unlocked] ?? []) : [];
  const during = day?.unlocked ? (arc.episodes.find((e) => dayOf(e.number) === d)?.talents[day.unlocked] ?? unlockedBefore(arc, firstOfDay(d), data)[day.unlocked] ?? []) : [];
  const talent = now.find((t) => !during.includes(t)) ?? now.at(-1);
  if (!day?.unlocked || !team || !talent) return null;
  return { recipient: day.unlocked, team, talent, score: { ...day.score }, ...(day.votes ? { votes: { ...day.votes } } : {}) };
}

/**
 * Upgrades saisies à la main (?up=, essais d'équilibrage) : refuse un héros ou un équipement inconnu
 * avec un message clair, et retire les doublons (une upgrade ne se cumule pas avec elle-même).
 */
export function normalizeUpgrades(raw: Record<string, readonly string[]>, data: GameData): Record<string, string[]> {
  const known = data.equipment.map((e) => e.id);
  const out: Record<string, string[]> = {};
  for (const [hero, list] of Object.entries(raw)) {
    if (!data.heroes.some((h) => h.id === hero)) throw new Error(`héros inconnu : ${hero} (connus : ${data.heroes.map((h) => h.id).join(', ')})`);
    for (const up of list) if (!known.includes(up)) throw new Error(`upgrade inconnue pour ${hero} : ${up} (connues : ${known.join(', ')})`);
    out[hero] = [...new Set(list)];
  }
  return out;
}

/** Upgrades votables d'un pool (anciens arcs, aperçus) : jamais une capacité propre ni un talent. */
export function votablePool(arc: { upgrades?: readonly string[] }, data: GameData) {
  const pool = arc.upgrades;
  return data.equipment.filter((e) => !e.innate && !e.talent && (pool ? pool.includes(e.id) : !e.pack));
}
