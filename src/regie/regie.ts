// Régie : préparer la journée en 5 manches (le scout compose les cinq combats, aperçu de chacun, un clic pour tout
// figer), sortir de quoi publier chaque manche (vidéo, légende, heure), compter le vote de la journée par plateforme
// (numéros 1 à 6 de la carte ou noms des héros cités, voix par héros et par plateforme, validation par l'auteur), déclencher un événement maître du
// jeu, régler l'arc (biome, effectifs, incidents, gags), clore un arc. Les arcs sont lus et écrits par le relais du
// serveur de dev (vite.config.ts), qui les valide avant d'écrire. Sans relais (version en ligne sur GitHub Pages), ils
// sont gardés dans ce navigateur : voir store.ts.
import '@fontsource/pixelify-sans/400.css';
import { loadGameData } from '../data';
import { applyThemeLabels, BASE_THEME, theme, THEMES, themeId } from '../render/themes';
import {
  activeGmEvents,
  cancelGmEvent,
  cancelVote,
  undoableDay,
  unfreezeDay,
  canCancelVote,
  countDayVotes,
  voteRoster,
  dayAttribution,
  dayEpisodes,
  dayOf,
  firstOfDay,
  GM_EVENTS,
  killsBefore,
  nextGmDay,
  nextTalent,
  parseArc,
  pendingDay,
  recordDayVote,
  roundOf,
  ROUNDS_PER_DAY,
  scoreBefore,
  talentList,
  talentsAt,
  triggerGmEvent,
  type Arc,
  type ArcSettings,
  type Day,
  type DayCount,
} from '../data/arc';
import type { TeamId } from '../data/schema';
import { composeDay, END_LABEL, WINNER_LABEL, type DayPlan } from '../tools/metrics';
import { freezeDay } from './freeze';
import { caption, roundFile, roundTime, scheduleProblems } from './publish';
import { mechanicsSection } from './mechanics';
import { audioManifest } from '../render/audioManifest';
import { CATEGORY_LABEL, loadMixOverride, saveMixOverride, SOUND_CATEGORIES, type MixLevels } from '../render/audioMix';
import { scenettesFor } from '../render/hook';
import { localArcs, offlineArcs, relayArcs, resetLocalArcs, saveLocalArc } from './store';
import type { ScoutMessage, ScoutRequest, ScoutRow } from './scout.worker';

// Noms du thème de la régie (?theme=noel) : du texte seulement, les simulations ne changent pas.
const data = applyThemeLabels(loadGameData());
const app = document.getElementById('app')!;
const arcSelect = document.getElementById('arc') as HTMLSelectElement;
const arcInfo = document.getElementById('arcInfo')!;

let arcs: Arc[] = [];
/** Révision de chaque arc au moment de sa lecture (contrôle des écritures concurrentes par le relais). */
let revisions = new Map<string, string>();
let arc: Arc | undefined;
/** Version en ligne : pas de relais, les arcs sont gardés sur cet appareil. */
let offline = false;
/** Combats simulés par le scout pour la journée en cours (même état des héros pour ses cinq manches). */
let scoutRows: ScoutRow[] = [];
/** Journée composée à partir de ces combats (manches restantes, dans l'ordre). */
let plan: DayPlan | undefined;
let worker: Worker | undefined;
/** Lecture des réglages tels qu'ils sont dans le formulaire (même non enregistrés). */
let readSettings: (() => ArcSettings) | undefined;
/** Comptage des commentaires de la journée en attente de validation (avant écriture dans l'arc). */
let dayCount: { day: number; count: DayCount } | undefined;

// ------------------------------------------------------------ aperçu de l'arène (colonne de droite)

const frame = document.getElementById('preview') as HTMLIFrameElement;
const previewLabel = document.getElementById('previewLabel')!;

interface PreviewTarget {
  episode: number;
  seed: string;
  /** Réglages en brouillon : seulement pour une manche pas encore figée. */
  draft?: ArcSettings;
  /** Score de la série avant la manche (journée composée, pas encore figée). */
  score?: string;
  label: string;
}
let previewTarget: PreviewTarget | undefined;

function previewUrl(t: PreviewTarget): string {
  const q = new URLSearchParams({ arc: arc!.id, ep: String(t.episode), seed: t.seed });
  if (t.draft) q.set('draft', JSON.stringify(t.draft));
  if (t.score) q.set('score', t.score);
  // L'intro (face-à-face d'avant-combat) fait partie de la vidéo : l'aperçu la joue aussi.
  // Thème de l'arc (pack), sinon celui de la régie (Noël par défaut, ?theme=base pour le thème de base).
  q.set('theme', arc!.theme ?? themeId ?? BASE_THEME);
  return `./?${q}`;
}

/** Compteur ajouté à l'URL : Safari ne recharge pas une iframe dont on remet la même adresse. */
let previewLoads = 0;
function preview(t: PreviewTarget): void {
  if (!arc) return;
  previewTarget = t;
  previewLabel.textContent = t.label;
  frame.src = `${previewUrl(t)}&r=${++previewLoads}`;
}

let previewTimer: number | undefined;
/** Aperçu de la prochaine manche avec l'état courant du formulaire, après une courte pause de saisie. */
function previewNext(delay = 600): void {
  window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(() => {
    if (!arc) return;
    const n = arc.episodes.length + 1;
    const first = plan?.rows[0];
    const seed = first ? String(first.seed) : previewTarget?.episode === n ? previewTarget.seed : String(n * 1000);
    preview({ episode: n, seed, draft: readSettings?.(), label: `${roundLabel(n)} · seed ${seed} · brouillon` });
  }, delay);
}

/** « Jour 2 · manche 3 » */
const roundLabel = (n: number) => `Jour ${dayOf(n)} · manche ${roundOf(n)}`;

// Arène en grand dans un nouvel onglet (téléphone : plein écran, avec le son).
document.getElementById('fullscreen')!.onclick = () => {
  if (previewTarget && arc) window.open(previewUrl(previewTarget), '_blank');
};
// Téléphone : une vue à la fois (arène plein écran ou régie), basculée par le bouton flottant.
// Les classes n'ont d'effet que dans la mise en page téléphone (regie.html) ; sur ordinateur, tout reste côte à côte.
const viewToggle = document.getElementById('viewToggle')!;
function setView(view: 'arena' | 'regie'): void {
  document.body.classList.toggle('view-arena', view === 'arena');
  document.body.classList.toggle('view-regie', view === 'regie');
  viewToggle.textContent = view === 'arena' ? '⚙ Régie' : '▶ Arène';
  try {
    sessionStorage.setItem('regie.view', view);
  } catch {
    // stockage indisponible
  }
}
let savedView: string | null = null;
try {
  savedView = sessionStorage.getItem('regie.view');
} catch {
  // stockage indisponible
}
setView(savedView === 'regie' ? 'regie' : 'arena');
viewToggle.onclick = () => setView(document.body.classList.contains('view-arena') ? 'regie' : 'arena');
const replay = () => previewTarget && preview(previewTarget);
// Fin de boucle de l'arène (écran de fin revenu à la première image) : on relance, même seed ou seed au hasard.
type LoopMode = 'same' | 'random';
const loopButton = document.getElementById('barLoop')!;
let loopMode: LoopMode = 'same';
function setLoopMode(mode: LoopMode): void {
  loopMode = mode;
  loopButton.textContent = mode === 'same' ? '🔁 Même' : '🔀 Hasard';
  loopButton.title = mode === 'same' ? 'En fin de combat : rejouer la même seed' : 'En fin de combat : nouvelle seed au hasard';
  try {
    sessionStorage.setItem('regie.loop', mode);
  } catch {
    // stockage indisponible
  }
}
try {
  setLoopMode(sessionStorage.getItem('regie.loop') === 'random' ? 'random' : 'same');
} catch {
  setLoopMode('same');
}
loopButton.onclick = () => setLoopMode(loopMode === 'same' ? 'random' : 'same');
// Messages de l'arène (iframe) : sa barre de lecture (rejouer) et la fin de boucle.
window.addEventListener('message', (e) => {
  if (e.source !== frame.contentWindow || e.data?.type !== 'arena-bar') return;
  if (e.data.action === 'replay') replay();
  else if (e.data.action === 'ended') (loopMode === 'same' ? replay() : randomSeed());
});
document.getElementById('viewReplay')!.onclick = replay;
document.getElementById('replay')!.onclick = replay;
document.getElementById('barReplay')!.onclick = replay;
document.getElementById('barRegie')!.onclick = () => setView('regie');
// Nouvelle seed au hasard pour la prochaine manche (aperçu seulement : la journée composée reste telle quelle).
function randomSeed(): void {
  if (!arc) return;
  const n = arc.episodes.length + 1;
  const seed = String(Math.floor(Math.random() * 1_000_000));
  preview({ episode: n, seed, draft: readSettings?.(), label: `${roundLabel(n)} · seed ${seed} · brouillon` });
}
document.getElementById('randomSeed')!.onclick = randomSeed;
document.getElementById('barSeed')!.onclick = randomSeed;

