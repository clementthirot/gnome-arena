// Scène de combat : fait avancer le moteur à pas fixe et dessine son état.
// Elle ne modifie jamais les règles : elle lit Battle et réagit à ses événements.
// Chef d'orchestre : boucle, tête de lecture, création des unités, fin du combat. Le reste est dans src/render/arena/
// (événements → effets et sons, public, HUD, héros, événement final, caméra cinéma, intro, animation des unités).
// Les membres sans `private` sont lus par ces modules. Mode d'emploi : docs/rendu.md.
import Phaser from 'phaser';
import type { PreviousVote } from '../../data/arc';
import type { FinaleId, GameData, HeroDef, TeamId } from '../../data/schema';
import { Battle, opposingTeam, TEAMS } from '../../sim/battle';
import { hashSeed } from '../../sim/rng';
import type { BattleEvent, FieldRect, Unit } from '../../sim/types';
import { animKey, directionOf, type Particle, type UnitView } from '../animations';
import { drawArenaBackground } from '../arenaArt';
import { drawPitchLines, TrampleMap } from '../trample';
import { Director } from '../director';
import { FxLayer } from '../fx';
import { GasLayer } from '../gas';
import { BlizzardLayer } from '../storm';
import { Juice } from '../juice';
import { sound } from '../audio';
import { Show } from '../show';
import { closeCurtain } from '../curtain';
import type { ConceptStar } from '../reveal';
import { HypnosisFx } from '../hypnosis';
import { TalentFx } from '../talents';
import { talentList } from '../../data/arc';
import { asPlaceholder, bricksFor, manifest, resolveAsset } from '../manifest';
import { drawPlaceholder } from '../placeholders';
import { ConfettiRain } from '../confetti';
import { fill } from '../reveal';
import { Obstacles } from '../arena/obstacles';
import { Rollers } from '../arena/rollers';
import { rand, seedNoise, seedRender, seedTick } from '../random';
import { overlayRects, platformRects, PLATFORMS, SAFE, type PlatformId } from '../safeZone';
import { comicWord } from '../comic';
import { type Announcer, PRIORITY } from '../announcer';
import { CHARTE } from '../charte';
import { bossScale, Eggs } from '../eggs';
import { TEAM_COLORS, TEXT, textStyle } from '../text';
import { upgradeFx } from '../upgradeFx';
import { SignatureFx } from '../signatures';
import { attachScrubber } from '../scrubber';
import { Cinema } from '../arena/cinema';
import { hex, SCALE, UI_DEPTH } from '../arena/constants';
import { Crowd } from '../arena/crowd';
import { arenaEventFx } from '../arena/eventFx';
import { dispatch, playEventSound, type EventHandlers } from '../arena/events';
import { FinaleFx } from '../arena/finale';
import { HeroOverlays } from '../arena/heroOverlays';
import { ArenaIntro } from '../arena/intro';
import { TopHud } from '../arena/topHud';
import { UnitAnimator } from '../arena/units';
import { RoundBoard, roundLabel, type RoundInfo } from '../arena/roundBoard';
import type { ResultData } from './ResultScene';

export { SCALE };
const MAX_STEPS_PER_FRAME = 12;
/** Tête de lecture : temps de calcul accordé au rattrapage à chaque image (ms). */
const SEEK_BUDGET_MS = 40;
/** Durée de chaque combat déjà calculée (seed + réglages), pour ne pas la recalculer à chaque saut. */
const durations = new Map<string, number>();

/** Rideau fermé sur « VOTE EN COMMENTAIRE » : temps de lecture avant la carte de vote (ms). */
const CURTAIN_READ_MS = 800;

/** Héros de la carte de vote de la journée (« Quel héros mérite son talent caché ? Écris son nom ! »). */
export interface VoteCandidate {
  id: string;
  name: string;
  /** Texture de sa planche (image 0 = vue de face). */
  portrait: string;
  team: TeamId;
}

export interface ArenaParams {
  data: GameData;
  seed: string;
  speed: number;
  /** Upgrades et malus (événements maître du jeu) de l'arc en cours, par héros. */
  upgrades?: Record<string, string[]>;
  /** Talents cachés débloqués, par héros (ids d'équipements marqués talent). */
  talents?: Record<string, string[]>;
  /** Héros engagés (ceux de l'arc) ; par défaut tous les héros actifs. */
  heroes?: HeroDef[];
  /** Épisode en cours de tournage : numéro et vote à annoncer en fin de vidéo. */
  episode?: {
    number: number;
    /** Résultat figé à la planification, pour détecter un épisode qui ne se rejoue plus pareil. */
    expected?: { winner: TeamId | 'draw'; duration: number };
    /** Manche de la journée : compteur de la série dans l'arène dès la première image. */
    round?: RoundInfo;
    /** Carte de vote de la journée : les héros de l'arc, par nom, et l'heure de clôture. */
    vote?: { heroes: VoteCandidate[]; close?: string };
    /** Annonces des événements maître du jeu de cet épisode (bandeau, au début du combat). */
    gm?: string[];
    /** K.O. cumulés de chaque héros (par nom) avant cet épisode. */
    arcKills?: Record<string, number>;
    /** Vote de la veille (identifiants), révélé dans la première manche de la journée ; null sinon. */
    previousVote?: PreviousVote | null;
    /** Pouvoir donné la veille par le public, dans les cinq manches de la journée (écran concept) ; null sinon. */
    power?: PreviousVote | null;
  };
  /** Passe l'intro (?intro=0). */
  skipIntro?: boolean;
  /** Intro au ralenti pour l'inspecter (?intro=slow) : horloge et tweens de la scène à ×0,4 jusqu'au coup d'envoi. */
  introSlow?: boolean;
  /** Biome de l'arène (sinon celui de battle.json). */
  biome?: string;
  /** Événement final forcé (?finale=blizzard|gifts|invasion) ; sinon tiré au sort depuis la seed. */
  finale?: FinaleId;
  /** Enregistrement : pas d'interaction, la fin de l'écran de vote clôt la vidéo. */
  record?: boolean;
  /** Rendu hors écran image par image (scripts/render.ts) : comme record, sans la marge de l'enregistreur. */
  render?: boolean;
  /** Tête de lecture : démarre le combat directement à ce moment (s), rattrapé en accéléré et sans son. */
  seek?: number;
  /** Scénette d'ouverture choisie (id dans src/data/scenettes.json) ; sinon elle tourne avec l'épisode. */
  scenette?: string;
  /**
   * Hook d'extrait déjà joué (staging.concept.teaser) : la scène est repartie du début du combat, elle s'ouvre sur la
   * fin de l'écran concept (étoile du pouvoir à reprendre).
   */
  teaserDone?: { star?: ConceptStar };
}

