// Section MÉCANIQUES de la régie : toutes les mécaniques du jeu, pour faire le tri et mettre à jour les assets.
// Le catalogue écrit à la main (src/data/mechanics.json) est complété depuis les données : upgrades, incidents,
// signatures des héros. Pour chaque clé visuelle, l'état de l'asset dans le thème courant : image, dessin de secours, absent.
// Le tri (garder / revoir / retirer + note) reste dans ce navigateur, exportable en JSON.
import catalog from '../data/mechanics.json';
import type { GameData } from '../data/schema';
import { manifest } from '../render/manifest';
import { audioManifest, audioSlots } from '../render/audioManifest';
import { CATEGORY_LABEL } from '../render/audioMix';

export interface Mechanic {
  id: string;
  category: string;
  name: string;
  what: string;
  data: string;
  assets: string[];
}

type Verdict = '' | 'garder' | 'revoir' | 'retirer';
interface Triage {
  verdict: Verdict;
  note: string;
}

const KEY = 'gnome-arena.tri-mecaniques';

function loadTriage(): Record<string, Triage> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveTriage(all: Record<string, Triage>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // stockage indisponible : le tri n'est pas gardé
  }
}

export type AssetState = 'image' | 'dessin' | 'absent';

const serialized = JSON.stringify(manifest);

/** État d'une clé visuelle dans le manifeste du thème courant. */
export function assetState(key: string): AssetState {
  // Son : un fichier déclaré dans audio.manifest.json, sinon le synthé (le « dessin de secours » du son).
  const [kind, name] = key.split(':');
  if (name && (kind === 'sfx' || kind === 'music')) {
    const slot = kind === 'sfx' ? audioManifest.sfx[name] : audioManifest.music[name];
    return !slot ? 'absent' : slot.files.length ? 'image' : 'dessin';
  }
  const a = manifest.assets[key];
  if (a) return a.type === 'spritesheet' ? 'image' : 'dessin';
  const fx = manifest.effects[key];
  if (fx) return fx.sprite ? 'image' : 'dessin';
  const acc = manifest.accessories[key];
  if (acc) return acc.type === 'image' ? 'image' : 'dessin';
  const ovl = manifest.overlays[key];
  if (ovl) return ovl.type === 'image' ? 'image' : 'dessin';
  // Décors et interface : une image du dossier sprites qui porte ce nom.
  return serialized.includes(`/${key}.png`) ? 'image' : 'absent';
}

/** Catalogue complet : mécaniques écrites à la main, puis celles tirées des données. */
export function allMechanics(data: GameData): Mechanic[] {
  const out: Mechanic[] = (catalog.mechanics as Mechanic[]).map((m) => ({ ...m, assets: m.assets ?? [] }));
  const visualsOf = (effects: unknown): string[] => {
    const keys = new Set<string>();
    JSON.stringify(effects, (k, v) => {
      if (k === 'visual' || k === 'skin') keys.add(v as string);
      return v;
    });
    return [...keys];
  };
  for (const h of data.heroes) {
    const sig = h.upgrades.map((id) => data.equipment.find((e) => e.id === id)).filter((e) => e?.innate);
    out.push({
      id: `hero_${h.id}`,
      category: 'Héros et signatures',
      name: `${h.name}${h.active ? '' : ' (pack)'}`,
      what: `${h.label} · base ${h.base}${sig.length ? ` · signature : ${sig.map((e) => e!.label).join(', ')}` : ''}`,
      data: 'heroes.json',
      assets: [h.visual, ...sig.flatMap((e) => visualsOf(e!.special))],
    });
  }
  for (const e of data.equipment.filter((x) => !x.innate)) {
    const kinds = [e.special && 'pouvoir', e.attack && 'attaque de base', e.onHit && 'effet au contact', e.passive && 'aura', e.lifesteal && 'vol de vie', e.thorns && 'épines', e.stats.size !== 1 && 'taille'].filter(Boolean);
    out.push({
      id: `upgrade_${e.id}`,
      category: e.graft ? 'Upgrades de fin de partie (assets à venir)' : 'Upgrades votables',
      name: `${e.label}${e.pack ? ` (${e.pack})` : ''}`,
      what: e.graft ?? (kinds.length ? kinds.join(', ') : 'statistiques'),
      data: `equipment.json ${e.id}`,
      assets: [e.visual, ...visualsOf([e.special, e.onHit, e.passive])],
    });
  }
  for (const ev of data.events) {
    out.push({
      id: `event_${ev.id}`,
      category: "Incidents d'arène",
      name: `${ev.label}${ev.enabled ? '' : ' (désactivé)'}`,
      what: `cible ${ev.target}, poids ${ev.weight}, de ${ev.from} s${ev.until ? ` à ${ev.until} s` : ''}`,
      data: `events.json ${ev.id}`,
      assets: [ev.visual, ...visualsOf(ev.effects)],
    });
  }
  for (const a of audioSlots()) {
    out.push({
      id: `audio_${a.key.replace(':', '_')}`,
      category: `Son : ${CATEGORY_LABEL[a.category].toLowerCase()}`,
      name: a.key.split(':')[1],
      what: a.note,
      data: `audio.manifest.json${a.files.length ? ` · ${a.files.join(', ')}` : ''}`,
      assets: [a.key],
    });
  }
  return out;
}