// Séparation régie / arène : glisser, ou boutons 2/3, 3/4, 4/5. Mémorisée dans ce navigateur.
const root = document.documentElement;
function setRatio(r: number): void {
  const ratio = Math.min(0.85, Math.max(0.35, r));
  root.style.setProperty('--left', `${(ratio * 100).toFixed(1)}%`);
  try {
    localStorage.setItem('regie.ratio', String(ratio));
  } catch {
    // stockage indisponible : on garde la valeur pour cette visite
  }
}
try {
  const saved = Number(localStorage.getItem('regie.ratio'));
  if (saved) setRatio(saved);
} catch {
  // stockage indisponible
}
document.querySelectorAll<HTMLButtonElement>('button[data-ratio]').forEach((b) => (b.onclick = () => setRatio(Number(b.dataset.ratio))));
const splitter = document.getElementById('splitter')!;
splitter.onpointerdown = (e) => {
  splitter.setPointerCapture(e.pointerId);
  splitter.classList.add('dragging');
  // L'iframe avalerait les mouvements de la souris pendant le glissement.
  frame.style.pointerEvents = 'none';
  splitter.onpointermove = (m) => setRatio(m.clientX / window.innerWidth);
  splitter.onpointerup = () => {
    splitter.classList.remove('dragging');
    frame.style.pointerEvents = '';
    splitter.onpointermove = null;
  };
};

const heroName = (id: string) => data.heroes.find((h) => h.id === id)?.name ?? id;
const heroTeam = (id: string): TeamId | undefined => data.units.find((u) => u.id === data.heroes.find((h) => h.id === id)?.base)?.team;
const eqLabel = (id: string) => data.equipment.find((e) => e.id === id)?.label ?? id;
/** Noms des camps du thème (LUTINS / VILAINS), sinon ceux de la base. */
const TEAM_NAME: Record<TeamId, string> = {
  gnomes: theme.teams?.gnomes?.label ?? 'GNOMES',
  goblins: theme.teams?.goblins?.label ?? 'GOBELINS',
};
const teamName = (t: TeamId) => TEAM_NAME[t].charAt(0) + TEAM_NAME[t].slice(1).toLowerCase();
const scoreText = (sc: { gnomes: number; goblins: number }) => `${teamName('gnomes')} ${sc.gnomes} – ${sc.goblins} ${teamName('goblins')}`;

// ------------------------------------------------------------ petits outils DOM

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

function button(label: string, onClick: () => void, kind = ''): HTMLButtonElement {
  const b = el('button', kind ? { class: kind } : {}, label);
  b.onclick = onClick;
  return b;
}

function message(target: HTMLElement, text: string, ok: boolean): void {
  target.querySelector('.msg')?.remove();
  target.append(el('div', { class: `msg ${ok ? 'okmsg' : 'err'}` }, text));
}

function numberInput(value: number, step = 1, min = 0, max?: number): HTMLInputElement {
  const i = el('input', { type: 'number', step: String(step), min: String(min) });
  if (max !== undefined) i.max = String(max);
  i.value = String(value);
  return i;
}

/** Groupe repliable ; son état ouvert/fermé est mémorisé dans ce navigateur. */
function group(id: string, title: string, open = false): { node: HTMLDetailsElement; body: HTMLElement; summary: HTMLElement } {
  const node = el('details', { class: 'group', 'data-id': id });
  const summary = el('span', { class: 'sum' });
  const body = el('div', { class: 'body' });
  node.append(el('summary', {}, title, summary), body);
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(`regie.group.${id}`);
  } catch {
    // stockage indisponible
  }
  node.open = saved === null ? open : saved === '1';
  node.addEventListener('toggle', () => {
    try {
      localStorage.setItem(`regie.group.${id}`, node.open ? '1' : '0');
    } catch {
      // stockage indisponible
    }
  });
  return { node, body, summary };
}