/** Mise en place du combat à partir des paramètres de l'arène (même appel pour le rendu et les rejeux sans rendu). */
export function battleSetup(p: ArenaParams) {
  const pw = p.episode?.power;
  const power = pw && p.talents?.[pw.recipient]?.includes(pw.talent) ? { hero: pw.recipient, talent: pw.talent } : undefined;
  return { seed: p.seed, upgrades: p.upgrades, talents: p.talents, heroes: p.heroes, biome: p.biome, finale: p.finale, ...(power ? { power } : {}) };
}

export class ArenaScene extends Phaser.Scene {
  params!: ArenaParams;
  battle!: Battle;
  views: UnitView[] = [];
  /** Position de chaque unité au tick précédent (interpolation de l'affichage). */
  prev: { x: number; y: number; z: number }[] = [];
  particles: Particle[] = [];
  fxLayer!: FxLayer;
  gas!: GasLayer | BlizzardLayer;
  juice!: Juice;
  show!: Show;
  sigFx!: SignatureFx;
  talentFx!: TalentFx;
  hypnoFx!: HypnosisFx;
  /** Compteur de la série (absent hors journée). */
  board?: RoundBoard;
  director!: Director;
  eggs!: Eggs;
  // Modules de l'arène (src/render/arena/), recréés à chaque combat.
  cinema!: Cinema;
  crowd!: Crowd;
  overlays!: HeroOverlays;
  topHud!: TopHud;
  finale!: FinaleFx;
  intro!: ArenaIntro;
  unitAnim!: UnitAnimator;
  /** Réactions visuelles par type d'événement (arena/eventFx.ts). */
  private eventFx!: EventHandlers;
  announcer!: Announcer;
  /** Neige piétinée (art.trample), absente sinon. */
  private trample?: { map: TrampleMap; texture: Phaser.Textures.CanvasTexture };
  /** Dernière unité tombée : la caméra la suit au ralenti à la fin. */
  private lastVictim = -1;
  /** Tirs alliés des héros : le « meilleur raté » de l'épisode. */
  private friendlyHits = new Map<number, number>();
  /** Armes tombées au sol, en attendant que leur propriétaire les ramasse. */
  lostWeapons = new Map<number, Phaser.GameObjects.Image>();
  private fx!: Phaser.GameObjects.Graphics;
  private accumulator = 0;
  running = false;
  paused = false;
  timeScale = 1;
  ending = false;
  /** Dernière annonce de chaque sort de mini-boss (héros:capacité → s de combat). */
  spellSaidAt = new Map<string, number>();
  private uiCam!: Phaser.Cameras.Scene2D.Camera;
  private routed = new WeakSet<Phaser.GameObjects.GameObject>();
  private lastStandCheck = 0;
  /** Prochaine onomatopée de coup ou de chute permise (s de combat). */
  nextSplashAt = 0;
  /** Un héros est déjà tombé dans ce combat (le ralenti de chute est réservé au premier). */
  private heroFallen = false;
  /** Rappels planifiés en temps de simulation (exécutés dans le tick : déterministes). */
  private simTimers: { at: number; fn: () => void }[] = [];
  private lastStandSeen = new Set<number>();
  /** Confettis de la victoire : émis à chaque tick jusqu'à cette date (s de combat). */
  /** Pluie de confettis et de rubans de la victoire. */
  private confetti!: ConfettiRain;
  /** Sapins qui sortent de terre (obstacles de la simulation). */
  obstacles!: Obstacles;
  /** Bûches qui dévalent (rouleaux de la simulation). */
  private rollers!: Rollers;
  /** Tête de lecture : moment visé (s de combat) pendant le rattrapage, vitesse et son à rendre ensuite. */
  private seekTo?: number;
  private seekRestore = { speed: 1, muted: false };
  /** Projectiles tombés du ciel déjà entendus (météore, cadeaux de la pluie finale). */
  private fallHeard = new Set<number>();

  constructor() {
    super('arena');
  }

  init(params: ArenaParams): void {
    this.params = params;
    this.lostWeapons = new Map();
    this.fallHeard = new Set();
    this.lastVictim = -1;
    this.friendlyHits = new Map();
    this.views = [];
    this.particles = [];
    this.accumulator = 0;
    this.running = false;
    this.paused = false;
    this.ending = false;
    this.timeScale = params.speed;
    this.routed = new WeakSet();
    this.lastStandCheck = 0;
    this.nextSplashAt = 0;
    this.heroFallen = false;
    this.simTimers = [];
    this.spellSaidAt = new Map();
    this.lastStandSeen = new Set();
    this.seekTo = undefined;
    this.seekRestore = { speed: params.speed, muted: sound.muted };
    this.board = undefined;
  }

  /** Exécute fn après `delay` secondes de combat, dans un tick (le hasard du rendu y est déterministe). */
  atSim(delay: number, fn: () => void): void {
    this.simTimers.push({ at: this.battle.time + delay, fn });
  }

  private runSimTimers(): void {
    if (!this.simTimers.length) return;
    const now = this.battle.time + 1e-9;
    const due = this.simTimers.filter((t) => t.at <= now);
    if (!due.length) return;
    this.simTimers = this.simTimers.filter((t) => t.at > now);
    for (const t of due) t.fn();
  }

