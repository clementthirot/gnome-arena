// Page d'écoute (?mode=sound) : tous les emplacements du manifeste audio, groupés par catégorie, pour écouter chaque
// fichier et le repli synthétisé, lire la note et la source, et cocher ceux à remplacer (gardé dans ce navigateur,
// exportable en JSON). Le thème de l'URL s'applique (?mode=sound&theme=base).
import { sound } from '../render/audio';
import { audioManifest, audioSlots, type AudioSlotInfo } from '../render/audioManifest';
import { CATEGORY_LABEL, SOUND_CATEGORIES } from '../render/audioMix';
import { theme, themeId } from '../render/themes';

const KEY = 'gnome-arena.sons-a-remplacer';

function loadMarks(): Set<string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveMarks(marks: Set<string>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...marks].sort()));
  } catch {
    // stockage indisponible : la liste n'est pas gardée
  }
}

const CSS = `
html, body { overflow: auto !important; height: auto !important; }
body { background: #16131f; }
#sound { max-width: 960px; margin: 0 auto; padding: 16px; color: #ffffff; font: 16px/1.5 "Pixelify Sans", monospace; font-variant-ligatures: none; }
#sound h1 { font-size: 26px; margin: 0 0 4px; color: #ffe14a; text-shadow: 3px 3px 0 #000; }
#sound h2 { font-size: 20px; margin: 28px 0 10px; color: #ffe14a; text-shadow: 2px 2px 0 #000; }
#sound h2 small { color: #a098b0; font-size: 14px; text-shadow: none; }
#sound p { margin: 4px 0; }
#sound .muted { color: #a098b0; }
#sound .bar { position: sticky; top: 0; z-index: 2; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 10px 0; background: #16131f; border-bottom: 4px solid #000; }
#sound .bar .msg { flex: 1 1 200px; color: #9be05a; font-size: 14px; }
#sound button { font: inherit; font-size: 14px; min-height: 44px; padding: 8px 12px; color: #fff; background: #3d6cc4; border: 4px solid #000; box-shadow: 4px 4px 0 #000; cursor: pointer; touch-action: manipulation; }
#sound button:active { transform: translate(2px, 2px); box-shadow: 2px 2px 0 #000; }
#sound button.synth { background: #5a4a7a; }
#sound button.file { background: #3f9e4a; }
#sound button.bad { background: #6a2a30; color: #ff8080; cursor: default; }
#sound button.stop { background: #a02030; }
#sound button.export { background: #ffe14a; color: #141420; }
#sound .card { background: #2a1a10; border: 4px solid #000; box-shadow: 4px 4px 0 #000; padding: 12px; margin: 0 0 14px; }
#sound .card.marked { outline: 4px solid #ffb347; outline-offset: -8px; }
#sound .head { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; }
#sound .key { font-size: 18px; color: #ffe14a; }
#sound .tag { font-size: 12px; padding: 0 6px; border: 2px solid #000; }
#sound .tag.ok { background: #9be05a; color: #141420; }
#sound .tag.synthe { background: #ffe14a; color: #141420; }
#sound .meta { font-size: 13px; color: #a098b0; }
#sound .plays { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0 6px; }
#sound label.mark { display: inline-flex; gap: 8px; align-items: center; min-height: 44px; color: #ffb347; cursor: pointer; }
#sound label.mark input { width: 24px; height: 24px; accent-color: #ffb347; }
@media (max-width: 600px) { #sound { padding: 12px; } #sound h1 { font-size: 20px; } #sound button { flex: 1 1 40%; } }
`;

