// Régie : préparer l'épisode officiel du jour (scout, héros proposés au vote), produire la journée de publication
// (officiel puis satellites, chacun avec sa seed et son badge), déclencher un événement maître du jeu, régler l'arc
// (biome, effectifs, incidents, gags), compter les votes, clore un arc. Les arcs sont lus et
// écrits par le relais du serveur de dev (vite.config.ts), qui les valide avant d'écrire. Sans relais
// (version en ligne sur GitHub Pages), ils sont gardés dans ce navigateur : voir store.ts.
import '@fontsource/pixelify-sans/400.css';
import { loadGameData } from '../data';
import { applyThemeLabels, BASE_THEME, THEMES, themeId } from '../render/themes';
import {
  activeGmEvents,
  cancelGmEvent,
  cancelVote,
  canCancelVote,
  countVotes,
  GM_EVENTS,
  killsBefore,
  nextTalent,
  parseArc,
  recordVote,
  talentList,
  talentsAt,
  triggerGmEvent,
  voteCandidates,
  type Arc,
  type ArcSettings,
  type Episode,
} from '../data/arc';
import type { TeamId } from '../data/schema';
import { END_LABEL, pickSatellites, WINNER_LABEL } from '../tools/metrics';
import { freezeEpisode } from './freeze';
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
let scoutRows: ScoutRow[] = [];
let picked: ScoutRow | undefined;
let worker: Worker | undefined;
/** Lecture des réglages tels qu'ils sont dans le formulaire (même non enregistrés). */
let readSettings: (() => ArcSettings) | undefined;
/** Carte de vote en cours de préparation (héros proposés, dans l'ordre des numéros). */
let draftVote: string[] | undefined;
/** Journée de publication : seeds des satellites d'entraînement, tirées par le scout du jour. */
let dayRows: ScoutRow[] = [];
let dayWorker: Worker | undefined;

// ------------------------------------------------------------ aperçu de l'arène (colonne de droite)

const frame = document.getElementById('preview') as HTMLIFrameElement;
const previewLabel = document.getElementById('previewLabel')!;

interface PreviewTarget {
  episode: number;
  seed: string;
  /** Réglages et vote en brouillon : seulement pour un épisode pas encore figé. */
  draft?: ArcSettings;
  vote?: string[];
  /** Type de vidéo (badge, satellites). */
  kind?: 'official' | 'training' | 'replay' | 'gag';
  label: string;
}
let previewTarget: PreviewTarget | undefined;

function previewUrl(t: PreviewTarget): string {
  const q = new URLSearchParams({ arc: arc!.id, ep: String(t.episode), seed: t.seed });
  if (t.draft) q.set('draft', JSON.stringify(t.draft));
  if (t.vote) q.set('vote', t.vote.join(','));
  if (t.kind && t.kind !== 'official') q.set('kind', t.kind);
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
/** Aperçu du prochain épisode avec l'état courant du formulaire, après une courte pause de saisie. */
function previewNext(delay = 600): void {
  window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(() => {
    if (!arc) return;
    const n = arc.episodes.length + 1;
    const seed = picked ? String(picked.seed) : (previewTarget?.episode === n ? previewTarget.seed : String(n * 1000));
    preview({ episode: n, seed, draft: readSettings?.(), vote: picked ? draftVote : undefined, label: `Épisode ${n} · seed ${seed} · brouillon` });
  }, delay);
}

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
// Nouvelle seed au hasard pour le prochain épisode (la sélection du scout est abandonnée).
function randomSeed(): void {
  if (!arc) return;
  const n = arc.episodes.length + 1;
  const seed = String(Math.floor(Math.random() * 1_000_000));
  if (picked) {
    picked = undefined;
    render();
  }
  preview({ episode: n, seed, draft: readSettings?.(), label: `Épisode ${n} · seed ${seed} · brouillon` });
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
/** Épisode dont le vote n'est pas encore compté (plusieurs héros proposés, aucun déblocage). */
const pendingOf = (a: Arc) => a.episodes.find((e) => e.candidates.length > 1 && !e.unlocked);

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
  const node = el('details', { class: 'group' });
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
    message(app.querySelector('section') ?? app, okText, true);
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
    picked = undefined;
    render();
    message(app.querySelector('section') ?? app, `Refusé : ${body.error}.`, false);
    return false;
  }
  if (!res.ok) {
    message(status, `Refusé : ${body.error}`, false);
    return false;
  }
  await fetchArcs();
  arc = arcs.find((a) => a.id === next.id);
  render();
  message(app.querySelector('section') ?? app, okText, true);
  return true;
}

