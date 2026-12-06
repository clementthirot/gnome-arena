// Page affiche.html : affiche de couverture des vidéos courtes (Shorts, Reels, TikTok), 1080 × 1920.
// Par défaut, elle part de l'arc ouvert et de la prochaine journée : le héros du pouvoir du jour en vedette, l'accroche
// tirée de src/data/affiche.json. Tout reste modifiable dans le panneau, puis « Télécharger (PNG) ».
// Paramètres (aperçus et rendu automatique) :
//   ?arc=arc1&day=4&manche=2       journée (et manche) de l'arc ; sans arc ni jour : la prochaine journée
//   ?star=carl&talent=t_geant&votes=1   vedette, pouvoir et voix imposés (aperçu sans arc)
//   ?score=1-2                     score de la série avant la manche, « lutins-vilains » (sinon celui de l'arc)
//   ?hook=…&tagline=…              textes imposés ; ?guides=1 recadrage 3:4 des grilles de profil
//   ?export=1                      page nue pour npm run render : window.__poster = { done, error, png }
import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/700.css';
import { loadGameData, type GameData } from '../data';
import raw from '../data/affiche.json';
import talentsRaw from '../data/talents.json';
import { dayOf, firstOfDay, heroTeam, isDecisive, parseArc, powerOfDay, ROUNDS_PER_DAY, scoreBefore, type Arc, type Score } from '../data/arc';
import { CHARTE } from '../render/charte';
import { THEMES } from '../render/themes';
import { offlineArcs, relayArcs } from '../regie/store';
import { drawPoster, POSTER_HEROES, type PosterSpec } from './compose';

interface Template {
  titre: string;
  accroche: Record<string, string>;
  bas: string;
}
const template = raw as unknown as Template;

declare global {
  interface Window {
    __poster?: { done: boolean; error?: string; png?: string };
  }
}

const params = new URLSearchParams(location.search);
const exporting = params.get('export') === '1';

interface State {
  arc?: Arc;
  day: number;
  manche?: number;
  star: string;
  talent: string;
  votes: number;
  /** Score de la série avant la manche (0–0 pour la journée entière : on ne dévoile jamais un résultat). */
  score: Score;
  hook: string;
  tagline: string;
  guides: boolean;
  /** Textes retouchés à la main : on ne les régénère plus quand la vedette change. */
  hookEdited: boolean;
  taglineEdited: boolean;
}

const theme = THEMES.noel ?? {};
const teams = {
  gnomes: { label: theme.teams?.gnomes?.label ?? 'LUTINS', color: theme.teams?.gnomes?.main ?? '#7ee07e' },
  goblins: { label: theme.teams?.goblins?.label ?? 'VILAINS', color: theme.teams?.goblins?.main ?? '#b48cff' },
};

const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{([a-zA-Z_]+)\}/g, (all, k: string) => (k in values ? String(values[k]) : all));

