// Publication d'une journée (régie et CLI) : nom des fichiers de chaque manche, légende prête à coller, contrôle des
// horaires (manches espacées d'au moins 2 h, vote clos après la dernière).
import { dayOf, isDecisive, roundOf, ROUNDS_PER_DAY, scoreBefore, type Arc } from '../data/arc';
import type { TeamId } from '../data/schema';

/** Écart minimal conseillé entre deux manches publiées (minutes). */
export const MIN_GAP_MINUTES = 120;

const pad = (n: number) => String(n).padStart(2, '0');

/** Nom de base des fichiers d'une manche : arc-j02-m3-seed123 (même nom que l'enregistrement de l'arène). */
export function roundFile(arcId: string, n: number, seed?: string): string {
  return [arcId, `j${pad(dayOf(n))}-m${roundOf(n)}`, seed && `seed${seed}`].filter(Boolean).join('-');
}

/** Heure de publication de la manche n (réglages de publication de l'arc). */
export function roundTime(arc: Arc, n: number): string {
  return arc.publishing.times[roundOf(n) - 1] ?? '';
}

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Problèmes d'horaires, en clair (vide si tout va bien). */
export function scheduleProblems(times: readonly string[], voteClose: string): string[] {
  const out: string[] = [];
  if (times.length !== ROUNDS_PER_DAY) out.push(`${ROUNDS_PER_DAY} horaires attendus, ${times.length} donnés`);
  for (let i = 1; i < times.length; i++) {
    const gap = minutes(times[i]) - minutes(times[i - 1]);
    if (gap <= 0) out.push(`la manche ${i + 1} (${times[i]}) doit passer après la manche ${i} (${times[i - 1]})`);
    else if (gap < MIN_GAP_MINUTES) out.push(`manches ${i} et ${i + 1} espacées de ${Math.floor(gap / 60)} h ${pad(gap % 60)} seulement (au moins 2 h conseillées)`);
  }
  const last = times.at(-1);
  if (last && minutes(voteClose) <= minutes(last)) out.push(`le vote (${voteClose}) doit se clore après la dernière manche (${last})`);
  return out;
}

/**
 * Légende d'une manche, prête à coller : jour, manche et score de la série avant le combat (jamais le vainqueur),
 * l'appel au prono, l'appel au vote du talent caché avec son heure de clôture, puis les hashtags.
 */
export function caption(arc: Arc, n: number, teams: Record<TeamId, string>): string {
  const before = scoreBefore(arc, n);
  const r = roundOf(n);
  const head = isDecisive(n, before) ? `MATCH DÉCISIF ! Jour ${dayOf(n)}, manche ${r}/${ROUNDS_PER_DAY}` : `Jour ${dayOf(n)}, manche ${r}/${ROUNDS_PER_DAY}`;
  return [
    `${head} — ${teams.gnomes} ${before.gnomes} · ${teams.goblins} ${before.goblins}`,
    'Qui va gagner ? Commente !',
    `Quel héros mérite son talent caché ? Écris son nom ! (vote jusqu'à ${arc.publishing.voteClose.replace(':', ' h ')})`,
    arc.publishing.hashtags,
  ].join('\n');
}