// ------------------------------------------------------------ sections

function arcSection(a: Arc): HTMLElement {
  const s = el('section', {}, el('h2', {}, 'ARC'));
  const n = a.episodes.length + 1;
  const talents = talentsAt(a, n, data);
  const kills = killsBefore(a, n);
  const table = el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Héros'), el('th', {}, 'Talents débloqués'), el('th', {}, 'Prochain'), el('th', {}, 'K.O. arc'))));
  const tbody = el('tbody');
  for (const id of a.heroes) {
    const team = heroTeam(id) ?? 'gnomes';
    const next = nextTalent(a, n, id, data);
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
  for (const g of activeGmEvents(a, n)) s.append(el('p', { class: 'muted' }, `⚡ ${GM_EVENTS.find((d) => d.id === g.event)?.label ?? g.event} sur ${heroName(g.target)} à l'épisode ${n}.`));

  for (const ep of a.episodes) {
    const line = `Ép. ${ep.number} · seed ${ep.seed} · ${WINNER_LABEL[ep.winner]} en ${ep.duration} s${ep.endType ? ` · ${END_LABEL[ep.endType]}` : ''}`;
    const block = el('div', { class: 'row' }, el('span', {}, line));
    if (ep.unlocked) {
      const votes = ep.votes ? ` (${ep.votes.join(' / ')})` : ' (d’office)';
      block.append(el('span', { class: 'muted' }, `→ ${heroName(ep.unlocked)} débloque un talent${votes}`));
      // Erreur de saisie : le vote reste annulable tant que l'épisode suivant n'est pas figé.
      if (ep.votes && canCancelVote(a, ep.number)) {
        const undo = button('Annuler le vote', async () => {
          if (!confirm(`Annuler le vote de l'épisode ${ep.number} (talent de ${heroName(ep.unlocked!)}) ?`)) return;
          await saveArc(cancelVote(a, ep.number), block, `Vote de l'épisode ${ep.number} annulé : à recompter.`);
        });
        undo.classList.add('small');
        block.append(undo);
      }
    } else if (ep.candidates.length) block.append(voteForm(a, ep));
    else block.append(el('span', { class: 'muted' }, '→ pas de vote (aucun héros à proposer)'));
    block.append(button('Revoir', () => preview({ episode: ep.number, seed: ep.seed, label: `Épisode ${ep.number} · seed ${ep.seed} · figé` })));
    s.append(block);
  }
  if (!a.episodes.length) s.append(el('p', { class: 'muted' }, 'Aucun épisode pour l’instant.'));
  return s;
}

/**
 * Vote « Débloque le talent caché de… » : voix saisies à la main, ou exports de commentaires de l'épisode officiel et
 * des satellites mis bout à bout (numéro ou nom du héros, une voix par auteur, arrivés avant la clôture).
 */
function voteForm(a: Arc, ep: Episode): HTMLElement {
  const box = el('div', {});
  box.append(el('div', { class: 'muted' }, `Vote en attente (clôture ${a.publishing.voteClose}) :`));
  const inputs = ep.candidates.map(() => numberInput(0));
  const row = el('div', { class: 'row' });
  ep.candidates.forEach((h, i) => row.append(el('label', {}, `${i + 1}. ${heroName(h)}`, inputs[i])));
  const comments = el('textarea', { rows: '3', placeholder: 'ou coller les exports de commentaires de toutes les vidéos du jour (auteur<TAB>texte, une ligne par commentaire, jusqu’à la clôture)' });
  comments.style.width = '100%';
  const apply = button(
    'Valider le vote',
    async () => {
      const fromComments = !!comments.value.trim();
      const names = ep.candidates.map((h) => [heroName(h), h]);
      const votes = fromComments ? countVotes(comments.value, ep.candidates.length, names) : inputs.map((i) => Math.max(0, Math.round(Number(i.value) || 0)));
      if (!votes.some((v) => v > 0)) {
        return message(box, fromComments ? `Aucun numéro de 1 à ${ep.candidates.length} ni nom de héros reconnu : vote refusé.` : 'Aucune voix saisie : vote refusé.', false);
      }
      const { arc: next, winner } = recordVote(a, ep.number, votes);
      const tie = votes.filter((v) => v === Math.max(...votes)).length > 1 ? ' Égalité de voix : le plus petit numéro l’emporte.' : '';
      await saveArc(next, box, `Vote compté (${votes.join(' / ')}) : ${heroName(winner)} débloque son prochain talent.${tie}`);
    },
    'ok',
  );
  box.append(row, comments, apply);
  return box;
}

/**
 * Journée de publication : l'épisode officiel (le vote) puis les satellites du jour, chacun avec sa seed et son badge.
 * Les satellites rejouent l'état du jour sans jamais rien écrire dans l'arc.
 */
function daySection(a: Arc): HTMLElement {
  const s = el('section', { class: 'wide' }, el('h2', {}, 'JOURNÉE DE PUBLICATION'));
  const close = el('input', { type: 'time', value: a.publishing.voteClose });
  const sats = numberInput(a.publishing.satellites, 1, 0, 10);
  const save = button('Enregistrer', () =>
    saveArc({ ...structuredClone(a), publishing: { voteClose: close.value || '18:00', satellites: Math.max(0, Math.min(10, Math.round(Number(sats.value) || 0))) } }, s, 'Réglages de publication enregistrés.'),
  );
  save.classList.add('small');
  s.append(el('div', { class: 'row' }, el('label', {}, 'Clôture du vote', close), el('label', {}, 'Satellites par jour', sats), save));
  const official = a.episodes.at(-1);
  if (!official) {
    s.append(el('p', { class: 'muted' }, 'Figer d’abord l’épisode officiel du jour (section suivante) : les satellites rejouent son état.'));
    return s;
  }
  const n = official.number;
  const day = n;
  const recordUrl = (q: Record<string, string>) => `./?${new URLSearchParams({ arc: a.id, ep: String(n), record: '1', ...q })}`;
  const rows: { label: string; kind: 'official' | 'training' | 'replay' | 'gag'; seed?: string }[] = [{ label: `Épisode officiel — jour ${day} — vote (seed ${official.seed})`, kind: 'official', seed: official.seed }];
  // Satellites : replay du meilleur moment, puis entraînements sur les meilleures seeds suivantes, puis gag.
  const count = a.publishing.satellites;
  const training = pickSatellites(dayRows, Math.max(0, count - 1), official.seed, official.endType);
  const plan: typeof rows = [];
  if (count >= 1) plan.push({ label: 'Replay au ralenti du meilleur moment', kind: 'replay' });
  for (const r of training) plan.push({ label: `Entraînement (seed ${r.seed}, ${END_LABEL[r.endType]})`, kind: 'training', seed: String(r.seed) });
  if (count >= 3 && plan.length < count) plan.push({ label: 'Gag : scénette d’ouverture', kind: 'gag', seed: String(n * 1000 + 777) });
  rows.push(...plan.slice(0, count));
  const list = el('div', {});
  for (const r of rows) {
    const q: Record<string, string> = r.kind === 'official' ? {} : { kind: r.kind, ...(r.seed && r.kind !== 'replay' ? { seed: r.seed } : {}) };
    const link = el('a', { href: recordUrl(q), target: '_blank' }, '● Enregistrer');
    list.append(
      el(
        'div',
        { class: 'row' },
        el('span', {}, r.label),
        button('Aperçu', () => preview({ episode: n, seed: r.seed ?? official.seed, kind: r.kind, label: `Jour ${day} · ${r.label}` })),
        link,
      ),
    );
  }
  s.append(list);
  const progress = el('span', { class: 'muted' });
  const scout = button('Chercher les seeds des satellites', () => {
    dayWorker?.terminate();
    dayRows = [];
    dayWorker = new Worker(new URL('./scout.worker.ts', import.meta.url), { type: 'module' });
    dayWorker.onmessage = (e: MessageEvent<ScoutMessage>) => {
      if (e.data.type === 'progress') {
        dayRows.push(e.data.row);
        progress.textContent = `${e.data.done}/40`;
      } else if (e.data.type === 'done') render();
      else progress.textContent = `Erreur : ${e.data.message}`;
    };
    dayWorker.postMessage({ arc: a, episode: n, from: n * 1000 + 500, runs: 40 } satisfies ScoutRequest);
  });
  if (count > 1 && training.length < count - 1) s.append(el('div', { class: 'row' }, scout, progress));
  s.append(
    el('p', { class: 'muted' }, 'Chaque satellite finit sur « Vote dans l’épisode du jour ! » ; leurs commentaires qui citent un héros comptent dans le vote s’ils arrivent avant la clôture.'),
    button('Tout ouvrir pour enregistrer', () => list.querySelectorAll('a').forEach((x) => window.open((x as HTMLAnchorElement).href, '_blank'))),
  );
  return s;
}

/** Événements maître du jeu : proposés par la régie, toujours déclenchés par l'auteur, enregistrés dans l'arc. */
function gmSection(a: Arc): HTMLElement {
  const s = el('section', {}, el('h2', {}, 'MAÎTRE DU JEU'));
  const n = a.episodes.length + 1;
  const talents = talentsAt(a, n, data);
  // Suggestion : le héros le plus avancé en talents (jamais déclenché d'office).
  const strongest = [...a.heroes].sort((x, y) => (talents[y]?.length ?? 0) - (talents[x]?.length ?? 0))[0];
  const hero = el('select');
  for (const h of a.heroes) hero.append(el('option', { value: h }, `${heroName(h)} (${talents[h]?.length ?? 0} talent(s))`));
  if (strongest) hero.value = strongest;
  const event = el('select');
  for (const g of GM_EVENTS) event.append(el('option', { value: g.id }, `${g.label} (${g.duration} ép.)`));
  s.append(
    el('p', { class: 'muted' }, `Sur l'épisode ${n}, annoncé au début du combat dans le bandeau.`),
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
        if (!confirm(`${GM_EVENTS.find((g) => g.id === event.value)!.label} sur ${heroName(hero.value)} à l'épisode ${n} ?`)) return;
        await saveArc(next, s, 'Événement enregistré dans l’arc.');
        previewNext(0);
      },
      'danger',
    ),
  );
  a.gmEvents.forEach((g, i) => {
    const played = a.episodes.some((e) => e.number >= g.episode);
    const row = el('div', { class: 'row' }, el('span', { class: 'muted' }, `Ép. ${g.episode}${g.duration > 1 ? ` à ${g.episode + g.duration - 1}` : ''} · ${GM_EVENTS.find((d) => d.id === g.event)?.label ?? g.event} sur ${heroName(g.target)}`));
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
  incidents.body.append(perMinuteField.node, el('div', { class: 'muted' }, 'Poids de chaque incident (0 = jamais)'));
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
    el('p', { class: 'muted' }, "L'aperçu de droite suit le formulaire ; « Enregistrer » applique les réglages au prochain épisode."),
    button(
      'Enregistrer les réglages',
      async () => {
        const next = structuredClone(a);
        next.settings = readSettings!();
        // Les lignes du scout dataient des anciens réglages : on les jette (sinon on figerait un combat fantôme).
        const hadScout = scoutRows.length > 0;
        worker?.terminate();
        scoutRows = [];
        picked = undefined;
        await saveArc(next, s, `Réglages enregistrés : ils s’appliquent au prochain épisode.${hadScout ? ' Relancer le scout.' : ''}`);
      },
      'ok',
    ),
  );
  return s;
}