function heroName(data: GameData, id: string): string {
  return data.heroes.find((h) => h.id === id)?.name ?? id;
}
/** Nom court pour l'affiche : sans article (« La Patate Raclette » → « Patate Raclette »). */
function shortName(data: GameData, id: string): string {
  return heroName(data, id).replace(/^(Le|La|Les|L')\s*/i, '');
}
function talentLabel(data: GameData, id: string): string {
  return data.equipment.find((e) => e.id === id)?.label ?? id;
}
function heroTalents(data: GameData, id: string): string[] {
  return talentsOf(id).filter((t) => data.equipment.some((e) => e.id === t && e.talent));
}
function talentsOf(id: string): string[] {
  const h = (talentsRaw as unknown as { heroes: Record<string, { talents: string[]; reserve?: string[] }> }).heroes[id];
  return h ? [...h.talents, ...(h.reserve ?? [])] : [];
}

function autoTagline(s: State): string {
  const arcTitle = (s.arc?.title ?? 'L’arène de l’Avent').toUpperCase();
  const values = { arc: arcTitle, jour: s.day, manche: s.manche ?? 1, manches: ROUNDS_PER_DAY };
  return fill(template.titre, values);
}

function autoHook(data: GameData, s: State): string {
  if (!s.star || !s.talent) return template.accroche.sansPouvoir;
  const values = {
    heros: shortName(data, s.star),
    HEROS: shortName(data, s.star).toUpperCase(),
    talent: talentLabel(data, s.talent),
    TALENT: talentLabel(data, s.talent).toUpperCase(),
    voix: s.votes === 1 ? '1 SEUL VOTE' : `${s.votes} VOTES`,
    lutins: teams.gnomes.label,
    vilains: teams.goblins.label,
  };
  return fill(template.accroche[s.talent] ?? template.accroche.defaut, values);
}

function spec(data: GameData, s: State): PosterSpec {
  const ids = s.arc ? s.arc.heroes.filter((h) => POSTER_HEROES.includes(h)) : POSTER_HEROES;
  return {
    star: s.star || undefined,
    heroes: ids.map((id) => ({ id, team: heroTeam(data, id) ?? 'gnomes' })),
    tagline: s.tagline,
    hook: s.hook,
    plate: s.star ? { name: shortName(data, s.star).toUpperCase(), power: s.talent ? talentLabel(data, s.talent).toUpperCase() : undefined } : undefined,
    teams,
    day: s.day,
    round: s.manche ? `MANCHE ${s.manche}/${ROUNDS_PER_DAY}` : undefined,
    score: { ...s.score, decisive: s.manche ? isDecisive(firstOfDay(s.day) + s.manche - 1, s.score) : false },
    footer: template.bas,
    guides: s.guides,
    seed: s.day * 7 + (s.manche ?? 0),
  };
}

async function loadArcs(data: GameData): Promise<Arc[]> {
  const list = (await relayArcs()) ?? offlineArcs();
  const out: Arc[] = [];
  for (const a of list) {
    try {
      out.push(parseArc(a, data));
    } catch (e) {
      console.warn(`[affiche] arc ${a.id} ignoré : ${(e as Error).message}`);
    }
  }
  return out;
}

/** Vedette et pouvoir d'une journée : le dernier vote validé avant elle. */
/** Score de la série avant la manche demandée (journée entière : 0–0). */
function arcScore(arc: Arc | undefined, day: number, manche: number | undefined): Score {
  return arc && manche ? scoreBefore(arc, firstOfDay(day) + manche - 1) : { gnomes: 0, goblins: 0 };
}
function parseScore(value: string | null): Score | undefined {
  const m = value ? /^(\d)-(\d)$/.exec(value) : null;
  return m ? { gnomes: Number(m[1]), goblins: Number(m[2]) } : undefined;
}

function fromArc(data: GameData, arc: Arc, day: number): { star: string; talent: string; votes: number } | undefined {
  const p = powerOfDay(arc, firstOfDay(day), data);
  if (!p) return undefined;
  return { star: p.recipient, talent: p.talent, votes: p.votes?.[p.recipient] ?? 1 };
}

async function initialState(data: GameData, arcs: Arc[]): Promise<State> {
  const wanted = params.get('arc');
  const arc = wanted ? arcs.find((a) => a.id === wanted) : (arcs.find((a) => a.status === 'open') ?? arcs[0]);
  const next = arc ? dayOf(arc.episodes.length + 1) : 1;
  const day = Number(params.get('day')) || (arc?.episodes.length ? dayOf(arc.episodes.at(-1)!.number) : next);
  const manche = Number(params.get('manche')) || undefined;
  const pod = arc ? fromArc(data, arc, day) : undefined;
  const star = params.get('star') ?? pod?.star ?? '';
  const talent = params.get('talent') ?? (star && star === pod?.star ? pod.talent : star ? (talentsOf(star)[0] ?? '') : '');
  const votes = Number(params.get('votes')) || (star === pod?.star ? pod.votes : 1);
  const score = parseScore(params.get('score')) ?? arcScore(arc, day, manche);
  const s: State = { arc, day, manche, star, talent, votes, score, hook: '', tagline: '', guides: params.get('guides') === '1', hookEdited: params.has('hook'), taglineEdited: params.has('tagline') };
  s.hook = params.get('hook') ?? autoHook(data, s);
  s.tagline = params.get('tagline') ?? autoTagline(s);
  return s;
}

async function runExport(data: GameData, arcs: Arc[]) {
  window.__poster = { done: false };
  try {
    const s = await initialState(data, arcs);
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    await drawPoster(canvas, spec(data, s));
    window.__poster = { done: true, png: canvas.toDataURL('image/png') };
  } catch (e) {
    window.__poster = { done: true, error: (e as Error).message };
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
}

async function runPage(data: GameData, arcs: Arc[]) {
  const s = await initialState(data, arcs);
  const root = document.getElementById('app')!;
  const canvas = el('canvas', { id: 'poster' });
  const status = el('p', { className: 'status' });

  let drawing = Promise.resolve();
  let pending = false;
  const redraw = () => {
    if (pending) return;
    pending = true;
    drawing = drawing.then(async () => {
      pending = false;
      try {
        await drawPoster(canvas, spec(data, s));
        status.textContent = '';
      } catch (e) {
        status.textContent = `Erreur : ${(e as Error).message}`;
      }
    });
  };

  const field = (label: string, input: HTMLElement, hint?: string) => el('label', {}, el('span', {}, label), input, ...(hint ? [el('small', {}, hint)] : []));

  // Journée
  const arcSel = el('select');
  arcSel.append(el('option', { value: '', textContent: 'Sans arc (choix à la main)' }), ...arcs.map((a) => el('option', { value: a.id, textContent: a.title })));
  arcSel.value = s.arc?.id ?? '';
  const dayIn = el('input', { type: 'number', min: '1', value: String(s.day) });
  const mancheSel = el('select');
  mancheSel.append(el('option', { value: '', textContent: 'Journée entière' }), ...Array.from({ length: ROUNDS_PER_DAY }, (_, i) => el('option', { value: String(i + 1), textContent: `Manche ${i + 1}` })));
  mancheSel.value = s.manche ? String(s.manche) : '';

  const gnomesIn = el('input', { type: 'number', min: '0', max: '4', value: String(s.score.gnomes) });
  const goblinsIn = el('input', { type: 'number', min: '0', max: '4', value: String(s.score.goblins) });
  const syncScore = () => {
    s.score = arcScore(s.arc, s.day, s.manche);
    gnomesIn.value = String(s.score.gnomes);
    goblinsIn.value = String(s.score.goblins);
  };
  const scoreInput = () => {
    s.score = { gnomes: Math.max(0, Number(gnomesIn.value) || 0), goblins: Math.max(0, Number(goblinsIn.value) || 0) };
    redraw();
  };
  gnomesIn.oninput = goblinsIn.oninput = scoreInput;

  // Vedette
  const starSel = el('select');
  starSel.append(el('option', { value: '', textContent: 'Aucune (affiche d’ensemble)' }), ...POSTER_HEROES.map((id) => el('option', { value: id, textContent: heroName(data, id) })));
  const talentSel = el('select');
  const votesIn = el('input', { type: 'number', min: '1', value: String(s.votes) });
  const fillTalents = () => {
    talentSel.replaceChildren(...heroTalents(data, s.star).map((t) => el('option', { value: t, textContent: talentLabel(data, t) })));
    if (!heroTalents(data, s.star).includes(s.talent)) s.talent = heroTalents(data, s.star)[0] ?? '';
    talentSel.value = s.talent;
    talentSel.disabled = votesIn.disabled = !s.star;
  };
  starSel.value = s.star;
  fillTalents();

  // Textes
  const hookIn = el('textarea', { rows: 3, value: s.hook });
  const tagIn = el('input', { type: 'text', value: s.tagline });
  const resetBtn = el('button', { type: 'button', className: 'ghost', textContent: '↺ Textes automatiques' });
  const guidesIn = el('input', { type: 'checkbox', checked: s.guides });

  const autoTexts = () => {
    if (!s.hookEdited) hookIn.value = s.hook = autoHook(data, s);
    if (!s.taglineEdited) tagIn.value = s.tagline = autoTagline(s);
  };
  const fromJourney = () => {
    if (!s.arc) return;
    const pod = fromArc(data, s.arc, s.day);
    s.star = pod?.star ?? '';
    s.talent = pod?.talent ?? '';
    s.votes = pod?.votes ?? 1;
    starSel.value = s.star;
    votesIn.value = String(s.votes);
    fillTalents();
  };

  arcSel.onchange = () => {
    s.arc = arcs.find((a) => a.id === arcSel.value);
    fromJourney();
    syncScore();
    autoTexts();
    redraw();
  };
  dayIn.oninput = () => {
    s.day = Math.max(1, Number(dayIn.value) || 1);
    fromJourney();
    syncScore();
    autoTexts();
    redraw();
  };
  mancheSel.onchange = () => {
    s.manche = Number(mancheSel.value) || undefined;
    syncScore();
    autoTexts();
    redraw();
  };
  starSel.onchange = () => {
    s.star = starSel.value;
    fillTalents();
    autoTexts();
    redraw();
  };
  talentSel.onchange = () => {
    s.talent = talentSel.value;
    autoTexts();
    redraw();
  };
  votesIn.oninput = () => {
    s.votes = Math.max(1, Number(votesIn.value) || 1);
    autoTexts();
    redraw();
  };
  hookIn.oninput = () => {
    s.hook = hookIn.value;
    s.hookEdited = true;
    redraw();
  };
  tagIn.oninput = () => {
    s.tagline = tagIn.value;
    s.taglineEdited = true;
    redraw();
  };
  resetBtn.onclick = () => {
    s.hookEdited = s.taglineEdited = false;
    autoTexts();
    redraw();
  };
  guidesIn.onchange = () => {
    s.guides = guidesIn.checked;
    redraw();
  };

  const download = el('button', { type: 'button', textContent: '⬇ Télécharger (PNG 1080 × 1920)' });
  download.onclick = async () => {
    const guides = s.guides;
    s.guides = false;
    await drawPoster(canvas, spec(data, s));
    const pad = (n: number) => String(n).padStart(2, '0');
    const name = `affiche-jour${pad(s.day)}${s.manche ? `-manche${s.manche}` : ''}${s.star ? `-${s.star}` : ''}.png`;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = el('a', { href: URL.createObjectURL(blob), download: name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, 'image/png');
    s.guides = guides;
    redraw();
  };

  const panel = el(
    'aside',
    {},
    el('h1', {}, 'Affiche des vidéos courtes'),
    el('p', { className: 'lead' }, 'Couverture verticale pour Shorts, Reels et TikTok, composée comme une affiche de cinéma. Le héros du pouvoir du jour est en vedette ; l’accroche vient de src/data/affiche.json. Mettre un passage entre *astérisques* pour le passer en jaune.'),
    el('fieldset', {}, el('legend', {}, 'Journée'), field('Arc', arcSel), field('Jour', dayIn), field('Manche', mancheSel, 'Ajoute « MANCHE k/5 » sous le jour.'), el('div', { className: 'pair' }, field(`Score ${teams.gnomes.label.toLowerCase()}`, gnomesIn), field(`Score ${teams.goblins.label.toLowerCase()}`, goblinsIn)), el('small', { className: 'hint' }, 'Score de la série avant la manche, jamais le résultat (0–0 pour la journée entière).')),
    el('fieldset', {}, el('legend', {}, 'Vedette'), field('Héros', starSel), field('Pouvoir', talentSel), field('Voix reçues', votesIn)),
    el('fieldset', {}, el('legend', {}, 'Textes'), field('Accroche', hookIn), field('Ligne du haut', tagIn), resetBtn),
    el('label', { className: 'check' }, guidesIn, el('span', {}, 'Repères : recadrage 3:4 des grilles de profil')),
    download,
    status,
    el('p', { className: 'links' }, el('a', { href: './regie.html', textContent: '← Régie' })),
  );
  root.append(panel, el('main', {}, canvas));
  redraw();
}

async function main() {
  await Promise.all([document.fonts.load(`400 44px ${CHARTE.font.css}`), document.fonts.load(`700 44px ${CHARTE.font.css}`)]);
  const data = loadGameData();
  const arcs = await loadArcs(data);
  if (exporting) await runExport(data, arcs);
  else await runPage(data, arcs);
}

main().catch((e) => {
  console.error(e);
  if (exporting) window.__poster = { done: true, error: (e as Error).message };
  else document.body.textContent = `Erreur : ${(e as Error).message}`;
});
