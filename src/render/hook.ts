// Scénette d'ouverture, le hook (brief « Lot hook, DA et lisibilité », chantier 3).
//
// Ramenée à ≈ 4 s (audit de rétention du 30/11/2026) :
// 1. Plan serré : les deux personnages prennent plus de la moitié de la largeur, titre discret « L'Arène de l'Avent — Jour N ».
// 2. Deux répliques d'environ 1,2 s, enchaînées sans pause, sur une petite boîte à musique.
// 3. L'ombre du projectile grandit au sol pendant la deuxième réplique ; il tombe sur l'un d'eux, K.O. cartoon (vrille,
//    étoiles), coupure nette du son.
// 4. Court silence.
// 5. Dézoom sur toute l'arène (déjà en place, compteur compris), riff de combat calé pile dessus : la bagarre éclate.
// Les scénettes sont des données (src/data/scenettes.json) : en ajouter une ne demande aucun code.
// Uniquement visuel : les deux personnages sont des unités du combat déplacées par leurs décalages d'affichage,
// la simulation ne bouge pas (le K.O. du hook est un gag, l'unité retombe dans son camp et se bat normalement).
import { z } from 'zod';
import raw from '../data/scenettes.json';
import type { FieldRect, Unit } from '../sim/types';
import type { Staging } from './manifest';
import { randAt } from './random';

const Team = z.enum(['gnomes', 'goblins']);
export const ScenetteSchema = z.object({
  id: z.string(),
  label: z.string().optional(),
  cast: z
    .array(z.object({ team: Team, unit: z.string().optional(), hero: z.string().optional() }))
    .length(2),
  lines: z.array(z.object({ by: z.union([z.literal(0), z.literal(1)]), text: z.string().min(1) })).min(1).max(3),
  gag: z.object({
    projectile: z.string().default('charbon'),
    from: z.enum(['left', 'right', 'top']).default('left'),
    target: z.union([z.literal(0), z.literal(1)]).default(1),
  }),
  /** Titre affiché au dézoom, avant « BAGARRE GÉNÉRALE ! » (sinon celui du thème, staging.hook.cry). */
  cry: z.string().optional(),
});
export type Scenette = z.infer<typeof ScenetteSchema>;

const FileSchema = z.record(z.string(), z.unknown());

/** Scénettes d'un thème (celles du thème de base s'il n'en a pas). Une entrée invalide fait échouer le chargement. */
export function scenettesFor(theme: string | undefined): Scenette[] {
  const file = FileSchema.parse(raw);
  const list = (theme && Array.isArray(file[theme]) ? file[theme] : file.base) ?? [];
  return z.array(ScenetteSchema).parse(list);
}

/**
 * La scénette du jour : celle choisie dans la régie (id), sinon elle tourne avec le numéro de l'épisode,
 * sinon (aperçu sans arc) tirée par la seed. Undefined si le thème n'en a aucune.
 */
export function pickScenette(list: readonly Scenette[], wanted: string | undefined, episode: number | undefined): Scenette | undefined {
  if (!list.length) return undefined;
  const chosen = wanted && list.find((s) => s.id === wanted);
  if (chosen) return chosen;
  if (episode) return list[(episode - 1) % list.length];
  return list[Math.floor(randAt(7, 0x5ce7e) * list.length)];
}

/** Projectiles nommés des scénettes → effet du manifeste (sprite du charbon, de la boule de Noël, du cadeau). */
export const PROJECTILES: Record<string, string> = { charbon: 'arrow_goblins', boule: 'arrow_gnomes', cadeau: 'gift' };

export interface HookLine {
  /** Indice du personnage dans le cast. */
  by: 0 | 1;
  text: string;
  /** Début et durée (ms depuis la première réplique). */
  at: number;
  ms: number;
}

/** Calendrier des répliques. */
export function planLines(s: Scenette, cfg: Staging['hook']): HookLine[] {
  let at = 0;
  return s.lines.slice(0, cfg.maxLines).map((l) => {
    // Espace insécable devant ! ? : ; (sinon le retour à la ligne peut laisser un « ! » seul).
    const text = l.text.replace(/ ([!?:;])/g, ' $1');
    const ms = Math.round(cfg.lineMs + cfg.perCharMs * text.length);
    const line = { by: l.by, text, at, ms };
    at += ms + cfg.gapMs;
    return line;
  });
}

/** Repères de la scénette (ms depuis la première image). */
export function hookTimeline(lines: readonly HookLine[], cfg: Staging['hook'], cry?: string) {
  const last = lines[lines.length - 1];
  const talk = last ? last.at + last.ms : 0;
  const impact = talk + cfg.impactMs;
  const dezoom = impact + cfg.silenceMs;
  // Avec un titre au dézoom (« LE PÈRE NOËL A DISPARU »), puis « BAGARRE GÉNÉRALE ! », le combat attend le second carton.
  const brawl = cry ? dezoom + cfg.cryMs : dezoom;
  const fight = Math.max(dezoom + cfg.returnMs, cry ? brawl + cfg.brawlMs : 0);
  return { talk, impact, launch: Math.max(0, impact - cfg.flightMs), dezoom, brawl, fight };
}

/** Le héros nommé (id ou nom affiché, le thème renomme les héros de base). */
function isHero(u: Unit, hero: string): boolean {
  const h = hero.toLowerCase();
  return u.hero?.id === h || u.hero?.name.toLowerCase() === h;
}

/**
 * Les deux personnages : pour chaque rôle du cast, l'unité vivante qui correspond (héros nommé, type de troupe,
 * sinon une troupe du camp), la plus proche du centre ; jamais deux fois la même. Undefined si un rôle est introuvable.
 */
export function castActors(s: Scenette, units: readonly Unit[], field: FieldRect): [Unit, Unit] | undefined {
  const cx = field.x + field.width / 2;
  const cy = field.y + field.height / 2;
  const used = new Set<number>();
  const out: Unit[] = [];
  for (const role of s.cast) {
    const pool = units.filter(
      (u) => u.state !== 'dead' && u.team === role.team && !used.has(u.index) && (role.hero ? isHero(u, role.hero) : !u.hero && (!role.unit || u.defId === role.unit)),
    );
    // Type de troupe absent de l'armée : une troupe du camp fera l'affaire.
    const fallback = role.hero ? [] : units.filter((u) => u.state !== 'dead' && u.team === role.team && !u.hero && !used.has(u.index));
    const list = pool.length ? pool : fallback;
    if (!list.length) return undefined;
    const best = list.reduce((b, u) => (Math.hypot(u.x - cx, u.y - cy) < Math.hypot(b.x - cx, b.y - cy) ? u : b));
    used.add(best.index);
    out.push(best);
  }
  return [out[0], out[1]];
}