function nextSection(a: Arc): HTMLElement {
  const n = a.episodes.length + 1;
  const s = el('section', { class: 'wide' }, el('h2', {}, `PROCHAIN ÉPISODE : ${n}`));
  if (a.status === 'closed') {
    s.append(el('p', { class: 'muted' }, 'Arc clos.'));
    return s;
  }
  const pending = pendingOf(a);
  if (pending) {
    s.append(el('p', { class: 'muted' }, `Compter d'abord le vote de l'épisode ${pending.number}.`));
    return s;
  }
  const runs = numberInput(100, 10, 10, 1000);
  const from = numberInput(n * 1000, 1, 0);
  const progress = el('span', { class: 'muted' });
  const scoutBtn = button('Lancer le scout', () => runScout(a, n, Number(from.value), Number(runs.value), progress));
  s.append(el('div', { class: 'row' }, el('label', {}, 'Seeds', runs), el('label', {}, 'à partir de', from), scoutBtn, progress));
  const previous = a.episodes.at(-1)?.endType;
  if (previous) s.append(el('p', { class: 'muted' }, `Fin précédente : ${END_LABEL[previous]} — les seeds qui finissent pareil sont pénalisées.`));

  if (scoutRows.length) {
    const table = el('table', {}, el('thead', {}, el('tr', {}, ...['Seed', 'Vainqueur', 'Durée', 'Fin', 'Avance du perdant', 'Score'].map((h) => el('th', {}, h)))));
    const tbody = el('tbody');
    for (const r of [...scoutRows].sort((x, y) => y.score - x.score).slice(0, 15)) {
      const tr = el(
        'tr',
        { class: `pick${picked?.seed === r.seed ? ' selected' : ''}` },
        el('td', {}, String(r.seed)),
        el('td', { class: r.winner === 'draw' ? '' : r.winner }, WINNER_LABEL[r.winner]),
        el('td', {}, `${r.duration.toFixed(1)} s`),
        el('td', {}, END_LABEL[r.endType]),
        el('td', {}, `+${(r.loserMaxLead * 100).toFixed(0)} %`),
        el('td', {}, r.score.toFixed(2)),
      );
      tr.onclick = () => {
        picked = r;
        render();
        previewNext(0);
      };
      tbody.append(tr);
    }
    table.append(tbody);
    s.append(table);
  }
  if (picked && picked.winner !== 'draw') s.append(planForm(a, n, picked));
  else if (picked) s.append(el('p', { class: 'msg err' }, 'Match nul : pas de camp perdant, donc pas de vote. Choisir une autre seed.'));
  return s;
}

