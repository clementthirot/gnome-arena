// Point d'entrée navigateur.
//   ?seed=53            rejoue un combat précis
//   ?arc=arc1&ep=3      épisode 3 de l'arc (manche 3 de la journée 1) : seed, héros, talents et événements de l'arc,
//                       compteur de la série dans l'arène, carte de vote de la journée en fin
//   ?round=5&score=2-2  sans arc : manche et score de la série (lutins-vilains) pour essayer le compteur ; ?day=7 la journée
//   ?close=23:00        heure de clôture du vote affichée sur la carte
//   ?talents=carl:t_onde+t_colere   talents cachés à la main (essais ; s'ajoutent à ceux de l'arc)
//   ?record=1           enregistre la vidéo (1080 x 1920) et la télécharge à la fin de la boucle ; nom de fichier avec la
//                       journée et la manche (arc1-j03-m2-seed…)
//   ?up=carl:magic_sword+grenades,patate:laser_goggles   équipe des héros à la main (essais ; s'ajoute aux upgrades de l'arc)
//   ?render=1           rendu hors écran image par image (scripts/render.ts, npm run render) : horloge virtuelle, son
//                       calculé hors ligne ; la page attend les ordres du script (window.__render)
//   ?speed=2            accélère l'affichage (touches 1, 2, 3, 4, 8 en cours de combat)
//   (barre du bas)      tête de lecture, au toucher ou à la souris, cachée après 3 s : lecture/pause, vitesse ×1 à ×4, aller à un moment (flèches : ±5 s) ; ?scrub=0 la masque
//   ?mode=bench         mode accéléré sans rendu (Web Worker) : durée moyenne, victoires, retournements
//   ?mode=sound         page d'écoute : chaque son du manifeste audio (fichiers et synthé), note, source, liste « à remplacer »
//   ?intro=0            passe l'intro (scénette, révélation du vote)
//   ?intro=slow         intro au ralenti (×0,4) pour l'inspecter ; le combat repart à vitesse normale
//   ?draft=<json>       réglages d'arc en brouillon, pour un épisode pas encore figé (aperçu de la régie)
//   ?prev=gobbo:t_onde:2-3   talent débloqué la veille et score de la série perdue, à révéler en ouverture (essais)
//   ?finale=gifts       fin de combat forcée : blizzard, gifts (cadeaux explosifs), invasion (le public) ; sans paramètre, elles tournent d'une seed à l'autre
//   ?scene=piles        scénette d'ouverture (src/data/scenettes.json) ; dans un arc : réglages de l'épisode, sinon elle tourne
//   ?theme=noel         thème visuel (src/render/themes/noel.json) : mêmes règles, autres assets ; Noël par défaut, ?theme=base pour le thème de base
import '@fontsource/pixelify-sans/400.css';
import '@fontsource/pixelify-sans/700.css';
import Phaser from 'phaser';
import { startRecording } from './capture/recorder';
import { installRenderDriver } from './capture/renderDriver';
import { installVirtualTime } from './capture/virtualTime';
import { sound } from './render/audio';
import { loadGameData, type GameData } from './data';
import { dayOf, episodeSetup, heroTeam, isDecisive, killsBefore, normalizeUpgrades, parseArc, powerOfDay, previousVote, roundOf, ROUNDS_PER_DAY, scoreBefore, talentList, type PreviousVote, type Score } from './data/arc';
import { Battle } from './sim/battle';
import type { ArenaParams, VoteCandidate } from './render/scenes/ArenaScene';
import { ArenaScene, battleSetup } from './render/scenes/ArenaScene';
import { BootScene } from './render/scenes/BootScene';
import { ResultScene } from './render/scenes/ResultScene';
import { startBenchPage } from './tools/benchPage';
import { startSoundPage } from './tools/soundPage';
import { applyThemeLabels, theme, themeId } from './render/themes';
import { findArc } from './regie/store';
import { installCrispText } from './render/text';

const params = new URLSearchParams(location.search);
const rendering = params.get('render') === '1';
// Avant toute chose : en rendu hors écran, plus aucune horloge de la page ne suit la montre.
if (rendering) installVirtualTime();