  create(): void {
    const { data, seed } = this.params;
    this.battle = new Battle(data, battleSetup(this.params));
    seedRender(hashSeed(`${seed}:rendu`));
    seedTick(0);
    // Hasard du son (variantes, hauteur) : à part de celui des images, tiré lui aussi de la seed.
    sound.reseed(hashSeed(`${seed}:son`));
    sound.stopVictory();
    const { width, height } = data.battle.arena;
    const field = this.battle.field;
    const query = typeof location !== 'undefined' ? new URLSearchParams(location.search) : undefined;
    this.eggs = new Eggs(seed, query?.get('eggs') === '1');
    this.cinema = new Cinema(this);
    this.overlays = new HeroOverlays(this);
    this.intro = new ArenaIntro(this);
    this.crowd = new Crowd(this, { x: width - 7, y: field.y + 38 });
    if (this.eggs.force) {
      // Mode vérification (?eggs=1) : chaque gag se produit au moins une fois, à heure fixe.
      const burst = { x: this.crowd.gagSpot.x, y: this.crowd.gagSpot.y + 26 };
      this.atSim(4, () => {
        if (this.crowd.burst(burst.x, burst.y, 14, true)) this.director.cutaway(() => ({ x: (burst.x - 30) * SCALE, y: burst.y * SCALE }), this.battle.time, 1.4, 1.4);
      });
      this.atSim(8, () => this.crowd.wave());
      this.atSim(12, () => this.emperorFall());
    }

    const bgKey = `arena_bg_${this.battle.biome.id}`;
    const groundKey = `art_ground_${this.battle.biome.id}`;
    const groundTile = this.textures.exists(groundKey) ? (this.textures.get(groundKey).getSourceImage() as HTMLImageElement) : undefined;
    const standsTile = this.textures.exists('art_stands') ? (this.textures.get('art_stands').getSourceImage() as HTMLImageElement) : undefined;
    if (!this.textures.exists(bgKey)) this.textures.addCanvas(bgKey, drawArenaBackground(width, height, field, this.battle.biome, groundTile, standsTile, {
          steps: manifest.art.steps,
          wallStripes: manifest.art.wallStripes,
        }));
    this.add.image(0, 0, bgKey).setOrigin(0).setScale(SCALE).setDepth(-1000);
    // Marge de tremblement : une copie du décor un peu plus grande, derrière, comble les bords que la secousse de la
    // caméra découvre (plus de liseré blanc), sans changer le cadrage de l'arène.
    this.add.image(this.scale.width / 2, this.scale.height / 2, bgKey).setScale(SCALE * 1.08).setDepth(-1001);
    this.createTrample(field, groundTile);
    this.crowd.create();

    // Limite de la zone : au-dessus du ciel bouché du blizzard (-405), sous les corps (-400) et les unités.
    this.finale = new FinaleFx(this, this.add.graphics().setDepth(-404));
    const groundFx = this.add.graphics().setDepth(-450);
    this.unitAnim = new UnitAnimator(this, this.add.graphics().setDepth(-440));
    this.juice = new Juice(this, this.particles, SCALE, manifest.staging.juice, manifest.staging.gore);
    this.show = new Show(this, this.battle, SCALE, manifest.staging.show, this.params.heroes ?? data.heroes, {
      banner: (text, color, hold) => this.banner(text, color, hold),
      toast: (text, priority) => this.toast(text, priority),
      focus: (target) => this.director.request('heroDuel', target, this.battle.time),
      spriteOf: (unit) => this.views[unit]?.sprite,
      later: (delay, fn) => this.atSim(delay, fn),
      comeback: () => this.crowd.wave(),
    });
    this.sigFx = new SignatureFx({
      scene: this,
      particles: this.particles,
      scale: SCALE,
      units: () => this.battle.units,
      views: () => this.views,
      battleTime: () => this.battle.time,
      announce: (text, team) => this.banner(text, TEAM_COLORS[team].main, 2000, PRIORITY.incident),
      strike: (view) => this.unitAnim.playStrike(view, 'attack', 0),
      shake: (ms, k) => this.cameras.main.shake(ms, k),
      teamColor: (team) => hex(TEAM_COLORS[team].main),
    });
    this.talentFx = new TalentFx({
      scene: this,
      units: () => this.battle.units,
      sprite: (i) => this.views[i]?.sprite,
      battleTime: () => this.battle.time,
      rank: (u, id) => (u.hero ? talentList(data, u.hero.id).indexOf(id) : 0),
      zoom: (target, hold, zoom) => this.director.talent(target, this.battle.time, hold, zoom),
      energy: (i, frac) => (frac === undefined ? this.overlays.energy.delete(i) : this.overlays.energy.set(i, frac)),
    });
    if (manifest.staging.show.runningGag) this.crowd.createRunningGag();
    this.gas =
      manifest.staging.gas.style === 'blizzard'
        ? // Ciel bouché sur le sol, le public, les flaques et les débris (-405), sous les corps et les unités
          // (estompés à part, voir FinaleFx.dimStorm) ; neige et grêle par-dessus (8500).
          new BlizzardLayer(this.add.graphics().setDepth(8500), this.add.graphics().setDepth(-405), field, { x: 0, y: 0, width, height }, manifest.staging.gas, SCALE)
        : new GasLayer(this.add.graphics().setDepth(8500), this.add.graphics().setDepth(-430), field, manifest.staging.gas, SCALE);
    for (const u of this.battle.units) this.createUnitView(u);
    this.prev = this.battle.units.map((u) => ({ x: u.x, y: u.y, z: u.z }));
    this.fx = this.add.graphics().setDepth(9000);
    this.fxLayer = new FxLayer(this.fx, groundFx, this.particles, SCALE, field.y);
    this.fxLayer.leadFor = (owner) => this.unitAnim.throwLead(owner);
    this.eventFx = arenaEventFx(this);
    this.topHud = new TopHud(this);
    // Au-dessus de tout, rideau (9990) compris : la pluie continue pendant qu'il se ferme.
    this.confetti = new ConfettiRain(this, 9995);
    this.obstacles = new Obstacles(this);
    this.rollers = new Rollers(this, this.particles);
    this.announcer = this.topHud.announcer;
    // Deux caméras : le jeu (qui peut zoomer sur un héros) et l'interface (fixe).
    const w = width * SCALE;
    const h = height * SCALE;
    this.uiCam = this.cameras.add(0, 0, w, h);
    this.director = new Director(this.cameras.main, manifest.staging.camera, w, h, manifest.staging.cinema.maxShot);
    this.director.drift = () => this.calmFocus();
    this.hypnoFx = new HypnosisFx({
      scene: this,
      camera: this.cameras.main,
      battleTime: () => this.battle.time,
      flash: () => this.cameras.main.flash(160, 190, 120, 255),
    });
    this.cinema.createLetterbox();
    if (query?.get('safe')) this.drawSafeOverlay(query.get('safe')!);
    this.bindInput();
    this.attachScrubber();
    this.publishing();
    if (this.params.seek !== undefined) this.startSeek(this.params.seek);
    if (this.params.skipIntro || this.params.seek !== undefined) {
      this.running = true;
      this.show.start();
      sound.startMusic(manifest.staging.combatMusic);
      if (this.params.seek === undefined) this.kickoff();
      // Saut dans le combat (tête de lecture) : le panneau de score reste caché, comme après le coup d'envoi.
      else this.board?.setShown(false, 0);
    } else this.intro.play();
    this.routeCameras();
    // Première image de la vidéo : l'enregistrement peut commencer (main.ts).
    this.game.events.emit('arena-ready');
  }

  /** Coup d'envoi : « Qui va gagner ? Commente ! » dans le bandeau, et le carton du match décisif. */
  kickoff(): void {
    const round = this.params.episode?.round;
    const cfg = manifest.staging.series;
    // Le panneau de score de la série quitte l'écran pendant le combat ; il revient à la fin pour le point.
    this.board?.setShown(false, 400);
    if (round?.decisive) this.intro.decisiveCard(cfg.decisiveCard);
    // « MANCHE 3 » dans le bandeau au coup d'envoi (le panneau de score ne montre que les chiffres).
    else if (round) this.banner(roundLabel(round), CHARTE.palette.accent, 1300, PRIORITY.incident + 1);
    // Plus d'appel au pronostic : pendant le combat, le bandeau ne garde que les incidents et les K.O. (Clément, 01/12/2026).
  }