function planForm(a: Arc, n: number, row: ScoutRow): HTMLElement {
  const box = el('div', {});
  const seed = String(row.seed);
  // Héros du camp perdant, règle d'exclusion appliquée d'office (arc.ts, commune avec la CLI) et modifiable à la main.
  const candidates = voteCandidates(a, n, row.winner, data);
  const boxes = candidates.map((c) => {
    const check = el('input', { type: 'checkbox' });
    check.checked = !c.excluded;
    check.onchange = () => (sync(), previewNext());
    const why = c.excluded === 'justUnlocked' ? ' — vient de débloquer un talent' : c.excluded === 'noTalentLeft' ? ' — plus de talent caché' : '';
    const label = el('label', {}, check, ` ${heroName(c.hero)} (${row.heroKills[c.hero] ?? 0} K.O.) → ${c.talent ? eqLabel(c.talent) : '—'}${why}`);
    return { hero: c.hero, check, label };
  });
  const chosen = () => boxes.filter((b) => b.check.checked).map((b) => b.hero).slice(0, 3);
  const sync = () => {
    draftVote = chosen();
  };
  sync();
  box.append(el('div', { class: 'row' }, el('strong', {}, `Seed ${seed}`), el('span', { class: row.winner }, `victoire des ${WINNER_LABEL[row.winner]} en ${row.duration.toFixed(1)} s`)));
  box.append(el('div', { class: 'muted' }, 'Débloque le talent caché de… (numérotés dans cet ordre) :'), ...boxes.map((b) => b.label));
  const actions = el('div', { class: 'row' });
  actions.append(
    button('Aperçu', () => previewNext(0)),
    button(
      "Figer l'épisode",
      async () => {
        let next: Arc;
        try {
          // Resimulé avec les réglages enregistrés : refusé si le combat diffère de la ligne du scout.
          next = freezeEpisode(a, n, seed, chosen(), data, row).arc;
        } catch (e) {
          return message(box, `Refusé : ${(e as Error).message}.`, false);
        }
        // Les seeds suivantes du scout servent aux satellites d'entraînement du jour.
        dayRows = scoutRows;
        scoutRows = [];
        picked = undefined;
        await saveArc(next, box, `Épisode ${n} figé : la journée de publication est prête plus haut.`);
      },
      'ok',
    ),
  );
  box.append(actions);
  return box;
}

