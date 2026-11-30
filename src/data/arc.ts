// Arcs et épisodes : l'état du feuilleton. Un arc est un fichier JSON versionné.
// Talents cachés (brief du 30/11/2026) : à chaque épisode officiel, le public vote pour un héros du camp perdant,
// qui débloque son prochain talent (src/data/talents.json, dans l'ordre) à l'épisode suivant. L'état des talents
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
  /** Durée en épisodes. */
  duration: z.number().int().positive(),
});
export type GmEventDef = z.infer<typeof GmEventDefSchema>;
export const GM_EVENTS: GmEventDef[] = z.array(GmEventDefSchema).parse(gmCatalog);

/**
 * Événement déclenché par l'auteur, enregistré dans l'arc : copie de l'effet, de l'annonce et de la durée au moment
 * du déclenchement, pour que l'épisode reste rejouable même si le catalogue change ensuite.
 */
export const GmEventSchema = z.object({
  event: id,
  target: id,
  /** Premier épisode touché. */
  episode: z.number().int().positive(),
  duration: z.number().int().positive(),
  effect: GmEffectSchema,
  announce: z.string(),
});
export type GmEvent = z.infer<typeof GmEventSchema>;

// ------------------------------------------------------------------ épisodes et arcs

export const EpisodeSchema = z.object({
  number: z.number().int().positive(),
  seed: z.string(),
  /**
   * Résultat attendu, vérifié à la planification (même seed + même état = même combat).
   * Match nul : pas de camp perdant, donc pas de vote ; un tel épisode ne peut pas être figé (choisir une autre seed).
   */
  winner: z.union([TeamId, z.literal('draw')]),
  duration: z.number().positive(),
  /**
   * Héros proposés au vote, numérotés 1, 2, 3 dans cet ordre : ceux du camp perdant, sans celui qui vient de
   * débloquer un talent ni ceux qui n'en ont plus. Un seul : talent débloqué d'office ; aucun : pas de vote.
   */
  candidates: z.array(id).max(3),
  /** Voix par héros (même ordre), une fois le vote compté. */
  votes: z.array(z.number().int().min(0)).nullable().default(null),
  /** Héros qui débloque son prochain talent à l'épisode suivant. */
  unlocked: id.nullable().default(null),
  /** Talents actifs de chaque héros pendant ce combat (ids), malédictions comprises : copie pour rejouer à l'identique. */
  talents: z.record(id, z.array(id)).default({}),
  publishedAt: z.string().optional(),
  /** K.O. de chaque héros dans ce combat (statistiques cumulées de l'arc). */
  heroKills: z.record(z.string(), z.number().int().min(0)).optional(),
  endType: EndType.optional(),
  /** Réglages au moment où l'épisode a été figé. */
  settings: ArcSettingsSchema.optional(),
});
export type Episode = z.infer<typeof EpisodeSchema>;

/** Réglages de publication : une journée = un épisode officiel (le vote) et ses satellites. */
export const PublishingSchema = z.object({
  /** Heure de clôture du vote quotidien (HH:MM, heure de l'auteur). */
  voteClose: z.string().regex(/^\d{2}:\d{2}$/).default('18:00'),
  /** Vidéos satellites par jour (entraînement, replay, gag). */
  satellites: z.number().int().min(0).max(10).default(2),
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
  /** Réglages courants de la régie, appliqués au prochain épisode. */
  settings: ArcSettingsSchema.default({}),
  publishing: PublishingSchema.default({}),
  /** Événements maître du jeu déclenchés par l'auteur. */
  gmEvents: z.array(GmEventSchema).default([]),
  episodes: z.array(EpisodeSchema).default([]),
});
export type Arc = z.infer<typeof ArcSchema>;