/** Réglage au curseur, avec sa valeur affichée à côté. Une valeur hors bornes élargit le curseur. */
function slider(text: string, value: number, step: number, min: number, max: number, format: (v: number) => string = String): { node: HTMLElement; input: HTMLInputElement } {
  const input = el('input', { type: 'range', step: String(step), min: String(min), max: String(Math.max(max, value)) });
  input.value = String(value);
  const out = el('output', {}, format(value));
  input.addEventListener('input', () => (out.textContent = format(Number(input.value))));
  return { node: el('label', { class: 'slider' }, el('span', {}, text), input, out), input };
}
const percent = (v: number) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)} %`;

// ------------------------------------------------------------ relais serveur

async function fetchArcs(): Promise<void> {
  const relay = await relayArcs();
  offline = !relay;
  const raw = relay ?? offlineArcs();
  revisions = new Map(raw.flatMap((a) => (a.revision ? [[a.id, a.revision] as const] : [])));
  // Tri par identifiant : l'arc ouvert choisi par défaut ne dépend pas de l'ordre des fichiers.
  arcs = raw.map((a) => parseArc(a, data)).sort((x, y) => x.id.localeCompare(y.id));
}

async function saveArc(next: Arc, status: HTMLElement, okText: string): Promise<boolean> {
  if (offline) {
    // Même validation que le relais, puis enregistrement sur cet appareil.
    try {
      saveLocalArc(parseArc(structuredClone(next), data) as unknown as { id: string });
    } catch (e) {
      message(status, `Refusé : ${(e as Error).message}`, false);
      return false;
    }
    await fetchArcs();
    arc = arcs.find((a) => a.id === next.id);
    render();
    message(noticeTarget(), okText, true);
    return true;
  }
  const headers = { 'Content-Type': 'application/json', 'X-Arc-Revision': revisions.get(next.id) ?? 'new' };
  const res = await fetch(`./__regie/arcs/${next.id}`, { method: 'PUT', body: JSON.stringify(next), headers });
  const body = await res.json();
  if (res.status === 409) {
    // L'arc a été modifié ailleurs (CLI) : on recharge la version du disque au lieu de l'écraser.
    await fetchArcs();
    arc = arcs.find((a) => a.id === next.id) ?? arc;
    scoutRows = [];
    plan = undefined;
    render();
    message(noticeTarget(), `Refusé : ${body.error}.`, false);
    return false;
  }
  if (!res.ok) {
    message(status, `Refusé : ${body.error}`, false);
    return false;
  }
  await fetchArcs();
  arc = arcs.find((a) => a.id === next.id);
  render();
  message(noticeTarget(), okText, true);
  return true;
}

// ------------------------------------------------------------ sections

function arcSection(a: Arc): HTMLElement {
  const s = el('section', {}, el('h2', {}, 'ARC'));
  const n = a.episodes.length + 1;
  const d = dayOf(n);
  const talents = talentsAt(a, n, data);
  const kills = killsBefore(a, n);
  const table = el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Héros'), el('th', {}, 'Talents débloqués'), el('th', {}, 'Prochain'), el('th', {}, 'K.O. arc'))));
  const tbody = el('tbody');
  for (const id of a.heroes) {
    const team = heroTeam(id) ?? 'gnomes';
    const next = nextTalent(a, d, id, data);
    const left = talentList(data, id).length - (talents[id]?.length ?? 0);
    tbody.append(
      el(
        'tr',
        {},
        el('td', { class: team }, heroName(id)),
        el('td', {}, (talents[id] ?? []).map(eqLabel).join(', ') || '—'),
        el('td', { class: 'muted' }, next ? `${eqLabel(next)} (${left} restant(s))` : 'plus de talent'),
        el('td', {}, String(kills[id] ?? 0)),
      ),
    );
  }
  table.append(tbody);
  s.append(table);
  for (const g of activeGmEvents(a, n)) s.append(el('p', { class: 'muted' }, `⚡ ${GM_EVENTS.find((x) => x.id === g.event)?.label ?? g.event} sur ${heroName(g.target)} (journée ${d}).`));

  for (const day of [...a.days].reverse()) s.append(dayBlock(a, day));
  if (!a.days.length) s.append(el('p', { class: 'muted' }, 'Aucune manche pour l’instant.'));
  return s;
}

/** Bilan d'une journée : score de la série, vote, et ses manches (à revoir). */
function dayBlock(a: Arc, day: Day): HTMLElement {
  const box = el('div', { class: 'dayblock' });
  const eps = dayEpisodes(a, day.number);
  const head = el('div', { class: 'row' }, el('strong', {}, `Jour ${day.number}`), el('span', {}, scoreText(day.score)));
  if (day.winner) head.append(el('span', { class: day.winner }, `série aux ${teamName(day.winner).toLowerCase()}`));
  else head.append(el('span', { class: 'muted' }, `${eps.length}/${ROUNDS_PER_DAY} manches`));
  if (day.closed) {
    const voix = day.votes ? Object.values(day.votes).reduce((t, v) => t + v, 0) : 0;
    head.append(el('span', { class: 'muted' }, day.unlocked ? `→ ${heroName(day.unlocked)} débloque un talent (${voix} voix comptées)` : '→ personne à récompenser'));
    if (canCancelVote(a, day.number)) {
      const undo = button('Annuler le vote', async () => {
        if (!confirm(`Annuler le vote de la journée ${day.number} ?`)) return;
        await saveArc(cancelVote(a, day.number), box, `Vote de la journée ${day.number} annulé : à recompter.`);
      });
      undo.classList.add('small');
      head.append(undo);
    }
  } else if (day.winner) head.append(el('span', { class: 'muted' }, '→ vote à compter'));
  box.append(head);
  for (const ep of eps) {
    const line = `Manche ${roundOf(ep.number)} · seed ${ep.seed} · ${WINNER_LABEL[ep.winner]} en ${ep.duration} s${ep.endType ? ` · ${END_LABEL[ep.endType]}` : ''}`;
    const revoir = button('Revoir', () => preview({ episode: ep.number, seed: ep.seed, label: `${roundLabel(ep.number)} · seed ${ep.seed} · figée` }));
    revoir.classList.add('small');
    box.append(el('div', { class: 'row muted' }, el('span', {}, line), revoir));
  }
  return box;
}

/**
 * Vote de la journée : exports de commentaires des cinq vidéos, un champ par plateforme (une voix par personne et par
 * plateforme, numéros 1 à 6 de la carte de vote, noms et surnoms des héros reconnus), puis tableau des voix par héros et par plateforme, corrigeable à la
 * main. Rien n'est attribué avant « Valider ».
 */
function voteSection(a: Arc, day: Day): HTMLElement {
  const d = day.number;
  const s = el('section', { class: 'wide' }, el('h2', {}, `VOTE DU JOUR ${d}`));
  s.append(
    el(
      'p',
      {},
      `Série : ${scoreText(day.score)}. Le héros le plus voté, tous camps confondus, débloque son talent caché (égalité : le plus de K.O. de la journée). Clôture du vote : ${a.publishing.voteClose}.`,
    ),
  );
  const fields = a.publishing.platforms.map((platform) => {
    const t = el('textarea', { rows: '3', placeholder: `${platform} : commentaires des ${ROUNDS_PER_DAY} vidéos (auteur<TAB>texte, une ligne par commentaire)` });
    t.style.width = '100%';
    s.append(el('div', { class: 'muted' }, platform), t);
    return { platform, t };
  });
  const roster = voteRoster(data, a.heroes, heroName);
  const count = dayCount?.day === d ? dayCount.count : undefined;
  s.append(
    button('Compter les commentaires', () => {
      dayCount = { day: d, count: countDayVotes(fields.map((f) => ({ platform: f.platform, text: f.t.value })), roster) };
      render();
    }),
  );
  if (count) s.append(el('p', { class: 'muted' }, `${count.comments} commentaire(s) lus, ${count.recognized} citent un héros (une voix par personne et par plateforme).`));

  // Tableau des voix : par plateforme (lecture) et total (modifiable), dans l'ordre de la carte de vote.
  const platforms = Object.keys(count?.byPlatform ?? {});
  const heroes = roster.map((r) => r.id);
  const totals = new Map<string, HTMLInputElement>();
  const table = el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Héros'), ...platforms.map((p) => el('th', {}, p)), el('th', {}, 'Total'))));
  const tbody = el('tbody');
  for (const id of heroes) {
    const input = numberInput(count?.totals[id] ?? day.votes?.[id] ?? 0);
    totals.set(id, input);
    const team = heroTeam(id) ?? 'gnomes';
    tbody.append(el('tr', {}, el('td', { class: team }, `${(roster.find((r) => r.id === id)?.number ?? '?')}. ${heroName(id)}`), ...platforms.map((p) => el('td', {}, String(count!.byPlatform[p][id] ?? 0))), el('td', {}, input)));
  }
  table.append(tbody);
  s.append(table);
  const verdict = el('p', {});
  const votes = () => Object.fromEntries(heroes.map((id) => [id, Math.max(0, Math.round(Number(totals.get(id)!.value) || 0))]));
  // Héros récompensé : le plus voté, ou un héros imposé à la main (égalité, correction).
  const pick = el('select', {});
  pick.append(el('option', { value: '' }, 'Le plus voté'));
  for (const id of a.heroes) pick.append(el('option', { value: id }, `Imposer ${heroName(id)}`));
  const chosen = () => pick.value || undefined;
  s.append(el('div', { class: 'row' }, el('span', {}, 'Héros récompensé :'), pick, el('span', { class: 'muted' }, 'À changer seulement en cas d’égalité ou de correction.')));
  const update = () => {
    let att: ReturnType<typeof dayAttribution>;
    try {
      att = dayAttribution(a, d, votes(), data, chosen());
    } catch (e) {
      verdict.replaceChildren(el('strong', {}, `✗ ${(e as Error).message}`));
      return;
    }
    const why = (c: (typeof att.ranking)[number]) => (c.excluded === 'noTalentLeft' ? ' (exclu : plus de talent)' : '');
    verdict.replaceChildren(
      el('strong', {}, att.winner ? `→ ${heroName(att.winner)} débloque ${att.chosen ? 'son talent caché (imposé)' : eqLabel(att.ranking.find((c) => c.hero === att.winner)!.talent!)}` : '→ personne à récompenser (tous exclus)'),
      el('div', { class: 'muted' }, att.ranking.map((c) => `${heroName(c.hero)} ${c.votes} voix, ${c.kills} K.O.${why(c)}`).join(' · ')),
      ...(att.noVotes ? [el('div', { class: 'muted' }, 'Aucune voix pour lui : il l’emporte au départage (K.O. de la journée).')] : []),
    );
  };
  tbody.addEventListener('input', update);
  pick.addEventListener('change', update);
  update();
  s.append(
    verdict,
    button(
      'Valider le vote',
      async () => {
        const v = votes();
        let att: ReturnType<typeof dayAttribution>;
        try {
          att = dayAttribution(a, d, v, data, chosen());
        } catch (e) {
          return message(s, `Refusé : ${(e as Error).message}.`, false);
        }
        if (!confirm(`Valider le vote du jour ${d} ? ${att.winner ? `${heroName(att.winner)} débloque son talent caché.` : 'Personne à récompenser.'}`)) return;
        let next: Arc;
        try {
          next = recordDayVote(a, d, v, data, count?.byPlatform, chosen()).arc;
        } catch (e) {
          return message(s, `Refusé : ${(e as Error).message}.`, false);
        }
        dayCount = undefined;
        await saveArc(next, s, `Vote du jour ${d} validé : la journée ${d + 1} peut être composée.`);
      },
      'ok',
    ),
  );
  return s;
}

/**
 * Journée de publication : chaque manche figée de la journée en cours (ou de la dernière), avec son aperçu, son lien
 * d'enregistrement, sa légende prête à coller et son heure de publication.
 */
function publishSection(a: Arc): HTMLElement | undefined {
  const last = a.episodes.at(-1);
  if (!last) return undefined;
  const d = dayOf(last.number);
  const eps = dayEpisodes(a, d);
  const s = el('section', { class: 'wide' }, el('h2', {}, `PUBLICATION DU JOUR ${d}`));
  const list = el('div', {});
  for (const ep of eps) {
    const n = ep.number;
    const url = `./?${new URLSearchParams({ arc: a.id, ep: String(n), record: '1', theme: a.theme ?? themeId ?? BASE_THEME })}`;
    const text = caption(a, n, TEAM_NAME);
    const file = roundFile(a.id, n);
    const dl = button('Légende .txt', () => download(`${file}.txt`, `Publication : ${roundTime(a, n)}\n\n${text}\n`, 'text/plain'));
    dl.classList.add('small');
    const copy = button('Copier', () => void navigator.clipboard?.writeText(text));
    copy.classList.add('small');
    list.append(
      el(
        'div',
        { class: 'row' },
        el('strong', {}, `${roundTime(a, n)} · manche ${roundOf(n)}`),
        el('span', { class: 'muted' }, `${file} · seed ${ep.seed}`),
        button('Aperçu', () => preview({ episode: n, seed: ep.seed, label: `${roundLabel(n)} · seed ${ep.seed} · figée` })),
        el('a', { href: url, target: '_blank' }, '● Enregistrer'),
        dl,
        copy,
      ),
    );
  }
  s.append(list);
  if (eps.length) s.append(button('Tout ouvrir pour enregistrer', () => list.querySelectorAll('a').forEach((x) => window.open((x as HTMLAnchorElement).href, '_blank'))));
  if (eps.length) s.append(renderDayRow(a, d));
  s.append(el('p', { class: 'muted' }, '« Rendre les vidéos » fabrique toutes les manches avec le son, sans onglet à garder ouvert (quelques minutes par manche), puis télécharge le zip : vidéos, affiches de couverture, publication.json et descriptions.txt. « ● Enregistrer » reste le mode de secours. La légende ne dévoile jamais le vainqueur. Programmer ensuite dans Buffer aux heures indiquées.'));
  const hours = button('Modifier les horaires et légendes', () => {
    showTab('reglages');
    const g = document.querySelector<HTMLDetailsElement>('#tab-reglages details.group[data-id="publishing"]') ?? document.querySelector<HTMLDetailsElement>('#tab-reglages details.group');
    if (g) {
      g.open = true;
      g.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
  });
  hours.classList.add('small');
  // Affiche de couverture (Shorts, Reels, TikTok) : page à part, vedette et accroche tirées de la journée.
  const poster = button('🎬 Affiche de couverture', () => window.open(`./affiche.html?${new URLSearchParams({ arc: a.id, day: String(d) })}`, '_blank'));
  poster.classList.add('small');
  s.append(el('div', { class: 'row' }, hours, poster));
  return s;
}

/**
 * Rendu automatique de la journée (npm run render, via le relais du serveur de dev) : toutes les manches avec le son,
 * sans garder d'onglet ouvert, puis le zip (vidéos, publication.json, descriptions.txt) téléchargé par le navigateur.
 */
function renderDayRow(a: Arc, d: number): HTMLElement {
  const status = el('span', { class: 'muted' }, '');
  type Job = { running: boolean; log: string[]; zip?: string; error?: string; arc?: string; day?: number };
  const poll = async (): Promise<void> => {
    const job = (await (await fetch('./__regie/render')).json()) as Job;
    status.textContent = job.log.at(-1) ?? 'démarrage…';
    if (job.running) return void setTimeout(() => void poll(), 2000);
    if (job.error) status.textContent = job.error;
    else if (job.zip) {
      status.textContent = `Terminé : ${job.zip}`;
      location.href = './__regie/render/zip';
    }
  };
  const go = button(`▶ Rendre les vidéos du jour ${d} (zip)`, async () => {
    try {
      const res = await fetch(`./__regie/render?${new URLSearchParams({ arc: a.id, day: String(d) })}`, { method: 'POST' });
      if (res.status === 404) throw new Error('rendu possible seulement avec le serveur de dev (npm run dev) ; sinon : npm run render -- --day ' + d);
      const body = (await res.json()) as Job;
      if (!res.ok) throw new Error((body as { error?: string }).error ?? `erreur ${res.status}`);
      void poll();
    } catch (e) {
      status.textContent = `✗ ${(e as Error).message}`;
    }
  });
  return el('div', { class: 'row' }, go, status);
}

/** Horaires de publication, clôture du vote, plateformes comptées et hashtags. */
function publishingSettings(a: Arc): HTMLElement {
  const g = group('publishing', 'Horaires et légendes');
  const p = a.publishing;
  const times = p.times.map((t) => el('input', { type: 'time', value: t }));
  const close = el('input', { type: 'time', value: p.voteClose });
  const platforms = el('input', { value: p.platforms.join(', ') });
  const hashtags = el('input', { value: p.hashtags });
  hashtags.style.width = '100%';
  g.summary.textContent = `${p.times.join(' · ')} · vote ${p.voteClose}`;
  const warn = el('div', { class: 'muted' });
  const check = () => {
    const issues = scheduleProblems(
      times.map((t) => t.value),
      close.value,
    );
    warn.textContent = issues.length ? `⚠ ${issues.join(' ; ')}` : '';
  };
  g.body.addEventListener('input', check);
  check();
  times.forEach((t, i) => g.body.append(el('label', {}, `Manche ${i + 1}`, t)));
  g.body.append(el('label', {}, 'Clôture du vote', close), el('label', {}, 'Plateformes', platforms), el('label', {}, 'Hashtags', hashtags), warn);
  const save = button('Enregistrer', () =>
    saveArc(
      {
        ...structuredClone(a),
        publishing: {
          times: times.map((t, i) => t.value || p.times[i]),
          voteClose: close.value || p.voteClose,
          platforms: platforms.value
            .split(',')
            .map((x) => x.trim().toLowerCase())
            .filter(Boolean),
          hashtags: hashtags.value.trim(),
        },
      },
      g.body,
      'Réglages de publication enregistrés.',
    ),
  );
  save.classList.add('small');
  g.body.append(save);
  return g.node;
}

/** Événements maître du jeu : proposés par la régie, toujours déclenchés par l'auteur, enregistrés dans l'arc. */
function gmSection(a: Arc): HTMLElement {
  const s = el('section', {}, el('h2', {}, 'MAÎTRE DU JEU'));
  const day = nextGmDay(a);
  const talents = talentsAt(a, firstOfDay(day), data);
  // Suggestion : le héros le plus avancé en talents (jamais déclenché d'office).
  const strongest = [...a.heroes].sort((x, y) => (talents[y]?.length ?? 0) - (talents[x]?.length ?? 0))[0];
  const hero = el('select');
  for (const h of a.heroes) hero.append(el('option', { value: h }, `${heroName(h)} (${talents[h]?.length ?? 0} talent(s))`));
  if (strongest) hero.value = strongest;
  const event = el('select');
  for (const g of GM_EVENTS) event.append(el('option', { value: g.id }, `${g.label} (${g.duration} journée${g.duration > 1 ? 's' : ''})`));
  s.append(
    el('p', { class: 'muted' }, `Sur toute la journée ${day} (ses cinq manches), annoncé au début de chaque combat dans le bandeau.`),
    el('div', { class: 'row' }, el('label', {}, 'Héros', hero), el('label', {}, 'Événement', event)),
    button(
      'Déclencher',
      async () => {
        let next: Arc;
        try {
          next = triggerGmEvent(a, event.value, hero.value, data);
        } catch (e) {
          return message(s, `Refusé : ${(e as Error).message}.`, false);
        }
        if (!confirm(`${GM_EVENTS.find((g) => g.id === event.value)!.label} sur ${heroName(hero.value)} pour la journée ${day} ?`)) return;
        scoutRows = [];
        plan = undefined;
        await saveArc(next, s, 'Événement enregistré dans l’arc.');
        previewNext(0);
      },
      'danger',
    ),
  );
  a.gmEvents.forEach((g, i) => {
    const played = a.episodes.some((e) => dayOf(e.number) >= g.day);
    const span = g.duration > 1 ? `Jours ${g.day} à ${g.day + g.duration - 1}` : `Jour ${g.day}`;
    const row = el('div', { class: 'row' }, el('span', { class: 'muted' }, `${span} · ${GM_EVENTS.find((x) => x.id === g.event)?.label ?? g.event} sur ${heroName(g.target)}`));
    if (!played) {
      const undo = button('Retirer', () => saveArc(cancelGmEvent(a, i), s, 'Événement retiré.'));
      undo.classList.add('small');
      row.append(undo);
    }
    s.append(row);
  });
  return s;
}

function settingsSection(a: Arc): HTMLElement {
  const s = el('section', {}, el('h2', {}, "RÉGLAGES DE L'ARC"));
  const cur: ArcSettings = a.settings;

  const arena = group('arena', 'Arène', true);
  const biome = el('select');
  for (const b of data.biomes) biome.append(el('option', { value: b.id }, b.label));
  biome.value = cur.biome ?? a.biome ?? data.battle.biome;
  arena.body.append(el('label', {}, 'Biome', biome));
  // Scénette d'ouverture du jour (src/data/scenettes.json) ; « au fil des épisodes » : elle tourne avec le numéro.
  const scenette = el('select');
  scenette.append(el('option', { value: '' }, 'Au fil des épisodes'));
  for (const sc of scenettesFor(a.theme ?? themeId ?? BASE_THEME)) scenette.append(el('option', { value: sc.id }, sc.label ?? sc.id));
  scenette.value = cur.scenette ?? '';
  arena.body.append(el('label', {}, "Scénette d'ouverture", scenette));
  const syncArena = () =>
    (arena.summary.textContent = `${data.biomes.find((b) => b.id === biome.value)?.label ?? biome.value}${scenette.value ? ` · ${scenette.selectedOptions[0]?.textContent}` : ''}`);
  s.append(arena.node);

  // Effectifs : un groupe par camp, le total en résumé.
  const armyInputs: { team: TeamId; unit: string; input: HTMLInputElement }[] = [];
  const armySyncs: (() => void)[] = [];
  for (const team of ['gnomes', 'goblins'] as const) {
    const g = group(`army.${team}`, team === 'gnomes' ? 'Effectifs gnomes' : 'Effectifs gobelins');
    g.node.querySelector('summary')!.classList.add(team);
    const army = cur.armies?.[team] ?? data.battle.armies[team] ?? {};
    const mine: HTMLInputElement[] = [];
    for (const unitId of Object.keys(data.battle.armies[team] ?? {})) {
      const { node, input } = slider(data.units.find((u) => u.id === unitId)?.label ?? unitId, army[unitId] ?? 0, 1, 0, 60);
      armyInputs.push({ team, unit: unitId, input });
      mine.push(input);
      g.body.append(node);
    }
    armySyncs.push(() => (g.summary.textContent = `${mine.reduce((t, i) => t + Number(i.value), 0)} unités`));
    s.append(g.node);
  }

  const incidents = group('incidents', 'Incidents');
  const perMinuteField = slider('Par minute', cur.eventsPerMinute ?? data.battle.events.perMinute, 0.5, 0, 10);
  const perMinute = perMinuteField.input;
  incidents.body.append(
    perMinuteField.node,
    ...(data.battle.events.schedule.length ? [el('div', { class: 'muted' }, 'Le rythme suit le planning des créneaux (battle.json) ; « Par minute » à 0 coupe les incidents.')] : []),
    el('div', { class: 'muted' }, 'Poids de chaque incident (0 = jamais)'),
  );
  const weightInputs = data.events.map((e) => {
    const { node, input } = slider(e.label, cur.eventWeights?.[e.id] ?? e.weight, 0.5, 0, 10);
    incidents.body.append(node);
    return { id: e.id, input };
  });
  const allOff = button('Tout à 0', () => {
    for (const { input } of weightInputs) {
      input.value = '0';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  const defaults = button('Valeurs par défaut', () => {
    weightInputs.forEach(({ id, input }) => {
      input.value = String(data.events.find((e) => e.id === id)?.weight ?? 0);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
  allOff.classList.add('small');
  defaults.classList.add('small');
  incidents.body.append(el('div', { class: 'actions' }, allOff, defaults));
  const syncIncidents = () => {
    const active = weightInputs.filter(({ input }) => Number(input.value) > 0).length;
    incidents.summary.textContent = `${perMinute.value} / min · ${active} actifs sur ${weightInputs.length}`;
  };
  s.append(incidents.node);

  const gagGroup = group('gags', 'Gags');
  const g = data.battle.gags;
  const gags = {
    headClash: slider('Choc de têtes', cur.gagChances?.headClash ?? g.headClash.chance, 0.05, 0, 1, percent),
    victoryDance: slider('Danse de victoire', cur.gagChances?.victoryDance ?? g.victoryDance.chance, 0.01, 0, 0.5, percent),
    lostWeapon: slider('Arme perdue', cur.gagChances?.lostWeapon ?? g.lostWeapon.chance, 0.005, 0, 0.2, percent),
  };
  const gagInputs = { headClash: gags.headClash.input, victoryDance: gags.victoryDance.input, lostWeapon: gags.lostWeapon.input };
  gagGroup.body.append(gags.headClash.node, gags.victoryDance.node, gags.lostWeapon.node);
  const syncGags = () => (gagGroup.summary.textContent = Object.values(gagInputs).map((i) => percent(Number(i.value))).join(' · '));
  s.append(gagGroup.node);

  // Résumés des groupes repliés, tenus à jour pendant le réglage.
  const syncAll = () => {
    syncArena();
    armySyncs.forEach((f) => f());
    syncIncidents();
    syncGags();
  };
  syncAll();
  s.addEventListener('input', syncAll);
  s.addEventListener('change', syncAll);

  readSettings = () => {
    const armies: NonNullable<ArcSettings['armies']> = {};
    for (const { team, unit, input } of armyInputs) (armies[team] ??= {})[unit] = Math.max(0, Math.round(Number(input.value) || 0));
    const clamp = (i: HTMLInputElement) => Math.min(1, Math.max(0, Number(i.value) || 0));
    return {
      biome: biome.value,
      scenette: scenette.value || undefined,
      armies,
      eventsPerMinute: Math.max(0, Number(perMinute.value) || 0),
      eventWeights: Object.fromEntries(weightInputs.map(({ id, input }) => [id, Math.max(0, Number(input.value) || 0)])),
      gagChances: { headClash: clamp(gagInputs.headClash), victoryDance: clamp(gagInputs.victoryDance), lostWeapon: clamp(gagInputs.lostWeapon) },
    };
  };
  // Chaque modification relance l'aperçu de droite avec les réglages en brouillon.
  s.addEventListener('input', () => previewNext());
  s.addEventListener('change', () => previewNext());
  s.append(
    el('p', { class: 'muted' }, "L'aperçu de droite suit le formulaire ; « Enregistrer » applique les réglages à la prochaine journée (les cinq manches d'une journée jouent les mêmes réglages)."),
    button(
      'Enregistrer les réglages',
      async () => {
        const next = structuredClone(a);
        next.settings = readSettings!();
        // Les lignes du scout dataient des anciens réglages : on les jette (sinon on figerait un combat fantôme).
        const hadScout = scoutRows.length > 0;
        worker?.terminate();
        scoutRows = [];
        plan = undefined;
        await saveArc(next, s, `Réglages enregistrés : ils s’appliquent à la prochaine journée.${hadScout ? ' Recomposer la journée.' : ''}`);
      },
      'ok',
    ),
  );
  return s;
}

/**
 * Prochaine journée : le scout simule des seeds avec l'état des héros de la journée, compose les manches restantes
 * (suspense de la série, fins variées, beaux combats), aperçu de chacune, puis tout est figé d'un clic.
 */
function nextSection(a: Arc): HTMLElement {
  const n = a.episodes.length + 1;
  const d = dayOf(n);
  const left = ROUNDS_PER_DAY - roundOf(n) + 1;
  const start = scoreBefore(a, n);
  const s = el('section', { class: 'wide' }, el('h2', {}, roundOf(n) === 1 ? `PROCHAINE JOURNÉE : ${d}` : `JOURNÉE ${d} : MANCHES ${roundOf(n)} À ${ROUNDS_PER_DAY}`));
  if (a.status === 'closed') {
    s.append(el('p', { class: 'muted' }, 'Arc clos.'));
    return s;
  }
  const pending = pendingDay(a);
  if (roundOf(n) === 1 && pending) {
    s.append(el('p', { class: 'muted' }, `Valider d'abord le vote du jour ${pending.number} (étape 1) : le talent gagné joue dès la manche 1.`));
    return s;
  }
  const runs = numberInput(60, 10, 10, 1000);
  const from = numberInput(d * 1000, 1, 0);
  const progress = el('span', { class: 'muted', id: 'scoutProgress' });
  const compose = () => {
    plan = composeDay(scoutRows, left, start, a.episodes.at(-1)?.endType);
    render();
    previewNext(0);
  };
  const scoutBtn = button(plan ? 'Recomposer (nouvelles seeds)' : 'Composer la journée', () => runScout(a, n, Number(from.value), Number(runs.value), progress, compose), 'ok');
  s.append(el('div', { class: 'row' }, el('label', {}, 'Seeds', runs), el('label', {}, 'à partir de', from), scoutBtn, progress));
  if (roundOf(n) > 1) s.append(el('p', { class: 'muted' }, `Série en cours : ${scoreText(start)}.`));
  if (scoutRows.length && !plan) {
    const gn = scoutRows.filter((r) => r.winner === 'gnomes').length;
    const gb = scoutRows.filter((r) => r.winner === 'goblins').length;
    s.append(el('p', { class: 'msg err' }, `Pas assez de combats pour composer la journée (${gn} victoires ${teamName('gnomes').toLowerCase()}, ${gb} ${teamName('goblins').toLowerCase()}) : relancer avec plus de seeds.`));
  }
  if (!plan) return s;
  const p = plan;
  s.append(el('p', {}, p.suspense ? 'Série à égalité avant la dernière manche : match décisif.' : 'Pas d’égalité possible avant la dernière manche avec ces combats.'));
  const table = el('table', {}, el('thead', {}, el('tr', {}, ...['Manche', 'Heure', 'Seed', 'Vainqueur', 'Durée', 'Fin', 'Retournements', 'Temps mort', 'Série', ''].map((h) => el('th', {}, h)))));
  const tbody = el('tbody');
  p.rows.forEach((r, i) => {
    const m = n + i;
    const before = i === 0 ? start : p.scores[i - 1];
    const voir = button('Aperçu', () =>
      preview({ episode: m, seed: String(r.seed), draft: readSettings?.(), score: `${before.gnomes}-${before.goblins}`, label: `${roundLabel(m)} · seed ${r.seed} · composée` }),
    );
    voir.classList.add('small');
    tbody.append(
      el(
        'tr',
        {},
        el('td', {}, String(roundOf(m))),
        el('td', {}, roundTime(a, m)),
        el('td', {}, String(r.seed)),
        el('td', { class: r.winner === 'draw' ? '' : r.winner }, r.winner === 'draw' ? 'nul' : teamName(r.winner)),
        el('td', {}, `${r.duration.toFixed(1)} s`),
        el('td', {}, END_LABEL[r.endType]),
        el('td', {}, String(r.twists?.length ?? 0)),
        el('td', {}, `${r.maxQuiet.toFixed(0)} s`),
        el('td', {}, `${p.scores[i].gnomes}–${p.scores[i].goblins}`),
        el('td', {}, voir),
      ),
    );
  });
  table.append(tbody);
  s.append(table);
  s.append(
    button(
      'Figer la journée',
      async () => {
        let next: Arc;
        try {
          // Resimulées avec les réglages enregistrés : refusé si un combat diffère de la ligne du scout.
          next = freezeDay(
            a,
            p.rows.map((r) => String(r.seed)),
            data,
            p.rows,
          ).arc;
        } catch (e) {
          return message(s, `Refusé : ${(e as Error).message}.`, false);
        }
        scoutRows = [];
        plan = undefined;
        await saveArc(next, s, `Journée ${d} figée : les ${left} manche(s) sont prêtes à enregistrer.`);
      },
      'ok',
    ),
  );
  return s;
}