  /**
   * Journée en 5 manches : le compteur de la série est en place dès la première image (avant la scénette), les
   * annonces des événements maître du jeu passent au début du combat.
   */
  private publishing(): void {
    const round = this.params.episode?.round;
    if (round) this.board = new RoundBoard(this, round, 9985);
    (this.params.episode?.gm ?? []).forEach((text, i) => this.atSim(3.2 + i * 3, () => this.banner(text, '#ff8080', 2800, PRIORITY.heroDown)));
  }

  /** Ce que l'écran de fin a besoin de savoir du combat (vainqueur provisoire si le combat n'est pas fini). */
  private resultData(): ResultData {
    const r = this.battle.result;
    return {
      params: this.params,
      winner: r?.winner ?? 'draw',
      reason: r?.reason ?? 'timeout',
      duration: r?.duration ?? this.battle.time,
      survivors: r?.survivors ?? { gnomes: this.battle.aliveCount('gnomes'), goblins: this.battle.aliveCount('goblins') },
      // Score de la série une fois le point de cette manche compté (carte de vote).
      series: (() => {
        const round = this.params.episode?.round;
        if (!round) return undefined;
        const score = { ...round.score };
        if (r && r.winner !== 'draw') score[r.winner]++;
        return score;
      })(),
      heroes: this.battle.units
        .filter((u) => u.hero)
        .map((u) => ({ name: u.hero!.name, label: u.hero!.label, team: u.team, kills: u.kills, alive: u.state !== 'dead', hp: u.hp / u.maxHp })),
    };
  }

  /** Confie chaque nouvel objet à une seule caméra, selon sa profondeur. */
  routeCameras(): void {
    for (const obj of this.children.list) {
      if (this.routed.has(obj)) continue;
      this.routed.add(obj);
      const ui = ((obj as unknown as { depth?: number }).depth ?? 0) >= UI_DEPTH;
      obj.cameraFilter = ui ? this.cameras.main.id : this.uiCam.id;
    }
  }

  // ---------------------------------------------------------------- création

  private createUnitView(u: Unit): void {
    // Variante de troupe (manifeste troopLooks) : même unité pour la simulation, autre apparence.
    const look = u.hero ? undefined : manifest.troopLooks[u.visual];
    const visual = look && u.index % look.every === 0 ? look.visual : u.visual;
    let entry = resolveAsset(visual, u.team);
    if (look && visual !== u.visual && entry.type === 'spritesheet') entry = { ...entry, size: look.size };
    const failed = this.registry.get('fallbackVisuals') as Set<string> | undefined;
    if (entry.type === 'spritesheet' && failed?.has(visual)) entry = asPlaceholder(entry) ?? entry;
    const key = `unit_${visual}`;
    // Clé absente du manifeste : on génère le placeholder de secours à la volée.
    if (!this.textures.exists(key) && entry.type === 'placeholder') this.textures.addCanvas(key, drawPlaceholder(entry));
    const sprite = this.add.sprite(u.x * SCALE, u.y * SCALE, this.textures.exists(key) ? key : '__MISSING');
    // Mini-boss à l'image : un héros grossit avec ses upgrades (la simulation, elle, ne change pas).
    // Les capacités propres d'un héros (innate) ne sont pas des upgrades : ni accessoire, ni taille de mini-boss.
    const gearList = u.equipment.filter((e) => !e.innate && !e.talent);
    // Upgrade de taille (Bonnet XXL) : le sprite grandit comme le rayon de collision.
    const grow = u.equipment.reduce((m, e) => m * e.stats.size, 1);
    const boss = (u.hero ? bossScale(gearList.length) : 1) * grow;
    const baseScale = (entry.type === 'placeholder' ? SCALE : (entry.size * SCALE) / entry.frameHeight) * boss;
    sprite.setScale(baseScale).setOrigin(0.5, 0.75);
    const directional = entry.type === 'spritesheet' && !!entry.directions && this.anims.exists(`${key}_idle_0`);
    if (!directional) sprite.setFlipX(u.facing < 0);
    const view: UnitView = { sprite, bricks: bricksFor(entry), baseScale, offX: 0, offY: 0, squash: 1, facing: u.facing, spin: 0, airDeath: false, whirlUntil: 0, dir: directional ? directionOf(u.facing, 0) : undefined };
    if (entry.type === 'spritesheet') {
      view.shrinkMin = entry.shrinkWithHp;
      view.rollOnCharge = entry.rollOnCharge;
    }
    if (this.anims.exists(animKey(view, 'idle'))) sprite.play(animKey(view, 'idle'));
    this.views.push(view);
    this.overlays.dress(u, sprite, gearList, boss);
  }