export function parseArc(raw: unknown, data: GameData): Arc {
  const legacy = (raw as { episodes?: { options?: unknown }[] } | undefined)?.episodes?.some((e) => e && 'options' in e && !('candidates' in e));
  if (legacy) throw new Error('Arc à l’ancien format (vote pour une upgrade) : les arcs votent désormais pour un héros (talents cachés). Repartir d’un arc sans épisode.');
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
    if (ep.winner === 'draw') problems.push(`épisode ${ep.number} : match nul, pas de camp perdant pour le vote (choisir une autre seed)`);
    const loser = loserOf(ep.winner);
    for (const c of ep.candidates) {
      if (!arc.heroes.includes(c)) problems.push(`épisode ${ep.number} : ${c} n'est pas dans l'arc`);
      else if (heroTeam(data, c) !== loser) problems.push(`épisode ${ep.number} : ${c} n'est pas dans le camp perdant`);
    }
    if (new Set(ep.candidates).size !== ep.candidates.length) problems.push(`épisode ${ep.number} : héros proposé deux fois`);
    if (ep.unlocked && !ep.candidates.includes(ep.unlocked)) problems.push(`épisode ${ep.number} : ${ep.unlocked} ne faisait pas partie du vote`);
    if (ep.votes && ep.votes.length !== ep.candidates.length) problems.push(`épisode ${ep.number} : ${ep.votes.length} comptes de voix pour ${ep.candidates.length} héros`);
    for (const [hero, list] of Object.entries(ep.talents))
      for (const t of list) if (!data.equipment.some((e) => e.id === t && e.talent)) problems.push(`épisode ${ep.number} : talent inconnu ${t} (${hero})`);
  });
  if (problems.length) throw new Error(`Arc ${arc.id} incohérent :\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  return arc;
}

// ------------------------------------------------------------------ talents

/** Liste complète d'un héros : ses talents dans l'ordre, puis sa réserve. */
export function talentList(data: GameData, heroId: string): string[] {
  const t = data.talents[heroId];
  return t ? [...t.talents, ...t.reserve] : [];
}

/** Talents débloqués par chaque héros avant l'épisode n (votes des épisodes précédents), sans les malédictions. */
export function unlockedBefore(arc: Arc, n: number, data: GameData): Record<string, string[]> {
  const count: Record<string, number> = {};
  for (const ep of arc.episodes) if (ep.number < n && ep.unlocked) count[ep.unlocked] = (count[ep.unlocked] ?? 0) + 1;
  return Object.fromEntries(Object.entries(count).map(([hero, k]) => [hero, talentList(data, hero).slice(0, k)]));
}

/** Événements maître du jeu en cours à l'épisode n. */
export function activeGmEvents(arc: Arc, n: number): GmEvent[] {
  return arc.gmEvents.filter((g) => g.episode <= n && n < g.episode + g.duration);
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

/** Talent qu'un héros débloquerait en gagnant le vote de l'épisode n ; undefined s'il n'en a plus. */
export function nextTalent(arc: Arc, n: number, heroId: string, data: GameData): string | undefined {
  const owned = unlockedBefore(arc, n + 1, data)[heroId]?.length ?? 0;
  return talentList(data, heroId)[owned];
}

/** Héros qui vient de débloquer un talent (vote de l'épisode n-1) : il ne peut pas être proposé au vote de l'épisode n. */
export function excludedFromVote(arc: Arc, n: number): string | undefined {
  return arc.episodes.find((e) => e.number === n - 1)?.unlocked ?? undefined;
}

export interface Candidate {
  hero: string;
  /** Exclu d'office (vient de débloquer un talent, ou n'en a plus) ; la régie peut le remettre à la main. */
  excluded?: 'justUnlocked' | 'noTalentLeft';
  /** Talent qu'il débloquerait. */
  talent?: string;
}

/**
 * Héros du camp perdant pour le vote de l'épisode n, dans l'ordre de l'arc, avec la règle d'exclusion indiquée.
 * Match nul : aucun.
 */
export function voteCandidates(arc: Arc, n: number, winner: TeamId | 'draw', data: GameData): Candidate[] {
  const loser = loserOf(winner);
  if (!loser) return [];
  const just = excludedFromVote(arc, n);
  return arc.heroes
    .filter((h) => heroTeam(data, h) === loser)
    .map((hero) => {
      const talent = nextTalent(arc, n, hero, data);
      const excluded = hero === just ? 'justUnlocked' : !talent ? 'noTalentLeft' : undefined;
      return { hero, talent, ...(excluded ? { excluded } : {}) } as Candidate;
    });
}

/** Héros proposés par défaut : les candidats non exclus (au plus 3). */
export function defaultCandidates(arc: Arc, n: number, winner: TeamId | 'draw', data: GameData): string[] {
  return voteCandidates(arc, n, winner, data)
    .filter((c) => !c.excluded)
    .slice(0, 3)
    .map((c) => c.hero);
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
    id: `gm_${g.event}_${g.episode}_${i}`,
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
  return {
    data: d,
    setup: { seed, heroes: arcHeroes(arc, data), upgrades, talents: talentsAt(arc, n, data), biome: settings.biome },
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

/** Copie de l'arc avec un événement maître du jeu déclenché par l'auteur (sur le prochain épisode à figer). */
export function triggerGmEvent(arc: Arc, eventId: string, target: string, data: GameData): Arc {
  const def = GM_EVENTS.find((g) => g.id === eventId);
  if (!def) throw new Error(`événement inconnu : ${eventId}`);
  if (!arc.heroes.includes(target)) throw new Error(`${target} n'est pas dans l'arc`);
  const episode = arc.episodes.length + 1;
  if (def.effect.kind === 'removeTalent' && !(unlockedBefore(arc, episode, data)[target]?.length)) throw new Error(`${target} n'a encore aucun talent à perdre`);
  if (activeGmEvents(arc, episode).some((g) => g.target === target)) throw new Error(`${target} subit déjà un événement à l'épisode ${episode}`);
  const next = structuredClone(arc);
  next.gmEvents.push({ event: def.id, target, episode, duration: def.duration, effect: def.effect, announce: def.announce });
  return next;
}