export function startSoundPage(root: HTMLElement): void {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);
  document.title = 'Écoute des sons';
  const marks = loadMarks();
  const slots = audioSlots();
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...children: (Node | string)[]) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    n.append(...children);
    return n;
  };
  const page = el('div');
  page.id = 'sound';
  root.replaceChildren(page);
  root.style.cssText = 'display:block;height:auto';

  // Le contexte audio ne démarre qu'après un geste : le premier toucher l'ouvre et lance le chargement des fichiers.
  const unlock = () => {
    sound.init();
    void sound.loading.then(refreshFiles);
  };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  const msg = el('span', 'msg');
  const say = (text: string) => {
    msg.textContent = text;
    window.setTimeout(() => msg.textContent === text && (msg.textContent = ''), 3000);
  };
  const stop = el('button', 'stop', '■ Couper la musique');
  stop.onclick = () => sound.stopMusic();
  const exportBtn = el('button', 'export');
  const countMarks = () => (exportBtn.textContent = `Exporter la liste (${marks.size})`);
  countMarks();
  exportBtn.onclick = () => exportMarks(marks, slots, say);
  page.append(
    el('h1', '', 'ÉCOUTE DES SONS'),
    el('p', 'muted', `Thème : ${theme.name ?? themeId ?? 'base'} · ${slots.length} emplacements · fichiers dans public/audio/, déclarés dans src/render/audio.manifest.json (docs/audio.md). Touchez l'écran une fois pour activer le son.`),
    el('div', 'bar', stop, exportBtn, msg),
  );

  /** Boutons de fichiers, à remettre à jour quand le chargement se termine. */
  const fileButtons: { file: string; button: HTMLButtonElement; label: string }[] = [];
  function refreshFiles(): void {
    for (const f of fileButtons) {
      const state = sound.fileState(f.file);
      f.button.className = state === 'failed' ? 'bad' : 'file';
      f.button.textContent = state === 'failed' ? `✗ ${f.label} (illisible)` : `▶ ${f.label}`;
      f.button.title = state === 'failed' ? `${f.file} : absent ou illisible, le synthé joue en jeu` : f.file;
    }
  }

  for (const category of SOUND_CATEGORIES) {
    const list = slots.filter((s) => s.category === category);
    if (!list.length) continue;
    page.append(el('h2', '', `${CATEGORY_LABEL[category].toUpperCase()} `, el('small', '', `${list.length}`)));
    for (const s of list) {
      const [kind, name] = s.key.split(':');
      const def = kind === 'sfx' ? audioManifest.sfx[name] : audioManifest.music[name];
      const card = el('div', `card${marks.has(s.key) ? ' marked' : ''}`);
      const head = el('div', 'head', el('span', 'key', name), el('span', 'muted', kind === 'music' ? 'musique' : 'bruitage'), s.files.length ? el('span', 'tag ok', `fichier × ${s.files.length}`) : el('span', 'tag synthe', 'synthé'));
      const loop = 'loop' in def ? ` · ${def.loop ? 'en boucle' : 'une fois'}` : '';
      const meta = el('p', 'meta', `volume ${def.volume} · ${def.pitch ? `hauteur ±${Math.round(def.pitch * 100)} %` : 'hauteur fixe'}${kind === 'sfx' ? ` · ${def.max} à la fois` : ''}${loop}`);
      const plays = el('div', 'plays');
      const synth = el('button', 'synth', '▶ synthé');
      synth.onclick = () => {
        unlock();
        sound.preview(s.key, 'synth');
      };
      plays.append(synth);
      s.files.forEach((file, i) => {
        const label = `${i + 1}. ${file.split('/').pop()}`;
        const b = el('button', 'file', `▶ ${label}`);
        b.title = file;
        b.onclick = () => {
          unlock();
          const state = sound.fileState(file);
          if (state === 'ok') sound.preview(s.key, file);
          else say(state === 'failed' ? `${file} : absent ou illisible` : `${file} : chargement…`);
        };
        fileButtons.push({ file, button: b, label });
        plays.append(b);
      });
      const box = el('input');
      box.type = 'checkbox';
      box.checked = marks.has(s.key);
      box.onchange = () => {
        if (box.checked) marks.add(s.key);
        else marks.delete(s.key);
        card.classList.toggle('marked', box.checked);
        saveMarks(marks);
        countMarks();
      };
      card.append(head, el('p', '', s.note || '—'), el('p', 'meta', `Source : ${s.source || (s.files.length ? 'à renseigner (champ source)' : 'synthé du jeu (audio.ts)')}`), meta, plays, el('label', 'mark', box, 'à remplacer'));
      page.append(card);
    }
  }
}

/** Liste « à remplacer » en JSON : dans le presse-papiers, sinon en fichier téléchargé. */
function exportMarks(marks: Set<string>, slots: AudioSlotInfo[], say: (text: string) => void): void {
  const rows = slots.filter((s) => marks.has(s.key)).map((s) => ({ key: s.key, category: s.category, note: s.note, files: s.files, source: s.source }));
  const json = JSON.stringify({ theme: themeId ?? 'base', date: new Date().toISOString().slice(0, 10), remplacer: rows }, null, 2);
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = 'sons-a-remplacer.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    say(`${rows.length} son(s) : fichier téléchargé`);
  };
  if (!navigator.clipboard?.writeText) return download();
  navigator.clipboard.writeText(json).then(() => say(`${rows.length} son(s) copiés dans le presse-papiers (JSON)`), download);
}
