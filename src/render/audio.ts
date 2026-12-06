// Son du jeu (WebAudio). Chaque son et chaque musique a un emplacement dans audio.manifest.json : un fichier
// déposé dans public/audio/ y remplace le son synthétisé, sinon le synthé joue. Un flux est exposé pour que
// l'enregistrement vidéo embarque le son.
//
// Mixage : un bus par catégorie (music, sfx, voice, ui) vers le volume général ; la musique passe en plus par un
// étage de ducking (baisse pendant les grosses annonces). Bruitages : écart minimal entre deux sons identiques (GAP),
// au plus `max` lectures simultanées par clé et 8 en tout (VoiceLimiter), variante et hauteur tirées d'un hasard à
// seed fixe (soundRng) : un épisode réenregistré sonne pareil. Rien ici ne touche à la simulation.
import { audioManifest, type AudioManifest } from './audioManifest';
import { dbToGain, loadMixOverride, MIX_KEY, pickVariant, pitchRate, SOUND_CATEGORIES, soundRng, VoiceLimiter, type SoundCategory } from './audioMix';

export type SoundKind =
  | 'hit'
  | 'heavy'
  | 'explosion'
  | 'laserCharge'
  | 'laser'
  | 'whoosh'
  | 'land'
  | 'bonk'
  | 'cheer'
  | 'ooh'
  | 'beep'
  | 'gong'
  | 'tick'
  | 'ding'
  | 'arrow'
  | 'splat'
  | 'wind'
  | 'hail'
  | 'swallow'
  | 'spit'
  | 'roll'
  | 'giga'
  | 'transform'
  | 'angry'
  | 'cry_elf'
  | 'cry_villain'
  | 'ko_hero'
  | 'arrow_hit'
  | 'bat_swing'
  | 'talent_charge'
  | 'meteor_fall'
  | 'gift_open'
  | 'vote_pop'
  | 'badge_in'
  | 'announce'
  | 'disco'
  | 'gloom'
  | 'potato_plop'
  | 'potato_merge'
  | 'mini_patate_drop'
  | 'powerup'
  | 'giga_chad_theme'
  | 'boo';

/** Écart minimal entre deux sons identiques (ms), pour ne pas saturer pendant la mêlée. */
const GAP: Partial<Record<SoundKind, number>> = {
  hit: 45,
  heavy: 80,
  arrow: 60,
  arrow_hit: 60,
  whoosh: 90,
  land: 70,
  tick: 30,
  cheer: 600,
  ooh: 900,
  boo: 1500,
  wind: 900,
  hail: 55,
  angry: 400,
  transform: 120,
  potato_plop: 70,
  potato_merge: 200,
  mini_patate_drop: 180,
  ko_hero: 600,
  bat_swing: 150,
  talent_charge: 300,
  powerup: 400,
  meteor_fall: 300,
  gift_open: 150,
  vote_pop: 80,
  announce: 500,
};

/** Clés qui partagent un écart minimal (ms) : au plus un cri toutes les 0,5 s, lutins et vilains confondus. */
const GROUPS: Partial<Record<SoundKind, { name: string; gap: number }>> = {
  cry_elf: { name: 'cry', gap: 500 },
  cry_villain: { name: 'cry', gap: 500 },
};

type MusicSlot = 'combat_chip' | 'combat_metal' | 'music_box' | 'fanfare' | 'drumroll' | 'victory_gnomes' | 'victory_goblins';

/** Forçage de la page d'écoute : le synthé seul, ou un fichier précis. */
type Force = { synth: true } | { file: string } | null;

export class Sound {
  private ctx: AudioContext | null = null;
  /** Rendu hors écran (?render=1) : contexte hors ligne, avancé image par image par le script de rendu. */
  private offline: OfflineAudioContext | null = null;
  /** Sons joués pendant un rendu hors écran (heure en s, clé) : contrôle du calage son-image. */
  readonly log: { t: number; kind: string }[] = [];
  private master!: GainNode;
  /** Un bus par catégorie ; la musique passe en plus par `duckGain`. */
  private bus = {} as Record<SoundCategory, GainNode>;
  private duckGain!: GainNode;
  private duckUntil = 0;
  private duckTimer: number | null = null;
  /** Fichiers décodés par emplacement (« sfx:hit », « music:fanfare »), et par chemin (page d'écoute). */
  private samples = new Map<string, { file: string; buffer: AudioBuffer }[]>();
  private byFile = new Map<string, AudioBuffer>();
  private failed = new Set<string>();
  /** Dernière variante jouée par emplacement (jamais deux fois la même de suite). */
  private lastVariant = new Map<string, number>();
  private musicSource: AudioBufferSourceNode | null = null;
  private boxSource: AudioBufferSourceNode | null = null;
  /** Volume propre de la musique de combat (fichier), pour les fondus de fin de combat. */
  private musicFade: GainNode | null = null;
  /** Thème de victoire en cours et son volume propre (coupés par stopMusic ou par le combat suivant). */
  private victorySource: AudioBufferSourceNode | null = null;
  /** Thème du héros transformé en cours (heroTheme) et son fondu. */
  private themeSource: AudioBufferSourceNode | null = null;
  private themeFade: GainNode | null = null;
  private victoryFade: GainNode | null = null;
  private noise!: AudioBuffer;
  private musicTimer: number | null = null;
  /** Musique demandée avant la fin du chargement de son fichier (annulée par stopMusic). */
  private musicPending: object | null = null;
  /** Boîte à musique de la scénette d'ouverture : sa propre sortie, coupée net à l'impact. */
  private boxGain: GainNode | null = null;
  private boxTimer: number | null = null;
  private distortion: WaveShaperNode | null = null;
  private dest: MediaStreamAudioDestinationNode | null = null;
  /** Décalage de lecture dans le buffer de bruit, pour varier sans hasard. */
  private noiseOffset = 0;
  /** Sortie, hauteur et fin (s) du synthé en cours d'écriture (une voix de bruitage, ou un jingle). */
  private out!: AudioNode;
  private rate = 1;
  private synthEnd = 0;
  private limiter = new VoiceLimiter();
  private voices = new Map<number, GainNode>();
  private voiceId = 0;
  private rng = soundRng(0x50f7);
  private force: Force = null;
  /** Fin du chargement des fichiers du manifeste. */
  loading: Promise<void> = Promise.resolve();
  muted = false;