async function main() {
  if (theme.name) document.title = theme.name;
  await document.fonts.load('22px "Pixelify Sans"');
  installCrispText(Phaser.GameObjects.Text);
  if (params.get('mode') === 'bench') {
    startBenchPage(document.getElementById('game')!, params);
    return;
  }
  if (params.get('mode') === 'sound') {
    startSoundPage(document.getElementById('game')!);
    return;
  }
  // Noms du thème (upgrades, unités, incidents) : du texte seulement, la simulation ne change pas.
  const data = applyThemeLabels(loadGameData());
  const arena = await arenaParams(data);
  if (rendering) {
    // Contexte hors ligne assez long pour toute manche ; la piste est coupée à la durée de la vidéo.
    sound.initOffline(Number(params.get('maxSeconds')) || 240);
    await sound.loading;
  } else if (arena.record) {
    // Le son ne démarre qu'après un geste : on attend un clic pour lancer l'enregistrement.
    await waitForClick('● ENREGISTRER L\'ÉPISODE');
    sound.init();
  } else {
    const unlock = () => sound.init();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }
  const { width, height } = data.battle.arena;
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: width * 4,
    height: height * 4,
    backgroundColor: '#0e0c14',
    pixelArt: true,
    // Le flux vidéo lit le canvas WebGL entre deux images : on garde son contenu pendant un enregistrement.
    render: { preserveDrawingBuffer: !!arena.record },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: [BootScene, ArenaScene, ResultScene],
  });
  warnIfEpisodeDiverged(arena);
  game.scene.start('boot', arena);
  // Exposé pour le débogage.
  (window as unknown as { game: Phaser.Game }).game = game;

  if (rendering) {
    installRenderDriver(game, arena);
    return;
  }

  if (!arena.record) {
    // Fin de boucle : dans la régie, elle décide (même seed ou seed au hasard) ; seule, l'arène rejoue la même seed.
    game.events.once('episode-looped', () => {
      if (window.parent !== window) window.parent.postMessage({ type: 'arena-bar', action: 'ended' }, '*');
      else {
        if (!params.has('seed')) params.set('seed', arena.seed);
        location.replace(`${location.pathname}?${params}`);
      }
    });
  }

  if (arena.record) {
    // L'enregistrement démarre avec la scène de combat (sa première image) : pas d'écran noir de chargement.
    game.events.once('arena-ready', () => {
      const r = arena.episode?.round;
      const name = [params.get('arc'), r && `j${String(r.day).padStart(2, '0')}-m${r.round}`, `seed${arena.seed}`].filter(Boolean).join('-');
      const badge = document.createElement('div');
      badge.style.cssText = 'position:fixed;top:8px;left:8px;color:#ff5050;font:12px "Pixelify Sans",monospace;z-index:10';
      document.body.append(badge);
      let recording: ReturnType<typeof startRecording>;
      try {
        recording = startRecording(game.canvas, name, sound.track);
      } catch (e) {
        badge.textContent = `✗ ${(e as Error).message}`;
        return;
      }
      badge.textContent = `● REC ${recording.mimeType.split(';')[0]}`;
      game.events.once('episode-finished', async () => {
        await recording.stop();
        badge.textContent = '✓ vidéo téléchargée';
      });
    });
  }
}

/** Gros bouton plein écran ; se résout au clic (déverrouille le son du navigateur). */
function waitForClick(label: string): Promise<void> {
  return new Promise((resolve) => {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.cssText =
      'position:fixed;inset:0;margin:auto;width:min(80vw,520px);height:120px;font:18px "Pixelify Sans",monospace;color:#fff;background:#d83b3b;border:6px solid #000;cursor:pointer;z-index:20';
    button.onclick = () => {
      button.remove();
      resolve();
    };
    document.body.append(button);
  });
}

