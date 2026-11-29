// Son du jeu (WebAudio). Chaque son et chaque musique a un emplacement dans audio.manifest.json : un fichier
// déposé dans public/audio/ y remplace le son synthétisé, sinon le synthé joue. Un flux est exposé pour que
// l'enregistrement vidéo embarque le son.
import { audioManifest, type AudioManifest } from './audioManifest';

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
  | 'angry';

/** Écart minimal entre deux sons identiques (ms), pour ne pas saturer pendant la mêlée. */
const GAP: Partial<Record<SoundKind, number>> = { hit: 45, heavy: 80, arrow: 60, whoosh: 90, land: 70, tick: 30, cheer: 600, ooh: 900, wind: 900, hail: 55, angry: 400, transform: 120 };

type MusicSlot = 'combat_chip' | 'combat_metal' | 'music_box' | 'fanfare' | 'drumroll';

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicGain!: GainNode;
  private sfxGain!: GainNode;
  /** Fichiers décodés par emplacement (« sfx:hit », « music:fanfare ») et variante à jouer ensuite. */
  private samples = new Map<string, AudioBuffer[]>();
  private turn = new Map<string, number>();
  private musicSource: AudioBufferSourceNode | null = null;
  private boxSource: AudioBufferSourceNode | null = null;
  private noise!: AudioBuffer;
  private last = new Map<SoundKind, number>();
  private musicTimer: number | null = null;
  /** Boîte à musique de la scénette d'ouverture : sa propre sortie, coupée net à l'impact. */
  private boxGain: GainNode | null = null;
  private boxTimer: number | null = null;
  private distortion: WaveShaperNode | null = null;
  private dest: MediaStreamAudioDestinationNode | null = null;
  /** Décalage de lecture dans le buffer de bruit, pour varier sans hasard. */
  private noiseOffset = 0;
  muted = false;

  private readonly volume: number;

  constructor(private readonly config: AudioManifest = audioManifest) {
    this.volume = config.mix.master;
  }

  /** Crée le contexte (à appeler après un geste de l'utilisateur, sinon il reste suspendu). */
  init(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.config.mix.music;
    this.musicGain.connect(this.master);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = this.config.mix.sfx;
    this.sfxGain.connect(this.master);
    this.dest = this.ctx.createMediaStreamDestination();
    this.master.connect(this.dest);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    // Bruit pseudo-aléatoire fixe : le son ne dépend pas du hasard du navigateur.
    let s = 12345;
    for (let i = 0; i < len; i++) {
      s = (s * 1103515245 + 12345) >>> 0;
      d[i] = (s / 4294967296) * 2 - 1;
    }
    void this.load();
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
          const buffers = await Promise.all(
            files.map(async (f) => {
              try {
                const res = await fetch(root + f);
                if (!res.ok) throw new Error(`${res.status}`);
                return await c.decodeAudioData(await res.arrayBuffer());
              } catch (err) {
                console.warn(`[son] ${f} non chargé, synthé conservé`, err);
                return null;
              }
            }),
          );
          const ok = buffers.filter((b): b is AudioBuffer => !!b);
          if (ok.length) this.samples.set(key, ok);
        }),
    );
  }

  /** Emplacements qui jouent un fichier (pour la régie et le débogage). */
  get loaded(): string[] {
    return [...this.samples.keys()];
  }

  /** Joue le fichier d'un emplacement s'il y en a un ; renvoie la source, ou null pour laisser le synthé. */
  private sample(key: string, out: AudioNode, opts: { loop?: boolean; at?: number; volume?: number } = {}): AudioBufferSourceNode | null {
    const list = this.samples.get(key);
    if (!list || !this.ctx) return null;
    const i = this.turn.get(key) ?? 0;
    this.turn.set(key, i + 1);
    const src = this.ctx.createBufferSource();
    src.buffer = list[i % list.length];
    src.loop = !!opts.loop;
    const g = this.ctx.createGain();
    g.gain.value = opts.volume ?? 1;
    src.connect(g).connect(out);
    src.start(this.ctx.currentTime + (opts.at ?? 0));
    return src;
  }

  private musicSample(slot: MusicSlot, out: AudioNode, at = 0): AudioBufferSourceNode | null {
    const m = this.config.music[slot];
    return m ? this.sample(`music:${slot}`, out, { loop: m.loop, volume: m.volume, at }) : null;
  }

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Piste audio pour l'enregistrement. */
  get track(): MediaStreamTrack | undefined {
    return this.dest?.stream.getAudioTracks()[0];
  }

  toggleMute(): void {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  private tone(type: OscillatorType, from: number, to: number, duration: number, gain: number, at = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(this.sfxGain);
    o.start(t);
    o.stop(t + duration + 0.02);
  }

  private burst(duration: number, gain: number, filter: BiquadFilterType, from: number, to: number, at = 0): void {
    const c = this.ctx!;
    const t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + duration);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(f).connect(g).connect(this.sfxGain);
    this.noiseOffset = (this.noiseOffset + 0.137) % 0.5;
    src.start(t, this.noiseOffset);
    src.stop(t + duration + 0.02);
  }

  play(kind: SoundKind): void {
    if (!this.ready || this.muted) return;
    const now = performance.now();
    const gap = GAP[kind] ?? 0;
    if (now - (this.last.get(kind) ?? -1e9) < gap) return;
    this.last.set(kind, now);
    if (this.sample(`sfx:${kind}`, this.sfxGain, { volume: this.config.sfx[kind]?.volume })) return;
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
    }
  }

  /** Roulement de tambour (attente de la roulette) : coups de caisse claire de plus en plus serrés. */
  drumroll(duration: number): void {
    if (!this.ready || this.muted) return;
    const file = this.musicSample('drumroll', this.sfxGain);
    if (file) {
      file.stop(this.ctx!.currentTime + duration + 0.4);
      return;
    }
    let at = 0;
    let gap = 0.09;
    while (at < duration) {
      this.burst(0.05, 0.16 + (at / duration) * 0.12, 'bandpass', 2200, 1200, at);
      at += gap;
      gap = Math.max(0.035, gap * 0.96);
    }
    this.tone('triangle', 180, 120, 0.4, 0.25, duration);
  }

  /** Fanfare d'intro : quelques notes carrées, façon 16 bits. */
  fanfare(): void {
    if (!this.ready || this.muted) return;
    if (this.musicSample('fanfare', this.sfxGain)) return;
    const notes = [523, 659, 784, 1047, 784, 1047];
    const lengths = [0.12, 0.12, 0.12, 0.3, 0.12, 0.5];
    let at = 0;
    notes.forEach((f, i) => {
      this.tone('square', f, f, lengths[i], 0.14, at);
      this.tone('triangle', f / 2, f / 2, lengths[i], 0.1, at);
      at += lengths[i] + 0.02;
    });
  }

  /**
   * Musique du combat. « chip » : petite boucle basse et arpège, 128 bpm. « metal » : riff de guitare saturée
   * façon Doom (accords de quinte en mi grave étouffés, batterie), lancé pile au dézoom de la scénette d'ouverture.
   */
  startMusic(style: 'chip' | 'metal' = 'chip'): void {
    if (!this.ready || this.musicTimer !== null || this.musicSource) return;
    this.musicSource = this.musicSample(style === 'metal' ? 'combat_metal' : 'combat_chip', this.musicGain);
    if (this.musicSource) return;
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
        o.connect(g).connect(this.musicGain);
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
    ws.connect(tone).connect(level).connect(this.musicGain);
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
      o.connect(g).connect(this.musicGain);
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
      src.connect(f).connect(g).connect(this.musicGain);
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
  musicBox(): void {
    if (!this.ready || this.boxTimer !== null) return;
    const c = this.ctx!;
    this.boxGain = c.createGain();
    this.boxGain.gain.value = 1;
    this.boxGain.connect(this.musicGain);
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

  stopMusic(): void {
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
    this.musicSource?.stop();
    this.musicSource = null;
    this.cutMusicBox();
  }
}

/** Instance partagée par les scènes. */
export const sound = new Sound();