function runScout(a: Arc, n: number, from: number, runs: number, progress: HTMLElement, done: () => void): void {
  worker?.terminate();
  scoutRows = [];
  plan = undefined;
  worker = new Worker(new URL('./scout.worker.ts', import.meta.url), { type: 'module' });
  const started = performance.now();
  worker.onmessage = (e: MessageEvent<ScoutMessage>) => {
    const m = e.data;
    if (m.type === 'progress') {
      scoutRows.push(m.row);
      progress.textContent = `${m.done}/${runs}`;
    } else if (m.type === 'done') {
      done();
      const p = document.getElementById('scoutProgress');
      if (p) p.textContent = `${runs} seeds en ${((performance.now() - started) / 1000).toFixed(1)} s`;
    } else {
      progress.textContent = `Erreur : ${m.message}`;
    }
  };
  worker.postMessage({ arc: a, episode: n, from, runs } satisfies ScoutRequest);
}

/**
 * Volumes du son par bus (général, musiques, bruitages, voix, interface), gardés dans ce navigateur : l'aperçu les
 * prend aussitôt, et les enregistrements faits ici aussi. Valeurs par défaut : mix de src/render/audio.manifest.json.
 */
function soundSection(): HTMLElement {
  const s = el('section', {}, el('h2', {}, 'SON'));
  const listen = el('a', { href: `./?mode=sound&theme=${themeId ?? BASE_THEME}`, target: '_blank' }, "page d'écoute");
  s.append(el('p', { class: 'muted' }, 'Volumes de ce navigateur (aperçu et enregistrements faits ici). Écouter chaque son, noter ceux à remplacer : ', listen, '.'));
  const base = audioManifest.mix;
  const levels: MixLevels = loadMixOverride();
  const rows: [keyof MixLevels, string, number][] = [['master', 'Général', 1], ...SOUND_CATEGORIES.map((c) => [c, CATEGORY_LABEL[c], 2] as [keyof MixLevels, string, number])];
  const inputs: [keyof MixLevels, HTMLInputElement, number][] = [];
  for (const [key, label, max] of rows) {
    const { node, input } = slider(label, levels[key] ?? base[key], 0.01, 0, max, percent);
    input.addEventListener('input', () => {
      const v = Number(input.value);
      if (Math.abs(v - base[key]) < 1e-6) delete levels[key];
      else levels[key] = v;
      saveMixOverride(levels);
    });
    inputs.push([key, input, base[key]]);
    s.append(node);
  }
  const reset = el('button', { class: 'small' }, 'Volumes du manifeste');
  reset.onclick = () => {
    for (const k of Object.keys(levels) as (keyof MixLevels)[]) delete levels[k];
    saveMixOverride(levels);
    for (const [, input, v] of inputs) {
      input.value = String(v);
      input.dispatchEvent(new Event('input'));
    }
  };
  s.append(el('div', { class: 'row' }, reset));
  return s;
}