async function arenaParams(data: GameData): Promise<ArenaParams> {
  const speed = Number(params.get('speed') ?? 1) || 1;
  const render = params.get('render') === '1';
  const record = params.get('record') === '1' || render;
  const arcId = params.get('arc');
  const manual = parseUpgrades(params.get('up'), data);
  const manualTalents = parseUpgrades(params.get('talents'), data);
  const prev = parsePreviousVote(params.get('prev'), data);
  // Réglages de lecture, avec ou sans arc (un enregistrement se joue toujours à vitesse 1, intro comprise).
  const playback = {
    speed: record ? 1 : speed,
    record,
    render,
    skipIntro: params.get('intro') === '0' && !record,
    introSlow: params.get('intro') === 'slow' && !record,
  };
  if (!arcId) {
    // Sans arc, un pack de thème joue avec son propre roster (?theme=noel : les héros de Noël).
    const heroes = theme.heroes?.map((id) => {
      const hero = data.heroes.find((h) => h.id === id);
      if (!hero) throw new Error(`thème ${themeId} : héros inconnu ${id}`);
      return hero;
    });
    const talents = prev ? mergeUpgrades(manualTalents, { [prev.recipient]: [prev.talent] }) : manualTalents;
    const r = Math.min(ROUNDS_PER_DAY, Math.max(1, Number(params.get('round')) || 1));
    const day = Number(params.get('day')) || 1;
    const score = parseScore(params.get('score')) ?? { gnomes: 0, goblins: 0 };
    const roster = heroes ?? data.heroes.filter((h) => h.active);
    return {
      data,
      heroes,
      seed: params.get('seed') ?? String(Math.floor(Math.random() * 100000)),
      ...playback,
      upgrades: manual,
      talents,
      biome: params.get('biome') ?? theme.biome,
      // Les fins tournent d'une seed à l'autre (blizzard, cadeaux, public) ; ?finale= en force une.
      finale: finaleParam(params),
      episode: {
        number: (day - 1) * ROUNDS_PER_DAY + r,
        previousVote: prev ?? null,
        power: prev ?? null,
        round: { day, round: r, score, decisive: r === ROUNDS_PER_DAY && score.gnomes === score.goblins },
        vote: { heroes: roster.map((h) => voteCandidate(data, h.id)), close: params.get('close') ?? undefined },
      },
      scenette: params.get('scene') ?? undefined,
    };
  }
  // Relais de la régie en développement ; en ligne, version modifiée sur cet appareil ou celle du dépôt.
  const raw = await findArc(arcId);
  if (!raw) throw new Error(`arc introuvable : ${arcId}`);
  let arc = parseArc(raw, data);
  // Un arc de pack s'ouvre dans son thème : on recharge la page avec ?theme=… s'il manque.
  if (arc.theme && arc.theme !== themeId && !params.has('theme')) {
    params.set('theme', arc.theme);
    location.replace(`${location.pathname}?${params}`);
    await new Promise(() => {});
  }
  const number = Number(params.get('ep') ?? arc.episodes.length + 1);
  const ep = arc.episodes.find((e) => e.number === number);
  // Aperçu de la régie : réglages pas encore enregistrés (seulement pour un épisode non figé).
  const draft = params.get('draft');
  if (draft && !ep) arc = parseArc({ ...arc, settings: JSON.parse(draft) }, data);
  const seed = params.get('seed') ?? ep?.seed ?? String(Math.floor(Math.random() * 100000));
  // Réglages de la régie (copie figée avec l'épisode, sinon réglages courants de l'arc), talents et malus du jour.
  const episode = episodeSetup(arc, number, seed, data);
  const score = parseScore(params.get('score')) ?? scoreBefore(arc, number);
  return {
    data: episode.data,
    seed,
    ...playback,
    heroes: episode.setup.heroes,
    biome: params.get('biome') ?? episode.setup.biome,
    finale: finaleParam(params),
    scenette: params.get('scene') ?? episode.settings.scenette,
    upgrades: manual ? mergeUpgrades(episode.setup.upgrades, manual) : episode.setup.upgrades,
    talents: manualTalents ? mergeUpgrades(episode.setup.talents, manualTalents) : episode.setup.talents,
    episode: {
      number,
      previousVote: prev ?? previousVote(arc, number, data),
      power: withVotes(prev ?? powerOfDay(arc, number, data), parseVotes(params.get('votes'), data)),
      gm: episode.gm,
      arcKills: Object.fromEntries(Object.entries(killsBefore(arc, number)).map(([id, k]) => [data.heroes.find((h) => h.id === id)?.name ?? id, k])),
      expected: ep && params.get('seed') === null && !manual && !manualTalents ? { winner: ep.winner, duration: ep.duration } : undefined,
      round: { day: dayOf(number), round: roundOf(number), score, decisive: isDecisive(number, score) },
      vote: { heroes: arc.heroes.map((id) => voteCandidate(data, id)), close: params.get('close') ?? arc.publishing.voteClose },
    },
  };
}

/** ?score=2-1 : manches gagnées par les lutins puis par les vilains. */
function parseScore(value: string | null): Score | undefined {
  if (!value) return undefined;
  const m = /^(\d)-(\d)$/.exec(value);
  if (!m) throw new Error(`?score= : attendu « lutins-vilains », par exemple 2-1 (reçu ${value})`);
  return { gnomes: Number(m[1]), goblins: Number(m[2]) };
}

/** Héros de la carte de vote, avec son portrait et son camp. */
function voteCandidate(data: GameData, id: string): VoteCandidate {
  const hero = data.heroes.find((h) => h.id === id);
  const team = heroTeam(data, id);
  if (!hero || !team) throw new Error(`héros inconnu sur la carte de vote : ${id}`);
  return { id, name: hero.name, portrait: `unit_${hero.visual}`, team };
}

/**
 * ?finale=blizzard|gifts|invasion force l'événement final ; sans paramètre (ou ?finale=hasard), la simulation
 * le choisit depuis la seed (ending.finalePick : à tour de rôle par défaut).
 */