  constructor(private readonly config: AudioManifest = audioManifest) {}

  /** Volumes des bus : mix du manifeste, remplacé par les réglages de la régie gardés dans ce navigateur. */
  private levels(): Record<SoundCategory | 'master', number> {
    const m = this.config.mix;
    return { master: m.master, music: m.music, sfx: m.sfx, voice: m.voice, ui: m.ui, ...loadMixOverride() };
  }

  /** Applique les volumes (au démarrage, et quand la régie les change dans un autre onglet). */
  private applyLevels(): void {
    if (!this.ctx) return;
    const l = this.levels();
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : l.master, t, 0.02);
    for (const c of SOUND_CATEGORIES) this.bus[c].gain.setTargetAtTime(l[c], t, 0.02);
  }

  /** Crée le contexte (à appeler après un geste de l'utilisateur, sinon il reste suspendu). */
  init(): void {
    if (this.ctx) {
      if (!this.offline) void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.setup(new Ctx());
  }

  /**
   * Rendu hors écran : contexte hors ligne de `seconds` secondes (stéréo, 48 kHz). Aucun son ne sort de la carte son ;
   * le script de rendu l'avance au rythme des images (renderTo) puis récupère la piste (finishRender).
   */
  initOffline(seconds: number, sampleRate = 48000): void {
    if (this.ctx) return;
    this.offline = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
    this.setup(this.offline as unknown as AudioContext);
  }

  private rendering: Promise<AudioBuffer> | null = null;

  /** Rendu hors écran : calcule le son jusqu'à `t` secondes, puis le contexte s'arrête là (sons de l'image suivante). */
  async renderTo(t: number): Promise<void> {
    const c = this.offline;
    if (!c) return;
    const reached = c.suspend(t);
    if (!this.rendering) this.rendering = c.startRendering();
    else void c.resume();
    await reached;
  }

  /** Rendu hors écran : termine le calcul et rend la piste complète. */
  async finishRender(): Promise<AudioBuffer | null> {
    const c = this.offline;
    if (!c) return null;
    if (!this.rendering) this.rendering = c.startRendering();
    else void c.resume();
    return this.rendering;
  }

  private setup(ctx: AudioContext): void {
    this.ctx = ctx;
    const l = this.levels();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : l.master;
    this.master.connect(this.ctx.destination);
    this.duckGain = this.ctx.createGain();
    this.duckGain.connect(this.master);
    for (const c of SOUND_CATEGORIES) {
      const g = this.ctx.createGain();
      g.gain.value = l[c];
      g.connect(c === 'music' ? this.duckGain : this.master);
      this.bus[c] = g;
    }
    this.out = this.bus.sfx;
    if (!this.offline) {
      this.dest = this.ctx.createMediaStreamDestination();
      this.master.connect(this.dest);
    }
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    // Bruit pseudo-aléatoire fixe : le son ne dépend pas du hasard du navigateur.
    let s = 12345;
    for (let i = 0; i < len; i++) {
      s = (s * 1103515245 + 12345) >>> 0;
      d[i] = (s / 4294967296) * 2 - 1;
    }
    window.addEventListener('storage', (e) => {
      if (e.key === MIX_KEY || e.key === null) this.applyLevels();
    });
    this.loading = this.load();
  }

  /**
   * Réamorce le hasard du son (variante, hauteur) et vide le limiteur : appelé au début de chaque combat avec une
   * valeur tirée de la seed, pour que le même épisode sonne pareil d'un enregistrement à l'autre.
   */
  reseed(seed: number): void {
    this.rng = soundRng(seed);
    this.lastVariant.clear();
    this.limiter.reset();
  }

  /** Charge les fichiers du manifeste ; un fichier absent ou illisible laisse le synthé jouer. */
  private async load(): Promise<void> {
    const c = this.ctx!;
    const root = `${import.meta.env?.BASE_URL ?? '/'}${this.config.base}`;
    const groups = [...Object.entries(this.config.music).map(([k, v]) => [`music:${k}`, v.files] as const), ...Object.entries(this.config.sfx).map(([k, v]) => [`sfx:${k}`, v.files] as const)];
    await Promise.all(
      groups
        .filter(([, files]) => files.length)
        .map(async ([key, files]) => {
          const loaded = await Promise.all(
            files.map(async (file) => {
              try {
                const res = await fetch(root + file);
                if (!res.ok) throw new Error(`${res.status}`);
                const buffer = await c.decodeAudioData(await res.arrayBuffer());
                this.byFile.set(file, buffer);
                return { file, buffer };
              } catch (err) {
                console.warn(`[son] ${file} non chargé, synthé conservé`, err);
                this.failed.add(file);
                return null;
              }
            }),
          );
          const ok = loaded.filter((b): b is { file: string; buffer: AudioBuffer } => !!b);
          if (ok.length) this.samples.set(key, ok);
        }),
    );
  }

  /** Emplacements qui jouent un fichier (pour la régie et le débogage). */
  get loaded(): string[] {
    return [...this.samples.keys()];
  }

  /** État d'un fichier du manifeste : chargé, en échec, ou pas encore connu (chargement en cours, contexte absent). */
  fileState(file: string): 'ok' | 'failed' | 'pending' {
    return this.byFile.has(file) ? 'ok' : this.failed.has(file) ? 'failed' : 'pending';
  }

  /**
   * Joue le fichier d'un emplacement s'il y en a un ; renvoie la source, ou null pour laisser le synthé.
   * pick : tirage du hasard du son pour la variante (sinon la suivante à tour de rôle).
   */
  private sample(key: string, out: AudioNode, opts: { loop?: boolean; at?: number; volume?: number; rate?: number; pick?: number } = {}): AudioBufferSourceNode | null {
    if (!this.ctx || (this.force && 'synth' in this.force)) return null;
    let buffer: AudioBuffer | undefined;
    if (this.force && 'file' in this.force) buffer = this.byFile.get(this.force.file);
    else {
      const list = this.samples.get(key);
      if (!list) return null;
      const last = this.lastVariant.get(key);
      const i = opts.pick === undefined ? ((last ?? -1) + 1) % list.length : pickVariant(list.length, last, opts.pick);
      this.lastVariant.set(key, i);
      buffer = list[i].buffer;
    }
    if (!buffer) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = !!opts.loop;
    src.playbackRate.value = opts.rate ?? 1;
    const g = this.ctx.createGain();
    g.gain.value = opts.volume ?? 1;
    src.connect(g).connect(out);
    src.start(this.ctx.currentTime + (opts.at ?? 0));
    return src;
  }

  private musicSample(slot: MusicSlot, out?: AudioNode, at = 0): AudioBufferSourceNode | null {
    const m = this.config.music[slot];
    return m ? this.sample(`music:${slot}`, out ?? this.bus[m.category], { loop: m.loop, volume: m.volume, at }) : null;
  }

  /** Bus d'un emplacement de musique (fanfare et roulement de tambour sont des jingles de la catégorie ui). */
  private musicBus(slot: MusicSlot): GainNode {
    return this.bus[this.config.music[slot]?.category ?? 'music'];
  }

  get ready(): boolean {
    return !!this.ctx && (this.ctx.state === 'running' || !!this.offline);
  }

  /** Piste audio pour l'enregistrement. */
  get track(): MediaStreamTrack | undefined {
    return this.dest?.stream.getAudioTracks()[0];
  }

  toggleMute(): void {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.value = this.muted ? 0 : this.levels().master;
  }

  /**
   * Baisse la musique (mix.duck, -6 dB par défaut) pendant `ms` : bandeau d'annonce, répliques, révélation du vote.
   * Rampes douces ; une nouvelle demande prolonge la baisse en cours.
   */
  duck(ms: number): void {
    if (!this.ctx || ms <= 0) return;
    const t = this.ctx.currentTime;
    const until = t + ms / 1000;
    if (until <= this.duckUntil) return;
    const g = this.duckGain.gain;
    if (this.duckUntil <= t) {
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(dbToGain(this.config.mix.duck), t + 0.25);
    }
    this.duckUntil = until;
    if (this.duckTimer !== null) window.clearTimeout(this.duckTimer);
    this.duckTimer = window.setTimeout(() => {
      this.duckTimer = null;
      if (!this.ctx) return;
      const now = this.ctx.currentTime;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(1, now + 0.6);
      this.duckUntil = 0;
    }, ms);
  }

  private tone(type: OscillatorType, from: number, to: number, duration: number, gain: number, at = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from * this.rate, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to * this.rate), t + duration);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + duration + 0.02);
    this.synthEnd = Math.max(this.synthEnd, t + duration + 0.02);
  }

  private burst(duration: number, gain: number, filter: BiquadFilterType, from: number, to: number, at = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(from * this.rate, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, to * this.rate), t + duration);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(f).connect(g).connect(this.out);
    this.noiseOffset = (this.noiseOffset + 0.137) % 0.5;
    src.start(t, this.noiseOffset);
    src.stop(t + duration + 0.02);
    this.synthEnd = Math.max(this.synthEnd, t + duration + 0.02);
  }

  /** Écrit un synthé vers `out` (hauteur `rate`) ; rend l'heure de sa fin (s). */
  private synth(out: AudioNode, rate: number, write: () => void): number {
    const prev = [this.out, this.rate] as const;
    this.out = out;
    this.rate = rate;
    this.synthEnd = this.ctx!.currentTime;
    try {
      write();
    } finally {
      [this.out, this.rate] = prev;
    }
    return this.synthEnd;
  }

  /**
   * Joue un bruitage : fichier (variante tirée au hasard du son) ou synthé, à une hauteur légèrement variable, sur le
   * bus de sa catégorie. Refusé s'il arrive trop tôt après le même (GAP, groupes) ou si les plafonds sont atteints.
   */
  play(kind: SoundKind): void {
    if (!this.ready || this.muted) return;
    this.voice(kind, false);
  }

  private voice(kind: SoundKind, free: boolean): void {
    const c = this.ctx!;
    const slot = this.config.sfx[kind];
    const category = slot?.category ?? 'sfx';
    const priority = category === 'voice' || category === 'ui';
    const now = c.currentTime;
    const group = GROUPS[kind];
    const evict = free ? [] : this.limiter.admit(kind, now, { gap: (GAP[kind] ?? 0) / 1000, max: slot?.max, group: group?.name, groupGap: (group?.gap ?? 0) / 1000, priority });
    if (!evict) return;
    if (this.offline) this.log.push({ t: Math.round(now * 1000) / 1000, kind });
    for (const id of evict) this.release(id);
    // Toujours deux tirages par son joué : la suite du hasard ne dépend pas de la présence des fichiers.
    const rate = pitchRate(slot?.pitch ?? 0, this.rng());
    const pick = this.rng();
    const out = c.createGain();
    out.gain.value = slot?.volume ?? 1;
    out.connect(this.bus[category]);
    const src = this.sample(`sfx:${kind}`, out, { rate, pick });
    const until = src ? now + src.buffer!.duration / rate : this.synth(out, rate, () => this.fallback(kind));
    const id = ++this.voiceId;
    this.voices.set(id, out);
    if (!free) this.limiter.add(id, kind, until, priority);
    window.setTimeout(() => {
      if (this.voices.get(id) === out) this.voices.delete(id);
      out.disconnect();
    }, (until - now) * 1000 + 250);
  }

  /** Coupe une voix (fondu très court) pour faire place à un son prioritaire. */
  private release(id: number): void {
    const g = this.voices.get(id);
    if (!g || !this.ctx) return;
    this.voices.delete(id);
    const t = this.ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0, t + 0.03);
  }

  /** Repli synthétisé de chaque bruitage. */
  private fallback(kind: SoundKind): void {
    switch (kind) {
      case 'hit':
        this.burst(0.06, 0.25, 'bandpass', 1800, 600);
        this.tone('square', 180, 90, 0.05, 0.08);
        break;
      case 'heavy':
        this.burst(0.12, 0.4, 'lowpass', 1200, 200);
        this.tone('sine', 120, 50, 0.15, 0.35);
        break;
      case 'explosion':
        this.burst(0.6, 0.7, 'lowpass', 2200, 80);
        this.tone('sine', 90, 30, 0.5, 0.5);
        break;
      case 'laserCharge':
        this.tone('sawtooth', 200, 1400, 0.8, 0.08);
        break;
      case 'laser':
        this.tone('sawtooth', 1600, 300, 0.35, 0.18);
        this.tone('square', 800, 150, 0.35, 0.08);
        break;
      case 'whoosh':
        this.burst(0.25, 0.18, 'bandpass', 400, 2400);
        break;
      case 'land':
        this.tone('sine', 140, 60, 0.12, 0.25);
        this.burst(0.08, 0.15, 'lowpass', 900, 200);
        break;
      case 'bonk':
        this.tone('square', 620, 300, 0.12, 0.18);
        this.tone('square', 930, 450, 0.12, 0.1, 0.04);
        break;
      case 'cheer':
        this.burst(1.1, 0.12, 'bandpass', 900, 1400);
        break;
      case 'ooh':
        this.tone('triangle', 330, 220, 0.6, 0.08);
        this.burst(0.6, 0.06, 'bandpass', 700, 500);
        break;
      case 'boo':
        // Huées : deux grognements graves qui traînent, foule étouffée.
        this.tone('sawtooth', 175, 120, 1.1, 0.05);
        this.tone('sawtooth', 160, 105, 1.1, 0.04, 0.08);
        this.burst(1.1, 0.08, 'bandpass', 420, 260);
        break;
      case 'beep':
        this.tone('square', 660, 660, 0.15, 0.15);
        break;
      case 'gong':
        this.tone('square', 990, 990, 0.12, 0.15);
        this.tone('triangle', 220, 110, 0.9, 0.3);
        break;
      case 'tick':
        this.tone('square', 1200, 1200, 0.03, 0.06);
        break;
      case 'ding':
        this.tone('triangle', 1320, 1320, 0.4, 0.2);
        this.tone('triangle', 1760, 1760, 0.4, 0.12, 0.05);
        break;
      case 'arrow':
        this.burst(0.08, 0.08, 'highpass', 3000, 1500);
        break;
      case 'arrow_hit':
        // Toc sourd de la flèche qui se plante.
        this.burst(0.05, 0.18, 'bandpass', 1500, 500);
        this.tone('sine', 320, 120, 0.06, 0.14);
        break;
      case 'splat':
        this.burst(0.15, 0.25, 'lowpass', 1500, 300);
        break;
      case 'wind':
        // Hurlement de rafale : bruit filtré dont la bande monte puis retombe.
        this.burst(0.7, 0.14, 'bandpass', 380, 900);
        this.burst(0.9, 0.1, 'bandpass', 900, 420, 0.5);
        break;
      case 'hail':
        this.burst(0.03, 0.12, 'highpass', 5200, 3800);
        break;
      case 'swallow':
        // Glouf : une note qui plonge, étouffée.
        this.tone('sine', 420, 70, 0.28, 0.3);
        this.burst(0.12, 0.12, 'lowpass', 700, 150, 0.05);
        break;
      case 'spit':
        // Rot : grave qui grésille puis petit « pop ».
        this.tone('sawtooth', 90, 60, 0.35, 0.12);
        this.burst(0.3, 0.1, 'lowpass', 500, 200);
        this.tone('sine', 500, 900, 0.06, 0.12, 0.32);
        break;
      case 'roll':
        this.burst(0.6, 0.16, 'lowpass', 300, 600);
        this.tone('triangle', 70, 110, 0.5, 0.14);
        break;
      case 'giga':
        this.tone('sawtooth', 110, 440, 0.5, 0.14);
        this.tone('square', 220, 880, 0.5, 0.08, 0.05);
        this.burst(0.3, 0.3, 'lowpass', 1500, 200, 0.45);
        break;
      case 'disco':
        // Boule disco : petit arpège qui monte, cloche brillante.
        this.tone('square', 523, 523, 0.08, 0.07);
        this.tone('square', 659, 659, 0.08, 0.07, 0.09);
        this.tone('square', 784, 784, 0.08, 0.07, 0.18);
        this.tone('triangle', 1568, 1568, 0.3, 0.08, 0.27);
        break;
      case 'gloom':
        // Trombone triste : trois notes qui descendent, la dernière qui traîne.
        this.tone('sawtooth', 294, 290, 0.18, 0.07);
        this.tone('sawtooth', 277, 273, 0.18, 0.07, 0.2);
        this.tone('sawtooth', 262, 220, 0.5, 0.07, 0.4);
        break;
      case 'potato_plop':
        // Plop : petite note qui saute vers le grave, étouffée.
        this.tone('sine', 520, 180, 0.09, 0.18);
        this.burst(0.05, 0.08, 'lowpass', 900, 300);
        break;
      case 'giga_chad_theme':
        // Repli : rien (le thème de Clément ne se remplace pas par un bip).
        break;
      case 'powerup':
        // Repli : arpège qui grimpe.
        [523, 659, 784, 1047].forEach((f, i) => this.tone('square', f, f, 0.08, 0.07, i * 0.07));
        break;
      case 'mini_patate_drop':
        // Repli : petit « houu » qui descend (la mini Patate tombe), en attendant le fichier.
        this.tone('triangle', 900, 420, 0.22, 0.08);
        break;
      case 'potato_merge':
        // Fusion : « bloup » qui monte puis petite clochette.
        this.tone('sine', 160, 480, 0.18, 0.22);
        this.tone('triangle', 1175, 1175, 0.15, 0.07, 0.16);
        break;
      case 'transform':
        // Pouf : souffle doux et clochette.
        this.burst(0.25, 0.16, 'bandpass', 2400, 700);
        this.tone('triangle', 1568, 1568, 0.25, 0.08, 0.08);
        break;
      case 'angry':
        // Grognement de foule.
        this.tone('sawtooth', 140, 95, 0.45, 0.07);
        this.burst(0.45, 0.08, 'bandpass', 500, 350);
        break;
      case 'cry_elf':
        // « Iiik ! » : petit cri aigu qui monte puis retombe.
        this.tone('square', 1100, 1700, 0.09, 0.07);
        this.tone('square', 1700, 900, 0.16, 0.07, 0.08);
        break;
      case 'cry_villain':
        // « Ouargh ! » : grognement grave qui retombe.
        this.tone('sawtooth', 210, 95, 0.32, 0.11);
        this.burst(0.3, 0.07, 'lowpass', 700, 200);
        break;
      case 'ko_hero':
        // Chute de héros : grand « paf » qui dégringole, basse qui s'éteint.
        this.burst(0.15, 0.3, 'lowpass', 2000, 300);
        this.tone('square', 880, 220, 0.45, 0.12);
        this.tone('sine', 110, 45, 0.6, 0.35);
        break;
      case 'bat_swing':
        // Fouet de l'élan, puis le « tok » de la batte.
        this.burst(0.14, 0.2, 'bandpass', 500, 3200);
        this.tone('square', 900, 280, 0.06, 0.16, 0.12);
        this.burst(0.06, 0.2, 'highpass', 2500, 1200, 0.12);
        break;
      case 'talent_charge':
        // Scintillement qui monte pendant la préparation.
        this.tone('triangle', 600, 2400, 0.9, 0.06);
        this.tone('sine', 1200, 4800, 0.9, 0.03, 0.05);
        break;
      case 'meteor_fall':
        // Sifflement qui descend (chute).
        this.tone('sine', 2400, 500, 1.0, 0.08);
        this.burst(1.0, 0.04, 'bandpass', 3000, 900);
        break;
      case 'gift_open':
        // Pop du couvercle et deux clochettes.
        this.tone('sine', 300, 900, 0.08, 0.2);
        this.tone('triangle', 1568, 1568, 0.2, 0.1, 0.06);
        this.tone('triangle', 2093, 2093, 0.25, 0.08, 0.12);
        break;
      case 'vote_pop':
        this.tone('sine', 400, 1100, 0.07, 0.18);
        break;
      case 'badge_in':
        this.tone('square', 784, 784, 0.08, 0.1);
        this.tone('square', 1175, 1175, 0.15, 0.1, 0.08);
        break;
      case 'announce':
        // Petit coup de cuivres : accord majeur bref.
        this.tone('square', 523, 523, 0.18, 0.07);
        this.tone('square', 659, 659, 0.18, 0.05);
        this.tone('triangle', 784, 784, 0.22, 0.08);
        break;
    }
  }

  // ------------------------------------------------------------ page d'écoute (?mode=sound)

  /**
   * Fait entendre un emplacement : « synth » force le repli synthétisé, sinon le chemin d'un fichier du manifeste.
   * Hors limiteur ; les musiques remplacent celle qui joue.
   */
  preview(key: string, variant: 'synth' | string): void {
    if (!this.ctx) return;
    void this.ctx.resume();
    const [kind, name] = key.split(':');
    this.force = variant === 'synth' ? { synth: true } : { file: variant };
    try {
      if (kind === 'sfx') this.voice(name as SoundKind, true);
      else if (name === 'fanfare') this.fanfare(true);
      else if (name === 'drumroll') this.drumroll(2.5, true);
      else if (name === 'victory_gnomes' || name === 'victory_goblins') {
        this.stopMusic();
        this.victory(name === 'victory_gnomes' ? 'gnomes' : 'goblins', true);
      }
      else {
        this.stopMusic();
        if (name === 'music_box') this.musicBox(true);
        else this.startMusic(name === 'combat_metal' ? 'metal' : 'chip', true);
      }
    } finally {
      this.force = null;
    }
  }

  /** Roulement de tambour (attente de la roulette) : coups de caisse claire de plus en plus serrés. */
  drumroll(duration: number, always = false): void {
    if (!always && (!this.ready || this.muted)) return;
    const file = this.musicSample('drumroll');
    if (file) {
      file.stop(this.ctx!.currentTime + duration + 0.4);
      return;
    }
    this.synth(this.musicBus('drumroll'), 1, () => {
      let at = 0;
      let gap = 0.09;
      while (at < duration) {
        this.burst(0.05, 0.16 + (at / duration) * 0.12, 'bandpass', 2200, 1200, at);
        at += gap;
        gap = Math.max(0.035, gap * 0.96);
      }
      this.tone('triangle', 180, 120, 0.4, 0.25, duration);
    });
  }

  /** Rampe douce d'un volume propre (fondu), depuis sa valeur du moment. */
  private ramp(g: GainNode, to: number, seconds: number): void {
    const t = this.ctx!.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(to, t + Math.max(0.01, seconds));
  }

  /**
   * Baisse (ou remonte) la musique de combat jusqu'à `level` (0-1) en `seconds` ; à 0, elle s'arrête une fois le
   * fondu fini. Dernier K.O. : elle passe sous la foule pendant le ralenti, avant le fondu vers le thème de victoire.
   */
  fadeMusic(level: number, seconds: number): void {
    if (!this.ctx) return;
    if (!this.musicSource || !this.musicFade) {
      if (level <= 0) this.stopMusic();
      return;
    }
    this.ramp(this.musicFade, level, seconds);
    if (level > 0) return;
    const src = this.musicSource;
    src.stop(this.ctx.currentTime + seconds + 0.05);
    this.musicSource = null;
    this.musicFade = null;
  }

  /**
   * Thème de victoire du camp gagnant (fichiers de Clément, music.victory_gnomes / victory_goblins), en fondu
   * enchaîné : il monte en `fadeIn` s pendant que la musique de combat s'éteint en `fadeOut` s. Mixé en fond
   * (volume de l'emplacement). Pas de repli synthétisé : sans fichier, la musique de combat s'éteint seule.
   */
  victory(team: 'gnomes' | 'goblins', always = false, fadeIn = 2, fadeOut = 2.5): void {
    if ((!always && (!this.ready || this.muted)) || !this.ctx) return;
    this.stopVictory();
    this.heroTheme(false, 0, fadeOut);
    const g = this.ctx.createGain();
    g.gain.value = 0;
    g.connect(this.bus.music);
    this.victorySource = this.musicSample(team === 'gnomes' ? 'victory_gnomes' : 'victory_goblins', g);
    if (this.victorySource) {
      this.victoryFade = g;
      this.ramp(g, 1, fadeIn);
    } else g.disconnect();
    this.fadeMusic(0, fadeOut);
  }

  /** Coupe le thème de victoire (nouveau combat, retour en arrière dans la régie). */
  stopVictory(): void {
    this.victorySource?.stop();
    this.victorySource = null;
    this.victoryFade?.disconnect();
    this.victoryFade = null;
  }

  /** Fanfare d'intro : quelques notes carrées, façon 16 bits. */
  fanfare(always = false): void {
    if (!always && (!this.ready || this.muted)) return;
    if (this.musicSample('fanfare')) return;
    const notes = [523, 659, 784, 1047, 784, 1047];
    const lengths = [0.12, 0.12, 0.12, 0.3, 0.12, 0.5];
    this.synth(this.musicBus('fanfare'), 1, () => {
      let at = 0;
      notes.forEach((f, i) => {
        this.tone('square', f, f, lengths[i], 0.14, at);
        this.tone('triangle', f / 2, f / 2, lengths[i], 0.1, at);
        at += lengths[i] + 0.02;
      });
    });
  }


  /**
   * Musique du combat. « chip » : petite boucle basse et arpège, 128 bpm. « metal » : riff de guitare saturée
   * façon Doom (accords de quinte en mi grave étouffés, batterie), lancé pile au dézoom de la scénette d'ouverture.
   */
  startMusic(style: 'chip' | 'metal' = 'chip', always = false): void {
    if ((!always && !this.ready) || !this.ctx || this.musicTimer !== null || this.musicSource || this.musicPending) return;
    const slot = style === 'metal' ? 'combat_metal' : 'combat_chip';
    this.stopVictory();
    const fade = this.ctx.createGain();
    fade.connect(this.bus.music);
    this.musicSource = this.musicSample(slot, fade);
    if (this.musicSource) {
      this.musicFade = fade;
      return;
    }
    fade.disconnect();
    // Fichier déclaré mais pas encore décodé (combat lancé tout de suite : skipIntro, seek) : on l'attend plutôt que
    // de lancer le synthé, qui resterait ensuite tout le combat. Le synthé ne joue que si le fichier a échoué.
    const files = this.config.music[slot]?.files ?? [];
    if (!this.force && !this.samples.has(`music:${slot}`) && files.some((f) => !this.failed.has(f))) {
      const token = (this.musicPending = {});
      void this.loading.then(() => {
        if (this.musicPending !== token) return;
        this.musicPending = null;
        this.startMusic(style, true);
      });
      return;
    }
    if (style === 'metal') {
      this.startRiff();
      return;
    }
    const c = this.ctx!;
    const beat = 60 / 128 / 2;
    const bass = [110, 110, 131, 98];
    const arp = [440, 523, 659, 523, 494, 587, 740, 587];
    let step = 0;
    let next = c.currentTime + 0.05;
    const schedule = () => {
      while (next < c.currentTime + 0.3) {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = step % 2 ? 'square' : 'triangle';
        const f = step % 2 ? arp[step % arp.length] : bass[Math.floor(step / 4) % bass.length];
        o.frequency.setValueAtTime(f, next);
        g.gain.setValueAtTime(step % 2 ? 0.12 : 0.3, next);
        g.gain.exponentialRampToValueAtTime(0.0001, next + beat * 0.9);
        o.connect(g).connect(this.bus.music);
        o.start(next);
        o.stop(next + beat);
        next += beat;
        step++;
      }
    };
    schedule();
    this.musicTimer = window.setInterval(schedule, 100);
  }

  /** Saturation de guitare (courbe douce, calculée une fois). */
  private drive(): WaveShaperNode {
    if (this.distortion) return this.distortion;
    const c = this.ctx!;
    const ws = c.createWaveShaper();
    const n = 1024;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * 6);
    }
    ws.curve = curve;
    ws.oversample = '2x';
    const tone = c.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2600;
    const level = c.createGain();
    level.gain.value = 0.55;
    ws.connect(tone).connect(level).connect(this.bus.music);
    this.distortion = ws;
    return ws;
  }

  /** Riff façon Doom, 150 bpm en doubles croches : mi grave étouffé, montées sur sol, si bémol et la. */
  private startRiff(): void {
    const c = this.ctx!;
    const step16 = 60 / 150 / 4;
    const E = 82.41;
    // 0 = silence ; sinon fréquence de la fondamentale. Les accents (longs) sont dans `ring`.
    const riff = [E, E, 0, E, E, 0, 98, E, E, E, 0, E, 116.54, 110, 98, 0];
    const ring = new Set([0, 6, 12, 13]);
    const out = this.drive();
    let step = 0;
    let next = c.currentTime + 0.03;
    const note = (f: number, at: number, len: number) => {
      for (const [mult, detune] of [[1, 0], [1, 7], [1.5, 0], [2, -5]] as const) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f * mult, at);
        o.detune.setValueAtTime(detune, at);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(mult === 1 ? 0.5 : 0.3, at + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, at + len);
        o.connect(g).connect(out);
        o.start(at);
        o.stop(at + len + 0.02);
      }
    };
    const kick = (at: number) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.frequency.setValueAtTime(140, at);
      o.frequency.exponentialRampToValueAtTime(40, at + 0.12);
      g.gain.setValueAtTime(0.9, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      o.connect(g).connect(this.bus.music);
      o.start(at);
      o.stop(at + 0.18);
    };
    const snare = (at: number) => {
      const src = c.createBufferSource();
      src.buffer = this.noise;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1800;
      const g = c.createGain();
      g.gain.setValueAtTime(0.7, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.14);
      src.connect(f).connect(g).connect(this.bus.music);
      src.start(at, 0.2);
      src.stop(at + 0.16);
    };
    const schedule = () => {
      while (next < c.currentTime + 0.3) {
        const i = step % riff.length;
        const f = riff[i];
        if (f) note(f, next, ring.has(i) ? step16 * 1.8 : step16 * 0.55);
        if (i % 4 === 0 || i === 10) kick(next);
        if (i === 4 || i === 12) snare(next);
        next += step16;
        step++;
      }
    };
    schedule();
    this.musicTimer = window.setInterval(schedule, 80);
  }

  /** Boîte à musique de Noël (Vive le vent, domaine public), très mignonne ; jouée jusqu'à cutMusicBox(). */
  musicBox(always = false): void {
    if ((!always && !this.ready) || !this.ctx || this.boxTimer !== null) return;
    const c = this.ctx!;
    this.boxGain = c.createGain();
    this.boxGain.gain.value = 1;
    this.boxGain.connect(this.bus.music);
    const out = this.boxGain;
    this.boxSource = this.musicSample('music_box', out);
    if (this.boxSource) {
      this.boxTimer = -1;
      return;
    }
    // Mi mi mi, mi mi mi, mi sol do ré mi… (une croche = 0,2 s), deux octaves au-dessus pour le timbre de boîte.
    const E = 1318.5, G = 1568, C = 1046.5, D = 1174.7, F = 1396.9;
    const tune: [number, number][] = [
      [E, 1], [E, 1], [E, 2], [E, 1], [E, 1], [E, 2], [E, 1], [G, 1], [C, 1.5], [D, 0.5], [E, 4],
      [F, 1], [F, 1], [F, 1.5], [F, 0.5], [F, 1], [E, 1], [E, 1], [E, 0.5], [E, 0.5], [E, 1], [D, 1], [D, 1], [E, 1], [D, 2], [G, 2],
    ];
    const eighth = 0.2;
    let i = 0;
    let next = c.currentTime + 0.05;
    const pling = (f: number, at: number) => {
      for (const [mult, gain] of [[1, 0.22], [2, 0.06], [3.01, 0.03]] as const) {
        const o = c.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(f * mult, at);
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, at);
        g.gain.exponentialRampToValueAtTime(gain, at + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
        o.connect(g).connect(out);
        o.start(at);
        o.stop(at + 0.95);
      }
    };
    const schedule = () => {
      while (next < c.currentTime + 0.3) {
        const [f, len] = tune[i % tune.length];
        pling(f, next);
        // Petite basse de boîte à musique sur les temps forts.
        if (len >= 2) pling(f / 4, next);
        next += len * eighth;
        i++;
      }
    };
    schedule();
    this.boxTimer = window.setInterval(schedule, 100);
  }

  /** Fondu de sortie de la musique d'ouverture (écran concept), en `seconds` s. */
  fadeMusicBox(seconds: number): void {
    if (!this.boxGain || !this.ctx) return this.cutMusicBox();
    const g = this.boxGain;
    const src = this.boxSource;
    const timer = this.boxTimer;
    this.boxGain = null;
    this.boxSource = null;
    this.boxTimer = null;
    this.ramp(g, 0, seconds);
    window.setTimeout(() => {
      if (timer !== null && timer >= 0) window.clearInterval(timer);
      src?.stop();
      g.disconnect();
    }, seconds * 1000 + 100);
  }

  /** Coupure nette de la boîte à musique (impact du projectile) : silence immédiat. */
  cutMusicBox(): void {
    if (this.boxTimer !== null && this.boxTimer >= 0) window.clearInterval(this.boxTimer);
    this.boxTimer = null;
    this.boxSource?.stop();
    this.boxSource = null;
    if (this.boxGain && this.ctx) {
      this.boxGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.boxGain.gain.setValueAtTime(0, this.ctx.currentTime);
      const g = this.boxGain;
      window.setTimeout(() => g.disconnect(), 1000);
    }
    this.boxGain = null;
  }

  /**
   * Thème d'un héros transformé (Chad géant, sfx.giga_chad_theme, en boucle) : fondu enchaîné avec la musique de
   * combat, qui passe à `under` pendant qu'il joue ; à l'arrêt, le thème s'efface et la musique de combat revient.
   */
  heroTheme(on: boolean, fadeIn = 1.2, fadeOut = 1.8, under = 0.12): void {
    if (!this.ctx) return;
    if (on) {
      if (this.themeSource) return;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      g.connect(this.bus.music);
      const cfg = this.config.sfx.giga_chad_theme;
      const src = this.sample('sfx:giga_chad_theme', g, { loop: true, volume: cfg?.volume ?? 1 });
      if (!src) {
        g.disconnect();
        return;
      }
      this.themeSource = src;
      this.themeFade = g;
      if (this.offline) this.log.push({ t: Math.round(this.ctx.currentTime * 1000) / 1000, kind: 'hero_theme_in' });
      this.ramp(g, 1, fadeIn);
      if (this.musicFade) this.ramp(this.musicFade, under, fadeIn);
      return;
    }
    if (!this.themeSource || !this.themeFade) return;
    if (this.offline) this.log.push({ t: Math.round(this.ctx.currentTime * 1000) / 1000, kind: 'hero_theme_out' });
    this.ramp(this.themeFade, 0, fadeOut);
    this.themeSource.stop(this.ctx.currentTime + fadeOut + 0.05);
    this.themeSource = null;
    this.themeFade = null;
    if (this.musicFade) this.ramp(this.musicFade, 1, fadeOut);
  }

  stopMusic(): void {
    this.themeSource?.stop();
    this.themeSource = null;
    this.themeFade = null;
    this.musicPending = null;
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    this.musicSource?.stop();
    this.musicSource = null;
    this.musicFade = null;
    this.stopVictory();
    this.cutMusicBox();
  }
}

/** Instance partagée par les scènes. */
export const sound = new Sound();