function endSection(a: Arc): HTMLElement {
  const s = el('section', {}, el('h2', {}, "FIN D'ARC"));
  if (a.status === 'open') {
    s.append(
      el('p', { class: 'muted' }, "L'alerte des 80 % (npm run episode -- status) reste indicative : la décision t'appartient."),
      button(
        "Clore l'arc",
        async () => {
          if (!confirm(`Clore ${a.title} ?`)) return;
          await saveArc({ ...structuredClone(a), status: 'closed' }, s, 'Arc clos.');
        },
        'danger',
      ),
    );
  }
  s.append(el('h2', {}, 'NOUVEL ARC'));
  const id = el('input', { placeholder: 'identifiant (arc2)' });
  const title = el('input', { placeholder: 'titre' });
  const biome = el('select');
  for (const b of data.biomes) biome.append(el('option', { value: b.id }, b.label));
  // Pack de thème : son roster, son biome et son pool d'upgrades pré-remplis (régie ouverte avec ?theme=noel).
  const themeSelect = el('select');
  themeSelect.append(el('option', { value: '' }, 'aucun (thème de base)'));
  for (const t of Object.keys(THEMES)) themeSelect.append(el('option', { value: t }, THEMES[t].name ?? t));
  themeSelect.value = themeId ?? '';
  const boxes = data.heroes.map((h) => {
    const c = el('input', { type: 'checkbox' });
    s.append(el('label', {}, h.name, c));
    return { id: h.id, c };
  });
  const applyTheme = () => {
    const t = THEMES[themeSelect.value];
    for (const b of boxes) b.c.checked = t?.heroes ? t.heroes.includes(b.id) : !!data.heroes.find((h) => h.id === b.id)?.active;
    if (t?.biome) biome.value = t.biome;
  };
  themeSelect.addEventListener('change', applyTheme);
  applyTheme();
  s.append(el('label', {}, 'Identifiant', id), el('label', {}, 'Titre', title), el('label', {}, 'Thème', themeSelect), el('label', {}, 'Biome', biome));
  s.append(
    button("Créer l'arc", async () => {
      if (arcs.some((x) => x.id === id.value)) return message(s, 'Cet identifiant existe déjà.', false);
      const open = arcs.filter((x) => x.status === 'open');
      if (open.length) return message(s, `Clore d'abord l'arc ouvert (${open.map((x) => x.title).join(', ')}).`, false);
      const t = THEMES[themeSelect.value];
      const next = {
        id: id.value,
        title: title.value || id.value,
        heroes: boxes.filter((b) => b.c.checked).map((b) => b.id),
        ...(t ? { theme: themeSelect.value } : {}),
        status: 'open',
        settings: { biome: biome.value },
        episodes: [],
        days: [],
      };
      if (await saveArc(next as unknown as Arc, s, 'Arc créé.')) arcSelect.value = id.value;
    }),
  );
  return s;
}