/** Retire un événement pas encore joué (aucun épisode figé ne l'a vu). */
export function cancelGmEvent(arc: Arc, index: number): Arc {
  const g = arc.gmEvents[index];
  if (!g) throw new Error('événement introuvable');
  if (arc.episodes.some((e) => e.number >= g.episode)) throw new Error('événement déjà joué dans un épisode figé');
  const next = structuredClone(arc);
  next.gmEvents.splice(index, 1);
  return next;
}

/** Héros de l'arc, avec leur définition (pour lancer un combat). */
export function arcHeroes(arc: Arc, data: GameData) {
  return data.heroes.filter((h) => arc.heroes.includes(h.id));
}

// ------------------------------------------------------------------ vote

/**
 * Héros gagnant d'un vote. Égalité de voix : le plus petit numéro l'emporte (règle fixe et déterministe). Refuse un
 * vote sans aucune voix et des comptes qui ne correspondent pas aux héros proposés.
 */
export function voteWinner(options: readonly string[], votes: readonly number[]): string {
  if (votes.length !== options.length) throw new Error(`${votes.length} comptes de voix pour ${options.length} options`);
  if (votes.some((v) => !Number.isInteger(v) || v < 0)) throw new Error(`comptes de voix invalides : ${votes.join(', ')}`);
  if (!votes.some((v) => v > 0)) throw new Error('aucune voix comptée : vote refusé (vérifier les comptes ou l’export des commentaires)');
  let best = 0;
  for (let i = 1; i < votes.length; i++) if (votes[i] > votes[best]) best = i;
  return options[best];
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Compte les votes d'un export de commentaires (épisode officiel et satellites mis bout à bout) : un commentaire
 * par ligne, éventuellement précédé de l'auteur ("auteur<TAB>texte", ou "auteur;texte" si l'auteur ne contient ni
 * chiffre ni espace). Une voix par auteur (la dernière), toutes vidéos confondues. Un commentaire compte s'il cite
 * un numéro isolé de 1 à n, ou à défaut le nom d'un des héros proposés (`names[i]` : noms acceptés pour le héros i).
 */