type El = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Record<string, string>, ...children: (Node | string)[]) => HTMLElementTagNameMap[K];

const STATE_STYLE: Record<AssetState, string> = {
  image: 'color:#9be05a',
  dessin: 'color:#ffe14a',
  absent: 'color:#ff7a7a',
};

/** Section de la régie. */
export function mechanicsSection(data: GameData, el: El): HTMLElement {
  const triage = loadTriage();
  const list = allMechanics(data);
  const s = el('section', { class: 'wide' }, el('h2', {}, `MÉCANIQUES DU JEU (${list.length})`));
  const missing = list.filter((m) => m.assets.some((a) => assetState(a) !== 'image')).length;
  s.append(
    el(
      'p',
      { class: 'muted' },
      `Tout ce que le jeu sait faire, pour trier et mettre à jour les assets. État des assets dans ce thème : `,
      el('span', { style: STATE_STYLE.image }, 'image'),
      ', ',
      el('span', { style: STATE_STYLE.dessin }, 'dessin de secours'),
      ', ',
      el('span', { style: STATE_STYLE.absent }, 'absent'),
      ` (${missing} mécaniques sans image complète). Pour le son, vert = fichier, jaune = synthé ; déposer les fichiers dans public/audio/ et les déclarer dans src/render/audio.manifest.json (page d'écoute : section SON). Le tri reste dans ce navigateur.`,
    ),
  );
  const filter = el('select', { 'aria-label': 'Filtre' });
  for (const [v, label] of [['', 'Tout'], ['assets', 'Sans image complète'], ['revoir', 'À revoir'], ['retirer', 'À retirer'], ['untriaged', 'Pas encore trié']]) filter.append(el('option', { value: v }, label));
  const exportBtn = el('button', { class: 'small' }, 'Exporter le tri (JSON)');
  exportBtn.onclick = () => {
    const rows = list.map((m) => ({ id: m.id, name: m.name, category: m.category, ...(triage[m.id] ?? { verdict: '', note: '' }), assets: Object.fromEntries(m.assets.map((a) => [a, assetState(a)])) }));
    const blob = new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: 'tri-mecaniques.json' });
    a.click();
    URL.revokeObjectURL(a.href);
  };
  s.append(el('div', { class: 'row' }, el('span', { class: 'muted' }, 'Afficher :'), filter, exportBtn));
  const body = el('div');
  s.append(body);

  const draw = () => {
    body.replaceChildren();
    const f = filter.value;
    const shown = list.filter((m) => {
      const t = triage[m.id];
      if (f === 'assets') return m.assets.some((a) => assetState(a) !== 'image');
      if (f === 'untriaged') return !t?.verdict;
      if (f) return t?.verdict === f;
      return true;
    });
    const categories = [...new Set(shown.map((m) => m.category))];
    for (const cat of categories) {
      const rows = shown.filter((m) => m.category === cat);
      const th = (label: string, width: string) => el('th', { style: `width:${width}` }, label);
      const table = el('table', { style: 'table-layout:fixed;width:100%;font-size:13px' }, el('thead', {}, el('tr', {}, th('Mécanique', '18%'), th('Ce que ça fait', '38%'), th('Données', '14%'), th('Assets', '15%'), th('Tri', '15%'))));
      const tbody = el('tbody');
      for (const m of rows) {
        const t = triage[m.id] ?? { verdict: '' as Verdict, note: '' };
        const verdict = el('select', { 'aria-label': `Tri de ${m.name}` });
        for (const v of ['', 'garder', 'revoir', 'retirer']) verdict.append(el('option', { value: v }, v || '—'));
        verdict.value = t.verdict;
        const note = el('input', { type: 'text', placeholder: 'note', style: 'width:100%;margin-top:4px', 'aria-label': `Note sur ${m.name}` });
        note.value = t.note;
        const save = () => {
          triage[m.id] = { verdict: verdict.value as Verdict, note: note.value };
          saveTriage(triage);
        };
        verdict.onchange = save;
        note.onchange = save;
        const assets = el('td');
        m.assets.forEach((a, i) => {
          if (i) assets.append(' ');
          assets.append(el('code', { style: `${STATE_STYLE[assetState(a)]};display:inline-block;font-size:11px`, title: assetState(a) }, a));
        });
        tbody.append(el('tr', {}, el('td', {}, m.name), el('td', {}, m.what), el('td', { class: 'muted' }, m.data), assets, el('td', {}, verdict, ' ', note)));
      }
      table.append(tbody);
      const group = el('details', { class: 'group' }, el('summary', {}, cat, el('span', { class: 'sum' }, `${rows.length}`)), el('div', { class: 'body' }, table));
      body.append(group);
    }
  };
  filter.onchange = draw;
  draw();
  return s;
}