// ------------------------------------------------------------ thème et version en ligne

const themeSelect = document.getElementById('theme') as HTMLSelectElement;
themeSelect.replaceChildren(el('option', { value: '' }, 'Gnomes vs Gobelins'), ...Object.keys(THEMES).map((t) => el('option', { value: t }, THEMES[t].name ?? t)));
themeSelect.value = themeId ?? '';
/** Change le thème de la régie et de l'aperçu (rechargement : les noms du thème sont lus au démarrage). */
themeSelect.onchange = () => {
  const q = new URLSearchParams(location.search);
  q.set('theme', themeSelect.value || BASE_THEME);
  if (arc) q.set('arc', arc.id);
  location.replace(`${location.pathname}?${q}`);
};

function download(name: string, text: string, type = 'application/json'): void {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a);
  a.click();
  a.remove();
}

/** Version en ligne : rappel que tout reste sur cet appareil, export / import / retour au dépôt. */
function offlineSection(): HTMLElement {
  const s = el('section', { class: 'wide offline' }, el('h2', {}, 'VERSION EN LIGNE'));
  const changed = Object.keys(localArcs());
  s.append(
    el(
      'p',
      { class: 'muted' },
      changed.length
        ? `Modifications gardées sur cet appareil seulement (${changed.join(', ')}). Exporter l'arc pour le partager ou le remettre dans le dépôt (src/data/arcs).`
        : 'Arcs du dépôt. Ce que tu enregistres ici reste sur cet appareil ; exporte un arc pour le partager.',
    ),
  );
  const file = el('input', { type: 'file', accept: 'application/json,.json' });
  file.style.display = 'none';
  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text());
      const parsed = parseArc(raw, data);
      saveLocalArc(parsed as unknown as { id: string });
      await fetchArcs();
      arc = arcs.find((a) => a.id === parsed.id);
      render();
      message(noticeTarget(), `Arc ${parsed.id} importé.`, true);
    } catch (e) {
      message(s, `Import refusé : ${(e as Error).message}`, false);
    }
  };
  const actions = el('div', { class: 'row' });
  if (arc) actions.append(button(`Exporter ${arc.id}.json`, () => download(`${arc!.id}.json`, JSON.stringify(arc, null, 2) + '\n')));
  actions.append(button('Importer un arc', () => file.click()));
  if (changed.length) {
    actions.append(
      button(
        'Revenir aux arcs du dépôt',
        async () => {
          if (!confirm('Oublier les modifications faites sur cet appareil ?')) return;
          resetLocalArcs();
          await fetchArcs();
          arc = arcs.find((a) => a.id === arc?.id) ?? arcs.find((a) => a.status === 'open') ?? arcs[0];
          scoutRows = [];
          plan = undefined;
          render();
          previewNext(0);
        },
        'danger',
      ),
    );
  }
  s.append(actions, file);
  return s;
}