  /** Calque de debug des overlays : `1` = zone sûre retenue (SAFE), `tiktok` / `reels` / `shorts` / `all` = masques par plateforme. */
  private drawSafeOverlay(which: string): void {
    const g = this.add.graphics().setDepth(99990);
    const ids = (which === 'all' ? Object.keys(PLATFORMS) : which.split(',')).filter((id): id is PlatformId => id in PLATFORMS);
    ids.forEach((id, k) => {
      const color = PLATFORMS[id].color;
      for (const r of platformRects(id, this.scale.width, this.scale.height)) {
        g.fillStyle(color, 0.22).fillRect(r.x, r.y, r.w, r.h);
        g.lineStyle(3, color, 0.9).strokeRect(r.x + 2 + k * 4, r.y + 2 + k * 4, r.w - 4 - k * 8, r.h - 4 - k * 8);
      }
      this.add.text(60, SAFE.top + 200 + k * 46, PLATFORMS[id].label, textStyle(TEXT.XS, '#' + color.toString(16).padStart(6, '0'))).setDepth(99991);
    });
    if (ids.length) return;
    for (const r of overlayRects(this.scale.width, this.scale.height)) {
      g.fillStyle(0xff0040, 0.28).fillRect(r.x, r.y, r.w, r.h);
      g.lineStyle(4, 0xff0040, 0.9).strokeRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4);
      this.add.text(r.x + 12, r.y + 10, r.name.toUpperCase(), textStyle(TEXT.XS, '#ff8099')).setDepth(99991);
    }
    // Centre visuel de la zone utile.
    g.lineStyle(2, 0x00ffcc, 0.7).lineBetween(0, SAFE.centerY, this.scale.width, SAFE.centerY);
  }

  private bindInput(): void {
    const kb = this.input.keyboard;
    // Pendant un enregistrement, aucune touche ne doit dérégler la vidéo.
    if (this.params.record) return;
    kb?.on('keydown-M', () => sound.toggleMute());
    kb?.on('keydown-SPACE', () => (this.paused = !this.paused));
    kb?.on('keydown-ONE', () => (this.timeScale = 1));
    kb?.on('keydown-TWO', () => (this.timeScale = 2));
    kb?.on('keydown-THREE', () => (this.timeScale = 3));
    kb?.on('keydown-LEFT', () => this.seek(this.battle.time - 5));
    kb?.on('keydown-RIGHT', () => this.seek(this.battle.time + 5));
    kb?.on('keydown-FOUR', () => (this.timeScale = 4));
    kb?.on('keydown-EIGHT', () => (this.timeScale = 8));
  }

  // ---------------------------------------------------------------- textes

  /** Annonce dans le bandeau unique (src/render/announcer.ts), par priorité. */
  banner(text: string, color = '#ffffff', hold = 1600, priority: number = PRIORITY.incident): void {
    this.announcer.say(text, color, priority, hold);
  }

  /** Annonce secondaire (incidents, commentaires du DJ) : même bandeau, priorité donnée. */
  toast(text: string, priority: number = PRIORITY.incident): void {
    this.announcer.say(text, CHARTE.palette.warn, priority);
  }

  /** Interjection au-dessus d'une unité (attaque spéciale, raté), à la petite taille des onomatopées (staging.comic). */
  popup(u: Unit, text: string, color: string): void {
    const v = this.views[u.index];
    comicWord(this, v.sprite.x, v.sprite.y - v.sprite.displayHeight - 30, text, color, rand, 0);
  }

  /** Onomatopée de bande dessinée, posée dans l'arène (coordonnées monde ; petite : staging.comic). */
  comic(x: number, y: number, text: string, color = '#ffe14a', rnd: () => number = rand): void {
    comicWord(this, x * SCALE, y * SCALE - 20, text, color, rnd);
  }

  /** Mot d'un effet (« POUF ! » du nuage) : plus gros qu'une onomatopée, hors plafond, bref. */
  effectWord(x: number, y: number, word: { text: string; color: string }): void {
    const t = this.add
      .text(Math.min(Math.max(x * SCALE + (x * SCALE < 540 ? 70 : -70), 140), 940), y * SCALE - 30, word.text, textStyle(manifest.staging.comic.size * 1.6, word.color))
      .setOrigin(0.5)
      // Sous le nom et la barre des héros (9800), à côté du nuage plutôt que dessus.
      .setDepth(9790)
      .setScale(0.3);
    this.tweens.add({ targets: t, scale: 1, duration: 120, ease: 'Back.easeOut' });
    this.tweens.add({ targets: t, alpha: 0, y: t.y - 16, delay: 650, duration: 250, onComplete: () => t.destroy() });
  }

  // ---------------------------------------------------------------- boucle

  update(_time: number, delta: number): void {
    this.announcer?.update();
    const dtMs = this.battle.dt * 1000;
    const live = this.running && !this.paused;
    if (this.seekTo !== undefined && this.running) this.advanceSeek(delta);
    else if (live) {
      if (this.time.now >= this.cinema.hitStopUntil) this.accumulator += Math.min(delta, 100) * this.timeScale * this.cinema.slowmo;
      let steps = 0;
      while (this.accumulator >= dtMs && steps < MAX_STEPS_PER_FRAME) {
        this.tick();
        this.accumulator -= dtMs;
        steps++;
      }
      if (steps === MAX_STEPS_PER_FRAME) this.accumulator = 0;
    }
    const alpha = Math.min(1, this.accumulator / dtMs);
    if (this.trample?.map.compose()) this.trample.texture.refresh();
    this.unitAnim.draw(alpha, this.running && !this.paused ? (Math.min(delta, 100) / 1000) * this.timeScale : 0);
    this.finale.drawZone();
    if (!this.intro.hookHidden) this.finale.dimStorm();
    this.finale.placeIce();
    const frameDt = this.running && !this.paused ? (Math.min(delta, 100) / 1000) * this.timeScale * this.cinema.slowmo : 0;
    this.gas.update(frameDt, this.finale.stormy ? this.battle.zone : this.battle.field);
    this.drawEffects(delta / 1000);
    this.crowd.animate(this.time.now / 1000);
    this.topHud.update();
    this.watchLastStand();
    this.juice.drawStatus(this.battle.units, this.views, this.time.now);
    const twistCfg = manifest.staging.twists;
    const rage = this.battle.rage && this.battle.time < this.battle.rage.until && !this.battle.result ? this.battle.rage.team : null;
    this.juice.drawRage(this.battle.units, this.views, this.time.now, this.battle.result ? { gnomes: 0, goblins: 0 } : this.battle.fury, twistCfg.haloAt, Number.parseInt(twistCfg.haloColor.slice(1), 16), rage);
    this.show.update();
    this.topHud.draw();
    this.confetti.draw();
    this.overlays.drawExtras();
    this.talentFx.draw();
    this.crowd.drawGagHat();
    this.director.update(this.battle.time);
    this.routeCameras();
  }

  /** Centre des unités debout pendant une phase calme du combat (recadrage léger du réalisateur), null sinon. */
  private calmFocus(): { x: number; y: number } | null {
    const b = this.battle;
    if (!this.running || this.paused || b.result || this.intro.faceoffOn) return null;
    if (b.time - b.lastHighlightAt < manifest.staging.camera.drift.calm) return null;
    let x = 0;
    let y = 0;
    let n = 0;
    for (const u of b.units) {
      if (u.state === 'dead') continue;
      x += u.x;
      y += u.y;
      n++;
    }
    return n ? { x: (x / n) * SCALE, y: (y / n) * SCALE } : null;
  }

  /**
   * Neige piétinée (manifeste art.trample) : propre au départ, tassée par toutes les unités qui passent, posée sur le
   * décor. Purement visuel : la carte suit les pas des unités (voir trample.ts), la simulation l'ignore.
   */
  private createTrample(field: FieldRect, groundTile?: HTMLImageElement): void {
    this.trample = undefined;
    const cfg = manifest.art.trample;
    if (!cfg) return;
    // Neige propre de départ : art.trample.base, sinon le sol du thème (art.grounds.noel), jamais celui d'un autre biome.
    const baseKey = this.textures.exists('art_trample_base') ? 'art_trample_base' : 'art_ground_noel';
    const baseTile = this.textures.exists(baseKey) ? (this.textures.get(baseKey).getSourceImage() as HTMLImageElement) : groundTile;
    if (!baseTile) return;
    const map = new TrampleMap(field, baseTile, cfg);
    if (this.textures.exists('arena_trample')) this.textures.remove('arena_trample');
    const texture = this.textures.addCanvas('arena_trample', map.canvas)!;
    this.add.image(field.x * SCALE, field.y * SCALE, 'arena_trample').setOrigin(0).setScale(SCALE).setDepth(-999);
    const g = this.add.graphics().setDepth(-998);
    drawPitchLines(g, field, SCALE, cfg.circle);
    this.trample = { map, texture };
  }

  /**
   * Avance le combat jusqu'à `t` (s) d'un coup, sans son ni bandeau, avant la première image (hook d'extrait) :
   * mêmes pas qu'en lecture normale, donc la suite est identique.
   */
  fastForward(t: number): void {
    const muted = sound.muted;
    sound.muted = true;
    while (!this.battle.result && this.battle.time + 1e-9 < t) this.tick();
    sound.muted = muted;
  }

  /** Un pas de simulation et tout ce qui en découle (événements, effets tirés au tick, rappels). */
  private tick(): void {
    for (let i = 0; i < this.battle.units.length; i++) {
      this.prev[i].x = this.battle.units[i].x;
      this.prev[i].y = this.battle.units[i].y;
      this.prev[i].z = this.battle.units[i].z;
    }
    // Après la fin, l'arène continue de vivre (épilogue) pendant l'annonce.
    if (this.battle.result) this.epilogue();
    else this.battle.step();
    seedTick(this.battle.tick);
    seedNoise(this.battle.tick);
    this.trample?.map.step(this.battle.units, this.prev);
    this.handleEvents(this.battle.events);
    this.hearFalls();
    this.tickVisuals(this.battle.dt);
    this.runSimTimers();
  }

  // ---------------------------------------------------------------- tête de lecture

  /** Durée du combat (s), épilogue compris : rejoué une fois sans rendu (la simulation est déterministe). */
  private replayDuration(): number {
    const p = this.params;
    const key = JSON.stringify([p.seed, p.upgrades, p.talents, p.heroes?.map((h) => h.id), p.biome, p.finale]);
    let d = durations.get(key) ?? p.episode?.expected?.duration;
    if (d === undefined) {
      const dry = new Battle(p.data, battleSetup(p));
      while (!dry.result && dry.time < 600) dry.step();
      d = dry.result?.duration ?? dry.time;
    }
    durations.set(key, d);
    return d + manifest.staging.show.finale;
  }

  private attachScrubber(): void {
    const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : undefined;
    if (this.params.record || q?.get('scrub') === '0' || typeof document === 'undefined') return;
    attachScrubber({
      time: () => this.seekTo ?? this.battle.time,
      duration: this.replayDuration(),
      speed: () => (this.seekTo !== undefined ? this.seekRestore.speed : this.timeScale),
      paused: () => this.paused,
      seeking: () => this.seekTo !== undefined,
      seek: (t) => this.seek(t),
      setSpeed: (s) => {
        if (this.seekTo !== undefined) this.seekRestore.speed = s;
        else this.timeScale = s;
      },
      togglePause: () => (this.paused = !this.paused),
    });
  }

  /**
   * Va au moment t du combat. En avant : la scène rattrape t en accéléré. En arrière (ou depuis l'écran de
   * vote) : le combat repart du début, sans intro, et rattrape t. Mêmes images qu'en lecture normale, le
   * hasard du rendu étant tiré au tick.
   */
  private seek(t: number): void {
    if (this.params.record) return;
    t = Math.max(0, t);
    const live = this.scene.isActive();
    if (live && this.running && t >= this.battle.time) {
      this.startSeek(t);
      return;
    }
    const paused = this.paused;
    const speed = this.seekTo !== undefined ? this.seekRestore.speed : this.timeScale;
    this.scene.stop('result');
    // Retour au tout début : l'intro (face-à-face) rejoue ; ailleurs, le combat repart sans elle.
    this.scene.start('arena', { ...this.params, seek: t > 0 ? t : undefined, skipIntro: t > 0, speed });
    // La pause survit au saut : on peut se placer image par image.
    this.events.once(Phaser.Scenes.Events.CREATE, () => (this.paused = paused));
  }

  private startSeek(t: number): void {
    if (this.seekTo === undefined) this.seekRestore = { speed: this.timeScale, muted: sound.muted };
    this.seekTo = t;
    sound.muted = true;
  }

  /**
   * Rattrapage : autant de pas que le budget de l'image le permet. Les tweens, minuteries et animations
   * suivent le même facteur d'accélération, pour que l'image d'arrivée soit celle d'une lecture normale.
   */
  private advanceSeek(delta: number): void {
    const target = this.seekTo!;
    const start = performance.now();
    let steps = 0;
    while (this.battle.time + 1e-9 < target && performance.now() - start < SEEK_BUDGET_MS) {
      this.tick();
      steps++;
    }
    const factor = Math.max(1, (steps * this.battle.dt) / Math.max(0.001, Math.min(delta, 100) / 1000));
    this.timeScale = factor;
    this.tweens.timeScale = factor;
    this.time.timeScale = factor;
    this.cinema.slowmo = 1;
    if (this.battle.time + 1e-9 < target && this.scene.isActive()) return;
    this.seekTo = undefined;
    this.timeScale = this.seekRestore.speed;
    this.tweens.timeScale = 1;
    this.time.timeScale = 1;
    this.accumulator = 0;
    sound.muted = this.seekRestore.muted;
  }

  /**
   * Épilogue sans dégâts : le gaz ne tue plus personne après la victoire. Pendant ce tick, la zone
   * couvre tout le terrain (plus de dégâts ni d'aspiration), puis on remet la zone affichée. Le
   * résultat et la durée sont déjà figés : ils ne changent pas, et l'image finale ne dépend plus de ?speed.
   */
  private epilogue(): void {
    const zone = this.battle.zone;
    const f = this.battle.field;
    this.battle.zone = { x: f.x - 1e6, y: f.y - 1e6, width: f.width + 2e6, height: f.height + 2e6 };
    try {
      this.battle.epilogue();
    } finally {
      this.battle.zone = zone;
    }
  }

  /** Un héros seul contre au moins trois ennemis : la caméra ne le lâche plus. */
  private watchLastStand(): void {
    if (this.battle.result || this.battle.time < this.lastStandCheck) return;
    this.lastStandCheck = this.battle.time + 1;
    for (const team of TEAMS) {
      const mine = this.battle.alive(team);
      if (mine.length === 1 && mine[0].hero && this.battle.alive(opposingTeam(team)).length >= 3 && !this.lastStandSeen.has(mine[0].index)) {
        // Un seul plan par héros : un gros plan reste court.
        this.lastStandSeen.add(mine[0].index);
        const hero = this.views[mine[0].index].sprite;
        this.director.request('lastStand', () => hero, this.battle.time, 4);
      }
    }
  }

  // ---------------------------------------------------------------- événements

  /**
   * Chaque événement du tick passe, dans cet ordre : au show (DJ, annonces), aux signatures des héros, au son
   * (arena/events.ts), aux rendus d'upgrades (upgradeFx.ts), puis à la réaction visuelle de l'arène (arena/eventFx.ts).
   */
  private handleEvents(events: readonly BattleEvent[]): void {
    const units = this.battle.units;
    for (const e of events) {
      this.show.onEvent(e);
      this.sigFx.onEvent(e);
      this.talentFx.onEvent(e);
      this.hypnoFx.onEvent(e);
      playEventSound(e, this.battle);
      upgradeFx(this, e, this.battle, SCALE);
      if (e.type === 'death') this.lastVictim = e.unit;
      if (e.type === 'hit' && e.source >= 0 && units[e.source]?.hero && units[e.source].team === units[e.unit]?.team && e.source !== e.unit) {
        this.friendlyHits.set(e.source, (this.friendlyHits.get(e.source) ?? 0) + 1);
      }
      // Une unité inconnue du rendu (événement arrivé trop tôt) est ignorée plutôt que de planter.
      if ('unit' in e && e.type !== 'spawn' && !this.views[e.unit]) continue;
      dispatch(this.eventFx, e);
    }
  }

  /** Sifflement de chute pour chaque nouvel objet qui tombe du ciel (météore, cadeaux, grenade du ciel). */
  private hearFalls(): void {
    for (const p of this.battle.projectiles) {
      if (!p.fall || this.fallHeard.has(p.id)) continue;
      this.fallHeard.add(p.id);
      sound.play('meteor_fall');
    }
  }

  /** Chute d'un héros : ralenti (ou plan serré), HUD retiré, jauge qui flashe ; pas d'annonce dans le bandeau. */
  heroDown(u: Unit, killerIndex: number): void {
    const victim = this.views[u.index].sprite;
    const killer = killerIndex >= 0 ? this.battle.units[killerIndex] : undefined;
    // Duel de héros : on cadre les deux.
    const k = killer?.hero ? this.views[killer.index].sprite : undefined;
    const target = k ? () => ({ x: (k.x + victim.x) / 2, y: (k.y + victim.y) / 2 }) : () => victim;
    // Ralenti réservé, si heroDeathMinLead est réglé, au premier héros tombé tôt (assez loin du dernier K.O.).
    const cin = manifest.staging.cinema;
    const first = !this.heroFallen;
    this.heroFallen = true;
    const fightEnd = () => this.replayDuration() - manifest.staging.show.finale;
    const early = cin.heroDeathMinLead === undefined || (first && fightEnd() - this.battle.time >= cin.heroDeathMinLead);
    if (cin.heroDeath.enabled && early && !this.ending) this.cinema.bulletTime(target, cin.heroDeath);
    else if (k) this.director.request('heroDuel', target, this.battle.time);
    else this.director.request('heroDeath', target, this.battle.time);
    this.overlays.heroDown(u.index);
    this.topHud.flash = 1;
    this.topHud.kick = 1;
    // Plus d'annonce « X est K.O. ! » dans le bandeau (Clément, 03/12/2026).
  }

  /** Un supporter saute dans l'arène : il apparaît, et sa place dans les gradins se vide. */
  addReinforcement(u: Unit): void {
    sound.play('angry');
    this.createUnitView(u);
    this.prev.push({ x: u.x, y: u.y, z: u.z });
    this.finale.reinforce(u, this.crowd.vacateSeat(u));
    this.crowd.cheer(u.team, 0.3);
  }

  /** Easter egg « l'empereur tombe de son trône » : bref contrechamp sur la loge pour qu'on le voie. */
  emperorFall(): void {
    if (!this.eggs.take('emperorFall')) return;
    this.show.emperorTumble(manifest.staging.easterEggs.emperorFall.line);
    const emperor = this.children.list.find((o): o is Phaser.GameObjects.Image => o instanceof Phaser.GameObjects.Image && ['emperor', 'art_king', 'dj_dance', 'dj_hype'].includes(o.texture.key));
    // Cadré un peu sous lui : la bulle « MON TRÔNE ! » au-dessus reste dans l'image.
    if (emperor) this.director.cutaway(() => ({ x: emperor.x, y: emperor.y - 20 }), this.battle.time, 1.3, 1.5);
  }

  // ---------------------------------------------------------------- fin du combat

  finish(): void {
    if (this.ending) return;
    this.ending = true;
    this.finale.fadeZone();
    this.director.release(this.battle.time);
    const r = this.battle.result!;
    const cfg = manifest.staging.show;
    const cin = manifest.staging.cinema;
    // Dernier K.O. : la musique passe sous la foule, ralenti, zoom et bandes cinéma, écrit à l'écran (lecture sans le
    // son)… puis la foule explose et le thème de victoire du camp gagnant prend le relais en fondu enchaîné.
    sound.fadeMusic(0.35, 0.5);
    // La foule explose… ou hue si les vilains (gobelins) l'emportent.
    this.time.delayedCall(350, () => sound.play(r.winner === 'goblins' ? 'boo' : 'cheer'));
    const last = this.views[this.lastVictim]?.sprite;
    const center = { x: this.scale.width / 2, y: SAFE.centerY };
    if (cin.lastKO.enabled) {
      this.cinema.bulletTime(last ? () => last : () => center, cin.lastKO, true);
      if (r.winner !== 'draw') this.banner(cin.lastKOText, '#ffffff', Math.max(400, cin.lastKO.ms - 300), PRIORITY.end);
    } else {
      this.cinema.slowmo = cfg.slowmo;
      if (last) this.director.request('lastStand', () => last, this.battle.time, 1.2);
    }
    const slowMs = cin.lastKO.enabled ? cin.lastKO.ms : 1200;
    this.time.delayedCall(slowMs, () => {
      this.cinema.slowmo = 1;
      this.director.release(this.battle.time);
      if (r.winner !== 'draw') this.winnerShot(r.winner);
      // Thème de victoire de Clément (music.victory_gnomes / victory_goblins), avec le bandeau ; match nul : la musique
      // de combat s'éteint.
      if (r.winner === 'draw') sound.fadeMusic(0, 2);
      else sound.victory(r.winner);
      const label = r.winner === 'draw' ? 'MATCH NUL !' : `VICTOIRE DES ${TEAM_COLORS[r.winner].label} !`;
      this.banner(label, r.winner === 'draw' ? '#ffffff' : TEAM_COLORS[r.winner].main, 2200, PRIORITY.end);
      // Le point de la manche s'ajoute au compteur de la série.
      this.board?.setShown(true);
      if (r.winner !== 'draw') this.time.delayedCall(300, () => this.board?.addPoint(r.winner as 'gnomes' | 'goblins'));
      this.show.victory(r.winner);
      if (r.winner !== 'draw') this.celebrate(r.winner);
      this.crowd.finalGag();
    });
    const result: ResultData = this.resultData();
    // « VOTE EN COMMENTAIRE » incrusté dans le pan haut du rideau en pain d'épice, le temps de le lire, puis la carte de vote.
    const engraved = r.winner === 'draw' ? undefined : fill(manifest.staging.reveal.curtainVote, { n: this.params.episode?.vote?.heroes.length ?? 6 });
    this.time.delayedCall(cfg.finale * 1000, () => {
      sound.play('gong');
      closeCurtain(this, cfg.curtain * 1000, () => this.scene.start('result', { ...result, curtain: true, confetti: this.confetti.snapshot() }), { title: null, frame: false, engraved }, engraved ? CURTAIN_READ_MS : 600);
    });
  }

  /** Bannières aux couleurs du vainqueur, confettis, public qui saute, vainqueurs qui sautillent. */
  private celebrate(winner: TeamId): void {
    const f = this.battle.field;
    const colors = [TEAM_COLORS[winner].bar, 0xffe14a, 0xffffff];
    const flags = this.add.graphics().setDepth(-350);
    for (const y of [f.y - 2, f.y + f.height + 2]) {
      for (let x = f.x; x < f.x + f.width; x += 9) {
        flags.fillStyle(colors[(x / 9) % 2 | 0], 1).fillTriangle(x * SCALE, y * SCALE, (x + 7) * SCALE, y * SCALE, (x + 3.5) * SCALE, (y + 6) * SCALE);
      }
    }
    flags.setAlpha(0);
    this.tweens.add({ targets: flags, alpha: 1, duration: 300 });
    // Vraie pluie de confettis et de rubans : salve des canons aux coins bas de l'arène, puis pluie du haut de l'écran
    // jusqu'au gong. Avancée dans les ticks (épilogue) : mêmes tirages quel que soit le framerate.
    const main = Number.parseInt(TEAM_COLORS[winner].main.slice(1), 16);
    const bar = TEAM_COLORS[winner].bar;
    const gold = 0xffe14a;
    this.confetti.start(
      { colors: [main, bar, main, bar, main, gold, gold, gold, 0xffffff, 0xffffff], ribbons: [gold, main, gold, bar] },
      (f.y + f.height) * SCALE - 40,
      // Jusqu'à la carte de vote : fin du combat, fermeture du rideau et lecture du texte incrusté.
      Math.max(0.8, manifest.staging.show.finale + manifest.staging.show.curtain + CURTAIN_READ_MS / 1000 - manifest.staging.cinema.lastKO.ms / 1000),
    );
    // Cris émis dans les ticks (épilogue).
    this.atSim(0, () => this.crowd.cheer(winner, 1));
    for (let k = 1; k <= 4; k++) this.atSim(0.6 * k, () => this.crowd.cheer(winner, 0.7));
  }

  /** Plan du vainqueur : la caméra se pose sur le meilleur survivant du camp gagnant, « MVP » au-dessus de lui. */
  private winnerShot(winner: TeamId): void {
    const cfg = manifest.staging.cinema.winner;
    if (!cfg.enabled) return;
    const alive = this.battle.units.filter((u) => u.team === winner && u.state !== 'dead');
    if (!alive.length) return;
    const score = (u: Unit) => u.kills + (u.hero ? 1000 : 0);
    const mvp = alive.reduce((a, b) => (score(b) > score(a) ? b : a));
    const sprite = this.views[mvp.index].sprite;
    if (manifest.staging.camera.triggers.winner) this.director.cinema(() => sprite, this.battle.time, cfg.hold, cfg.zoom);
    // Plus d'étiquette « MVP » (brief du 30/11/2026) : la carte de vote met les héros en avant.
  }

  // ---------------------------------------------------------------- effets

  /** Confettis de la victoire, fond d'ambiance, barre de force : avancés au rythme de la simulation. */
  private tickVisuals(dt: number): void {
    this.ambience(dt);
    // Seul le blizzard (ou le gaz du thème de base) remplit le dehors de la zone ; cadeaux et invasion ont leur propre mise en scène.
    if (this.finale.stormy) this.gas.emit(dt, this.battle.zoneScale, this.battle.zone, !!this.battle.result);
    else this.gas.emit(dt, 1, this.battle.field, !!this.battle.result);
    this.finale.freezeCorpses(dt);
    this.confetti.tick(dt);
    this.rollers.tick();
    this.topHud.tick(dt);
  }

  private drawEffects(dt: number): void {
    const g = this.fx;
    g.clear();
    this.fxLayer.draw(this.running && !this.paused ? dt * this.timeScale : 0, this.battle.projectiles);
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += 160 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      g.fillStyle(p.color, Math.min(1, (p.life / p.maxLife) * 1.5));
      g.fillRect(Math.round(p.x * SCALE), Math.round(p.y * SCALE), p.size * SCALE, p.size * SCALE);
    }
  }

  /** Particules d'ambiance du biome : feuilles, neige, braises. */
  private ambience(dt: number): void {
    const kind = this.battle.biome.ambient;
    if (kind === 'none' || dt <= 0 || this.particles.length > manifest.staging.juice.maxParticles - 20) return;
    const f = this.battle.field;
    // Appelé à chaque tick (temps de combat) : le tirage ne dépend ni du framerate ni de ?speed.
    const rate = kind === 'snow' ? 14 : kind === 'embers' ? 8 : 4;
    if (rand() > rate * dt) return;
    const colors = kind === 'snow' ? [0xffffff, 0xe8f0ff] : kind === 'embers' ? [0xff6a2a, 0xffb347] : [0x8ac84a, 0xc8a83a, 0x6a9a2a];
    const x = f.x + rand() * f.width;
    const y = kind === 'embers' ? f.y + f.height - rand() * 20 : f.y - 10;
    // Les braises montent, la neige et les feuilles tombent doucement.
    this.particles.push({ x, y, vx: (rand() - 0.5) * 20, vy: kind === 'embers' ? -60 - rand() * 30 : -150, life: 3.5, maxLife: 3.5, color: colors[Math.floor(rand() * colors.length)], size: kind === 'leaves' ? 2 : 1 });
  }
}