function runScout(a: Arc, n: number, from: number, runs: number, progress: HTMLElement): void {
  worker?.terminate();
  scoutRows = [];
  picked = undefined;
  worker = new Worker(new URL('./scout.worker.ts', import.meta.url), { type: 'module' });
  const started = performance.now();
  worker.onmessage = (e: MessageEvent<ScoutMessage>) => {
    const m = e.data;
    if (m.type === 'progress') {
      scoutRows.push(m.row);
      progress.textContent = `${m.done}/${runs}`;
      if (m.done % 20 === 0) render();
    } else if (m.type === 'done') {
      progress.textContent = `${runs} seeds en ${((performance.now() - started) / 1000).toFixed(1)} s`;
      render();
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
  const rows: [keyof MixLevels, string, number][] = [['master', 'Général', 1], ...SOUND_CATEGORIES.map((c) => [c, CATEGORY_LABEL[c], c === 'music' ? 1 : 2] as [keyof MixLevels, string, number])];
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

function download(name: string, text: string): void {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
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
      message(app.querySelector('section') ?? app, `Arc ${parsed.id} importé.`, true);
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
          picked = undefined;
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

function render(): void {
  if (followArcTheme()) return;
  arcSelect.replaceChildren(...arcs.map((a) => el('option', { value: a.id }, `${a.title}${a.status === 'closed' ? ' (clos)' : ''}`)));
  if (arc) arcSelect.value = arc.id;
  app.replaceChildren();
  // Un arc de pack impose son thème : le menu le montre sans permettre d'en changer.
  themeSelect.disabled = !!arc?.theme;
  themeSelect.title = arc?.theme ? `Thème imposé par l'arc ${arc.id}` : 'Thème de la régie et de l’aperçu';
  if (offline) app.append(offlineSection());
  if (!arc) {
    app.append(endSection({ id: 'arc', title: '', heroes: [], status: 'closed', settings: {}, publishing: { voteClose: '18:00', satellites: 2 }, gmEvents: [], episodes: [] }), soundSection(), mechanicsSection(data, el));
    return;
  }
  arcInfo.textContent = `${arc.episodes.length} épisode(s) · ${arc.status === 'open' ? 'ouvert' : 'clos'}`;
  app.append(daySection(arc), nextSection(arc), arcSection(arc), gmSection(arc), settingsSection(arc), endSection(arc), soundSection(), mechanicsSection(data, el));
}

arcSelect.onchange = () => {
  arc = arcs.find((a) => a.id === arcSelect.value);
  scoutRows = [];
  picked = undefined;
  draftVote = undefined;
  dayRows = [];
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
