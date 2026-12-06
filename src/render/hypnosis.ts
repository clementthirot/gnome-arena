// Rendu de l'hypnose (pouvoir de Triple T) : l'image du jeu ondule et tourbillonne (filtre WebGL sur la caméra du
// jeu, l'interface reste nette), teinte violette qui respire, thème de Triple T en boucle tant que dure le pouvoir.
// Le ralenti lui-même vient de la simulation (positions) ; units.ts ralentit les animations des unités hypnotisées.
import Phaser from 'phaser';
import type { BattleEvent } from '../sim/types';
import { sound } from './audio';

const KEY = 'HypnoFX';

const FRAG = `
precision mediump float;
uniform sampler2D uMainSampler;
uniform float uTime;
uniform float uAmount;
uniform vec2 uResolution;
varying vec2 outTexCoord;
void main() {
  vec2 c = outTexCoord - 0.5;
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 p = vec2(c.x * aspect, c.y);
  float r = length(p);
  // Tourbillon qui va et vient, plus fort au centre.
  float ang = uAmount * 0.4 * sin(uTime * 1.1) * (1.0 - smoothstep(0.0, 0.85, r));
  float s = sin(ang);
  float co = cos(ang);
  p = vec2(co * p.x - s * p.y, s * p.x + co * p.y);
  // Ondulation « sous l'eau » et respiration de l'image.
  p += uAmount * 0.010 * vec2(sin(p.y * 16.0 + uTime * 2.4), sin(p.x * 16.0 + uTime * 2.0));
  p *= 1.0 - uAmount * 0.035 * (0.5 + 0.5 * sin(uTime * 1.6));
  // Bords en miroir : pas de pixels étirés quand l'image tourne.
  vec2 uv = 1.0 - abs(1.0 - abs(vec2(p.x / aspect, p.y) + 0.5));
  // Léger dédoublement des couleurs.
  vec2 off = uAmount * 0.0025 * vec2(cos(uTime * 1.7), sin(uTime * 1.3));
  vec4 col = texture2D(uMainSampler, uv);
  col.r = texture2D(uMainSampler, clamp(uv + off, 0.0, 1.0)).r;
  col.b = texture2D(uMainSampler, clamp(uv - off, 0.0, 1.0)).b;
  // Teinte violette et anneaux d'hypnose qui partent du centre.
  float rings = 0.5 + 0.5 * sin(r * 38.0 - uTime * 5.0);
  vec3 tint = mix(col.rgb, col.rgb * vec3(0.88, 0.72, 1.12) + vec3(0.05, 0.0, 0.09), uAmount * 0.7);
  tint += uAmount * 0.05 * rings * vec3(0.75, 0.35, 1.0);
  float vig = smoothstep(0.35, 0.95, r);
  tint = mix(tint, tint * vec3(0.55, 0.4, 0.7), vig * uAmount * 0.6);
  gl_FragColor = vec4(tint, col.a);
}
`;

class HypnoPipeline extends Phaser.Renderer.WebGL.Pipelines.PostFXPipeline {
  amount = 0;
  clock = 0;
  constructor(game: Phaser.Game) {
    super({ game, name: KEY, fragShader: FRAG });
  }
  onPreRender(): void {
    this.set1f('uTime', this.clock);
    this.set1f('uAmount', this.amount);
    this.set2f('uResolution', this.renderer.width, this.renderer.height);
  }
}

export interface HypnosisHost {
  scene: Phaser.Scene;
  camera: Phaser.Cameras.Scene2D.Camera;
  battleTime: () => number;
  flash: () => void;
}

export class HypnosisFx {
  /** Hypnose affichée : début et fin (temps du combat) ; la fin est connue d'avance, avancée si Triple T tombe. */
  private state: { from: number; until: number; ended: boolean } | null = null;
  private pipeline: HypnoPipeline | null = null;

  constructor(private readonly host: HypnosisHost) {
    host.scene.events.on('update', this.update, this);
    host.scene.events.once('shutdown', () => {
      host.scene.events.off('update', this.update, this);
      this.detach();
    });
  }

  onEvent(e: BattleEvent): void {
    if (e.type !== 'hypnosis') return;
    const now = this.host.battleTime();
    if (e.phase === 'start') {
      this.state = { from: now, until: now + e.duration, ended: false };
      this.attach();
      this.host.flash();
      // Le thème part pile au déclenchement et remplace la musique de combat tant que dure l'hypnose.
      sound.heroTheme(true, 0.25, 1.8, 0, 'hero_theme_triple_t');
    } else if (this.state) {
      this.state.until = Math.min(this.state.until, now);
      this.state.ended = true;
      sound.heroTheme(false);
    }
  }

  private attach(): void {
    const r = this.host.scene.renderer;
    if (!(r instanceof Phaser.Renderer.WebGL.WebGLRenderer)) return;
    if (!r.pipelines.getPostPipeline(KEY)) r.pipelines.addPostPipeline(KEY, HypnoPipeline);
    if (!this.pipeline) {
      this.host.camera.setPostPipeline(KEY);
      const p = this.host.camera.getPostPipeline(KEY);
      this.pipeline = (Array.isArray(p) ? p[0] : p) as HypnoPipeline;
    }
  }

  private detach(): void {
    if (!this.pipeline) return;
    this.host.camera.removePostPipeline(KEY);
    this.pipeline = null;
  }

  private update(): void {
    const s = this.state;
    if (!s) return;
    const t = this.host.battleTime();
    // Monte en 0,6 s, retombe en 0,8 s à la fin.
    const amount = Math.max(0, Math.min(1, (t - s.from) / 0.6, (s.until + 0.8 - t) / 0.8));
    if (this.pipeline) {
      this.pipeline.amount = amount;
      this.pipeline.clock = t - s.from;
    }
    if (t >= s.until + 0.8) {
      if (!s.ended) sound.heroTheme(false);
      this.state = null;
      this.detach();
    }
  }
}