// ------------------------------------------------------------ rendu

/** Un arc de pack s'affiche avec les noms de son thème : la régie se recharge dans ce thème si besoin. */
function followArcTheme(): boolean {
  // Un arc sans thème garde le thème de la régie (aperçu d'un arc de base dans un autre thème).
  if (!arc?.theme || arc.theme === themeId) return false;
  const q = new URLSearchParams(location.search);
  q.set('theme', arc.theme);
  q.set('arc', arc.id);
  location.replace(`${location.pathname}?${q}`);
  return true;
}

// ------------------------------------------------------------ onglets

type TabId = 'publication' | 'reglages' | 'arc' | 'son' | 'mecaniques' | 'donnees';
const TABS: { id: TabId; label: string }[] = [
  { id: 'publication', label: 'Publication' },
  { id: 'reglages', label: 'Réglages' },
  { id: 'arc', label: 'Arc' },
  { id: 'son', label: 'Son' },
  { id: 'mecaniques', label: 'Mécaniques' },
  { id: 'donnees', label: 'Données' },
];
const tabBar = document.getElementById('tabs')!;
const isTab = (x: string | null | undefined): x is TabId => TABS.some((t) => t.id === x);
/** Onglet ouvert : lien direct (#reglages), sinon celui de cette visite, sinon Publication. */
let currentTab: TabId = (() => {
  const hash = location.hash.slice(1);
  if (isTab(hash)) return hash;
  try {
    const saved = sessionStorage.getItem('regie.tab');
    if (isTab(saved)) return saved;
  } catch {
    // stockage indisponible
  }
  return 'publication';
})();

/** Bloc où afficher le message d'un enregistrement : la première section de l'onglet ouvert. */
function noticeTarget(): HTMLElement {
  return app.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden]) section') ?? app;
}

/**
 * Bascule d'onglet sans rien reconstruire : tous les panneaux restent dans la page (le formulaire Réglages alimente
 * l'aperçu brouillon, les commentaires collés du vote ne sont pas perdus).
 */