function finaleParam(params: URLSearchParams, fallback?: 'blizzard'): 'blizzard' | 'gifts' | 'invasion' | undefined {
  const f = params.get('finale');
  if (f === 'blizzard' || f === 'gifts' || f === 'invasion') return f;
  return f === 'hasard' ? undefined : fallback;
}

/** Un épisode figé doit se rejouer à l'identique ; sinon, un JSON a changé depuis sa planification. */
function warnIfEpisodeDiverged(arena: ArenaParams): void {
  const expected = arena.episode?.expected;
  if (!expected) return;
  const result = new Battle(arena.data, battleSetup(arena)).runToEnd();
  if (result.winner === expected.winner && Math.abs(result.duration - expected.duration) < 0.2) return;
  const message = `⚠ L'épisode ne se rejoue plus comme prévu (${expected.winner} en ${expected.duration} s attendu, ${result.winner} en ${result.duration.toFixed(1)} s obtenu) : une donnée a changé depuis sa planification.`;
  console.warn(message);
  const badge = document.createElement('div');
  badge.textContent = message;
  badge.style.cssText = 'position:fixed;bottom:8px;left:8px;right:8px;color:#ffb347;font:11px/1.5 "Pixelify Sans",monospace;z-index:10';
  document.body.append(badge);
}

/** ?up= : héros ou upgrade inconnus refusés avec un message clair, doublons retirés. */
function parseUpgrades(value: string | null, data: GameData): Record<string, string[]> | undefined {
  if (!value) return undefined;
  const raw = Object.fromEntries(
    value.split(',').map((part) => {
      const [hero, items = ''] = part.split(':');
      // Dans une URL, « + » arrive décodé en espace : on accepte les deux.
      return [hero, items.split(/[+ ]/).filter(Boolean)];
    }),
  );
  try {
    return normalizeUpgrades(raw, data);
  } catch (e) {
    throw new Error(`?up= : ${(e as Error).message}`);
  }
}

/** Upgrades réunies sans doublon (celles de l'arc, puis celles ajoutées à la main). */
function mergeUpgrades(a: Record<string, string[]> | undefined, b: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = { ...a };
  for (const [hero, list] of Object.entries(b)) out[hero] = [...new Set([...(out[hero] ?? []), ...list])];
  return out;
}

/** ?prev=gobbo:t_onde:2-3 : talent débloqué la veille (sans talent : son premier) et score de la série perdue par son camp. */
function parsePreviousVote(value: string | null, data: GameData): PreviousVote | undefined {
  if (!value) return undefined;
  const [recipient = '', asked = '', score] = value.split(':');
  const team = heroTeam(data, recipient);
  if (!team) throw new Error(`?prev= : héros inconnu ${recipient} (connus : ${data.heroes.map((h) => h.id).join(', ')})`);
  const talent = asked || talentList(data, recipient)[0];
  if (!talent || !data.equipment.some((e) => e.id === talent && e.talent)) throw new Error(`?prev= : talent inconnu ${talent ?? ''} (src/data/talents.json)`);
  const s = parseScore(score?.replace(/[–—]/, '-') ?? null);
  const votes = parseVotes(params.get('votes'), data);
  return { recipient, team, talent, ...(s ? { score: s } : { score: team === 'gnomes' ? { gnomes: 2, goblins: 3 } : { gnomes: 3, goblins: 2 } }), ...(votes ? { votes } : {}) };
}

/** ?votes= remplace les voix enregistrées dans l'arc (vote validé sans compter les commentaires). */
function withVotes(power: PreviousVote | null, votes: Record<string, number> | undefined): PreviousVote | null {
  return power && votes ? { ...power, votes } : power;
}

/** ?votes=patate:2,glacon:1 : voix de la veille par héros (tableau des votes de l'écran concept, aperçu sans arc). */
function parseVotes(value: string | null, data: GameData): Record<string, number> | undefined {
  if (!value) return undefined;
  const out: Record<string, number> = {};
  for (const part of value.split(',')) {
    const [hero = '', n = ''] = part.split(':');
    if (!data.heroes.some((h) => h.id === hero)) throw new Error(`?votes= : héros inconnu ${hero}`);
    if (!/^\d+$/.test(n)) throw new Error(`?votes= : attendu héros:nombre (reçu ${part})`);
    out[hero] = Number(n);
  }
  return out;
}

main().catch((e) => {
  // Paramètre d'URL invalide, arc introuvable… : le message s'affiche au lieu d'un écran noir.
  console.error(e);
  const box = document.createElement('div');
  box.textContent = `✗ ${(e as Error).message}`;
  box.style.cssText = 'position:fixed;inset:16px;color:#ff6b6b;font:12px/1.6 "Pixelify Sans",monospace;white-space:pre-wrap;z-index:30';
  document.body.append(box);
});