export function countVotes(text: string, optionCount: number, names: readonly (readonly string[])[] = []): number[] {
  const byAuthor = new Map<string, number>();
  let anonymous = 0;
  const counts = Array<number>(optionCount).fill(0);
  const patterns = names.map((list) => list.filter(Boolean).map((n) => new RegExp(`(^|[^a-z0-9])${fold(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`)));
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const tab = line.indexOf('\t');
    const semi = line.indexOf(';');
    const sep = tab > 0 ? tab : semi > 0 && !/[\s\d]/.test(line.slice(0, semi)) ? semi : -1;
    const author = sep > 0 ? line.slice(0, sep).trim().toLowerCase() : `#${anonymous++}`;
    // Export à plusieurs colonnes (auteur, texte, likes…) : seul le texte compte.
    const rest = sep > 0 ? line.slice(sep + 1) : line;
    const body = sep > 0 && sep === tab ? rest.split('\t')[0] : rest;
    const match = body.match(/(?<![\d])([1-9])(?![\d])/);
    if (match) {
      const choice = Number(match[1]);
      if (choice >= 1 && choice <= optionCount) byAuthor.set(author, choice - 1);
      continue;
    }
    const folded = fold(body);
    const hit = patterns.findIndex((list) => list.some((re) => re.test(folded)));
    if (hit >= 0 && hit < optionCount) byAuthor.set(author, hit);
  }
  for (const choice of byAuthor.values()) counts[choice]++;
  return counts;
}

// ------------------------------------------------------------------ boucle de vote (partagée par la CLI et la régie)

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

/** Camp perdant d'un combat ; aucun en cas de match nul (pas de vote). */
export function loserOf(winner: TeamId | 'draw'): TeamId | undefined {
  return winner === 'gnomes' ? 'goblins' : winner === 'goblins' ? 'gnomes' : undefined;
}

/** Le vote de l'épisode n peut être annulé tant qu'aucun épisode suivant n'est figé. */
export function canCancelVote(arc: Arc, n: number): boolean {
  const ep = arc.episodes.find((e) => e.number === n);
  return !!ep?.unlocked && !arc.episodes.some((e) => e.number > n);
}

/** Copie de l'arc avec le vote de l'épisode n annulé (refusé si un épisode suivant est déjà figé). */
export function cancelVote(arc: Arc, n: number): Arc {
  const ep = arc.episodes.find((e) => e.number === n);
  if (!ep?.unlocked) throw new Error(`l'épisode ${n} n'a pas de vote compté`);
  if (!canCancelVote(arc, n)) throw new Error(`l'épisode ${n + 1} est déjà figé avec le talent de l'épisode ${n} : vote non annulable`);
  const next = structuredClone(arc);
  const target = next.episodes.find((e) => e.number === n)!;
  target.votes = null;
  target.unlocked = null;
  return next;
}

/** Copie de l'arc avec le vote de l'épisode n compté. */
export function recordVote(arc: Arc, n: number, votes: number[]): { arc: Arc; winner: string } {
  const ep = arc.episodes.find((e) => e.number === n);
  if (!ep) throw new Error(`épisode ${n} introuvable`);
  if (arc.episodes.some((e) => e.number > n)) throw new Error(`l'épisode ${n + 1} est déjà figé : vote non modifiable`);
  const winner = voteWinner(ep.candidates, votes);
  const next = structuredClone(arc);
  const target = next.episodes.find((e) => e.number === n)!;
  target.votes = [...votes];
  target.unlocked = winner;
  return { arc: next, winner };
}

export interface PreviousVote {
  /** Héros qui a débloqué son talent (id). */
  recipient: string;
  team: TeamId;
  /** Talent débloqué (id d'équipement marqué talent). */
  talent: string;
  /** Héros proposés au vote (ids), dans l'ordre des numéros. */
  candidates: string[];
  /** Voix par héros (même ordre) ; null pour un talent débloqué d'office. */
  votes: number[] | null;
}

/** Vote de l'épisode n-1, à révéler au début de l'épisode n ; null s'il n'y en a pas (ép. 1, vote pas encore compté). */
export function previousVote(arc: Arc, n: number, data: GameData): PreviousVote | null {
  const ep = arc.episodes.find((e) => e.number === n - 1);
  const team = ep?.unlocked ? heroTeam(data, ep.unlocked) : undefined;
  const talent = ep?.unlocked ? unlockedBefore(arc, n, data)[ep.unlocked]?.at(-1) : undefined;
  if (!ep?.unlocked || !team || !talent) return null;
  return { recipient: ep.unlocked, team, talent, candidates: [...ep.candidates], votes: ep.votes ? [...ep.votes] : null };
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