function showTab(id: TabId): void {
  const panels = [...app.querySelectorAll<HTMLElement>('[role="tabpanel"]')];
  const target = panels.find((p) => p.id === `tab-${id}`) ?? panels[0];
  if (!target) return;
  currentTab = target.id.slice(4) as TabId;
  for (const p of panels) p.hidden = p !== target;
  for (const b of tabBar.querySelectorAll<HTMLButtonElement>('button[role="tab"]')) {
    const on = b.dataset.tab === currentTab;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  try {
    sessionStorage.setItem('regie.tab', currentTab);
  } catch {
    // stockage indisponible
  }
  history.replaceState(null, '', `${location.pathname}${location.search}#${currentTab}`);
}

/** Barre d'onglets : seulement ceux qui ont un contenu ; badge éventuel (« ! » : quelque chose à faire). */
function renderTabs(panels: Map<TabId, HTMLElement[]>, badges: Partial<Record<TabId, { text: string; kind?: string; title: string }>>): void {
  tabBar.replaceChildren();
  app.replaceChildren();
  const ids = TABS.filter((t) => panels.has(t.id));
  for (const t of ids) {
    const b = el('button', { type: 'button', role: 'tab', id: `tabbtn-${t.id}`, 'aria-controls': `tab-${t.id}`, 'data-tab': t.id }, t.label);
    const badge = badges[t.id];
    if (badge) b.append(el('span', { class: `badge ${badge.kind ?? ''}`, title: badge.title }, badge.text));
    b.onclick = () => showTab(t.id);
    b.onkeydown = (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      const i = ids.findIndex((x) => x.id === t.id);
      const next = ids[(i + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
      showTab(next.id);
      document.getElementById(`tabbtn-${next.id}`)?.focus();
    };
    tabBar.append(b);
    app.append(el('div', { class: 'panel', role: 'tabpanel', id: `tab-${t.id}`, 'aria-labelledby': `tabbtn-${t.id}` }, ...panels.get(t.id)!));
  }
  showTab(panels.has(currentTab) ? currentTab : ids[0].id);
}

/**
 * Retour en arrière après une mauvaise manip : défaire la dernière journée figée (tant que son vote n'est pas validé),
 * ou annuler le dernier vote validé (tant que la journée suivante n'est pas figée). Une étape à la fois, à rebours.
 */
function undoRow(a: Arc, box: HTMLElement): HTMLElement {
  const row = el('div', { class: 'row' }, el('span', { class: 'muted' }, 'Revenir en arrière :'));
  const d = undoableDay(a);
  if (d !== undefined) {
    const b = button(`↩ Défaire la journée ${d} figée`, async () => {
      if (!confirm(`Défaire la journée ${d} ? Ses ${dayEpisodes(a, d).length} manche(s) figée(s) sont retirées de l'arc (vidéos déjà rendues à refaire).`)) return;
      await saveArc(unfreezeDay(a), box, `Journée ${d} défaite : la recomposer puis la figer.`);
    });
    b.classList.add('small');
    row.append(b);
  }
  const voted = a.days.filter((x) => x.closed).at(-1);
  if (voted && canCancelVote(a, voted.number)) {
    const b = button(`↩ Annuler le vote du jour ${voted.number}${voted.unlocked ? ` (${heroName(voted.unlocked)})` : ''}`, async () => {
      if (!confirm(`Annuler le vote du jour ${voted.number} ? Il faudra le revalider.`)) return;
      await saveArc(cancelVote(a, voted.number), box, `Vote du jour ${voted.number} annulé : à revalider.`);
    });
    b.classList.add('small');
    row.append(b);
  } else if (voted && d !== undefined && d === voted.number + 1) row.append(el('span', { class: 'muted' }, `(pour changer le vote du jour ${voted.number}, défaire d'abord la journée ${d})`));
  if (row.children.length === 1) row.append(el('span', { class: 'muted' }, 'rien à défaire'));
  return row;
}

/**
 * Onglet Publication : la procédure du README en étapes (1 vote de la veille, 2 composer, 3 figer, 4 enregistrer,
 * 5 légendes et heures). Journée figée et complète : son enregistrement passe en tête, avant son vote.
 */
function publicationPanel(a: Arc): { sections: HTMLElement[]; badge?: { text: string; kind?: string; title: string } } {
  const pending = pendingDay(a);
  const publish = publishSection(a);
  const next = nextSection(a);
  const vote = pending ? voteSection(a, pending) : undefined;
  const lastDay = a.days.at(-1);
  // Journée complète et figée, son vote ne se compte que demain : aujourd'hui, il reste à enregistrer et publier.
  const dayDone = !!lastDay && !!pending && pending.number === lastDay.number && dayEpisodes(a, lastDay.number).length === ROUNDS_PER_DAY;
  const closed = a.status === 'closed';
  type State = 'done' | 'now' | 'todo';
  // Journée figée en attente de son vote : le même état vaut le soir (enregistrer) et le lendemain (valider le vote).
  const steps: { label: string; state: State; target?: HTMLElement; why?: string }[] = [
    { label: pending ? `Valider le vote du jour ${pending.number}` : 'Valider le vote de la veille', state: pending ? 'now' : 'done', target: vote, why: !pending ? 'rien à valider' : dayDone ? 'après la clôture du vote' : undefined },
    { label: 'Composer la journée', state: plan ? 'done' : pending || closed ? 'todo' : 'now', target: next },
    { label: 'Figer la journée', state: plan ? 'now' : 'todo', target: next },
    { label: 'Enregistrer chaque manche', state: dayDone ? 'now' : 'todo', target: publish, why: publish ? `journée ${dayOf(a.episodes.at(-1)!.number)}` : undefined },
    { label: 'Légendes, heures, Buffer', state: dayDone ? 'now' : 'todo', target: publish },
  ];
  if (closed) steps.forEach((st) => st.state !== 'done' && (st.why = 'arc clos'));
  const list = el('ol', { class: 'steps' });
  for (const st of steps) {
    const li = el('li', { class: st.state }, el('span', {}, st.label));
    if (st.why) li.append(el('span', { class: 'muted' }, ` · ${st.why}`));
    if (st.target) {
      li.classList.add('link');
      li.onclick = () => st.target!.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    list.append(li);
  }
  const head = el('section', { class: 'wide steps-box' }, el('h2', {}, 'PROCÉDURE DE PUBLICATION'), list);
  head.append(undoRow(a, head));
  if (offline) head.append(el('p', { class: 'muted' }, 'Version en ligne : les arcs sont gardés dans ce navigateur (onglet Données pour exporter).'));
  // Étape en cours mise en évidence.
  const now = steps.find((st) => st.state === 'now')?.target;
  now?.classList.add('step-now');
  const order = dayDone ? [publish, vote, next] : [vote, next, publish];
  const badge = pending ? { text: '!', title: `Vote du jour ${pending.number} à valider` } : undefined;
  return { sections: [head, ...order.filter((x): x is HTMLElement => !!x)], badge };
}

function render(): void {
  if (followArcTheme()) return;
  arcSelect.replaceChildren(...arcs.map((a) => el('option', { value: a.id }, `${a.title}${a.status === 'closed' ? ' (clos)' : ''}`)));
  if (arc) arcSelect.value = arc.id;
  // Un arc de pack impose son thème : le menu le montre sans permettre d'en changer.
  themeSelect.disabled = !!arc?.theme;
  themeSelect.title = arc?.theme ? `Thème imposé par l'arc ${arc.id}` : 'Thème de la régie et de l’aperçu';
  const panels = new Map<TabId, HTMLElement[]>();
  const badges: Partial<Record<TabId, { text: string; kind?: string; title: string }>> = {};
  if (!arc) {
    panels.set('arc', [endSection(parseArc({ id: 'arc', title: '', heroes: data.heroes.slice(0, 2).map((h) => h.id), status: 'closed' }, data))]);
  } else {
    const n = arc.episodes.length;
    arcInfo.textContent = `${arc.days.length} journée(s) · ${n} manche(s) · ${arc.status === 'open' ? 'ouvert' : 'clos'}`;
    const pub = publicationPanel(arc);
    panels.set('publication', pub.sections);
    if (pub.badge) badges.publication = pub.badge;
    panels.set('reglages', [settingsSection(arc), el('section', {}, el('h2', {}, 'HORAIRES ET LÉGENDES'), publishingSettings(arc))]);
    panels.set('arc', [arcSection(arc), gmSection(arc), endSection(arc)]);
    if (arc.status === 'closed') badges.arc = { text: 'clos', kind: 'muted', title: 'Arc clos' };
  }
  panels.set('son', [soundSection()]);
  panels.set('mecaniques', [mechanicsSection(data, el)]);
  if (offline) {
    panels.set('donnees', [offlineSection()]);
    badges.donnees = { text: '•', kind: 'warn', title: 'Version en ligne : arcs gardés sur cet appareil' };
  }
  renderTabs(panels, badges);
}

arcSelect.onchange = () => {
  arc = arcs.find((a) => a.id === arcSelect.value);
  worker?.terminate();
  scoutRows = [];
  plan = undefined;
  dayCount = undefined;
  render();
  previewNext(0);
};

fetchArcs()
  .then(() => {
    const wanted = new URLSearchParams(location.search).get('arc');
    arc = arcs.find((a) => a.id === wanted) ?? arcs.find((a) => a.status === 'open') ?? arcs[0];
    render();
    previewNext(0);
  })
  .catch((e) => {
    app.append(el('section', {}, el('p', { class: 'msg err' }, (e as Error).message)));
  });
