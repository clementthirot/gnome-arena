// Manifeste de publication d'une journée rendue (npm run render) : une entrée par vidéo, textes de chaque plateforme
// remplis depuis le gabarit src/data/publication.json (modifiable sans toucher au code). Le champ url reste vide :
// il sera rempli à l'étape de dépôt en ligne (puis programmation Buffer).
import { z } from 'zod';
import type { GameData } from '../data';
import { dayOf, isDecisive, powerOfDay, roundOf, ROUNDS_PER_DAY, scoreBefore, type Arc } from '../data/arc';
import type { TeamId } from '../data/schema';
import raw from '../data/publication.json';
import { roundTime } from './publish';

const Lines = z.union([z.string(), z.array(z.string())]).transform((v) => (Array.isArray(v) ? v.join('\n') : v));

export const PublicationTemplateSchema = z.object({
  question: z.string(),
  youtubeTitle: z.string(),
  youtubeDescription: Lines,
  tiktok: Lines,
  instagram: Lines,
});
export type PublicationTemplate = z.infer<typeof PublicationTemplateSchema>;

export const publicationTemplate: PublicationTemplate = PublicationTemplateSchema.parse(raw);

export interface RenderedVideo {
  /** Numéro de l'épisode dans l'arc. */
  number: number;
  file: string;
  /** Durée (s). */
  duration: number;
}

export interface PublicationEntry {
  file: string;
  day: number;
  round: number;
  episode: number;
  seed: string;
  duration: number;
  hero: string;
  question: string;
  /** Heure de sortie prévue (HH:MM, réglages de publication de l'arc). */
  heure: string;
  /** Adresse publique de la vidéo, remplie au dépôt. */
  url: string;
  /** Affiche de couverture (affiche.html), à côté de la vidéo ; absente si elle n'a pas pu être faite. */
  cover?: string;
  texts: { youtubeTitle: string; youtubeDescription: string; tiktok: string; instagram: string };
}

/** Remplace les {champs} connus ; un champ inconnu reste tel quel (visible à la relecture). */
export function fill(text: string, values: Record<string, string | number>): string {
  return text.replace(/\{([a-z_]+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all));
}

export function publicationEntries(
  arc: Arc,
  videos: readonly RenderedVideo[],
  data: GameData,
  teams: Record<TeamId, string>,
  template: PublicationTemplate = publicationTemplate,
): PublicationEntry[] {
  const name = (id: string) => data.heroes.find((h) => h.id === id)?.name ?? id;
  return videos.map((v) => {
    const n = v.number;
    const ep = arc.episodes.find((e) => e.number === n);
    const before = scoreBefore(arc, n);
    const r = roundOf(n);
    const base = `Jour ${dayOf(n)}, manche ${r}/${ROUNDS_PER_DAY}`;
    const power = powerOfDay(arc, n, data);
    const heroes = arc.heroes.map(name).join(', ');
    const hero = power ? name(power.recipient) : heroes;
    const values = {
      entete: isDecisive(n, before) ? `MATCH DÉCISIF ! ${base}` : base,
      jour: dayOf(n),
      manche: r,
      manches: ROUNDS_PER_DAY,
      lutins: teams.gnomes,
      vilains: teams.goblins,
      score_lutins: before.gnomes,
      score_vilains: before.goblins,
      heros: hero,
      heros_liste: heroes,
      question: template.question,
      cloture: arc.publishing.voteClose.replace(':', ' h '),
      hashtags: arc.publishing.hashtags,
      titre_arc: arc.title,
    };
    return {
      file: v.file,
      day: dayOf(n),
      round: r,
      episode: n,
      seed: ep?.seed ?? '',
      duration: Math.round(v.duration * 100) / 100,
      hero,
      question: template.question,
      heure: roundTime(arc, n),
      url: '',
      texts: {
        youtubeTitle: fill(template.youtubeTitle, values),
        youtubeDescription: fill(template.youtubeDescription, values),
        tiktok: fill(template.tiktok, values),
        instagram: fill(template.instagram, values),
      },
    };
  });
}

/** Les mêmes textes, lisibles et prêts à copier (publication à la main). */
export function descriptionsText(entries: readonly PublicationEntry[]): string {
  const rule = '='.repeat(60);
  return entries
    .map((e) =>
      [
        rule,
        `${e.file} — jour ${e.day}, manche ${e.round} — sortie ${e.heure || '?'} — ${e.duration.toFixed(1)} s`,
        ...(e.cover ? [`Couverture : ${e.cover}`] : []),
        rule,
        '',
        '--- YouTube : titre',
        e.texts.youtubeTitle,
        '',
        '--- YouTube : description',
        e.texts.youtubeDescription,
        '',
        '--- TikTok',
        e.texts.tiktok,
        '',
        '--- Instagram',
        e.texts.instagram,
        '',
      ].join('\n'),
    )
    .join('\n');
}
