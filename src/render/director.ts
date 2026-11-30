// Réalisateur : la caméra suit brièvement un héros lors d'un moment spectaculaire, puis revient
// sur l'arène entière. Uniquement visuel : le combat simulé ne change pas.
import type Phaser from 'phaser';
import type { Staging } from './manifest';
import { SAFE } from './safeZone';

type Moment = 'heroDeath' | 'heroDuel' | 'heroCharge' | 'misfire' | 'lastStand' | 'bigImpact';

interface Shot {
  /** Position écran suivie (appelée à chaque image : la cible bouge). */
  target: () => { x: number; y: number };
  /** Fin du plan, en secondes de combat. */
  until: number;
  priority: number;
  /** Zoom propre au plan (ralenti de cinéma), sinon celui du manifeste. */
  zoom?: number;
}

const PRIORITY: Record<Moment, number> = { misfire: 1, heroCharge: 1, bigImpact: 2, heroDuel: 2, heroDeath: 3, lastStand: 4 };
/** Plans de cinéma (ralenti du dernier K.O., plan du vainqueur) : rien ne les interrompt. */
const CINEMA = 5;

export class Director {
  private shot: Shot | null = null;
  private readyAt = 0;
  private x: number;
  private y: number;
  /** Centre de la mêlée pendant une phase calme (recadrage léger), null sinon. Réglé par la scène. */
  drift: () => { x: number; y: number } | null = () => null;

  constructor(
    private readonly cam: Phaser.Cameras.Scene2D.Camera,
    private readonly config: Staging['camera'],
    private readonly width: number,
    private readonly height: number,
    /** Plafond de durée d'un gros plan (s de combat) : un plan rapproché reste un plan court. */
    private readonly maxShot = 1.5,
  ) {
    this.x = width / 2;
    this.y = height / 2;
    // Bornée au monde : au-delà, il n'y a pas de décor (bord noir pendant les zooms).
    cam.setBounds(0, 0, width, height);
  }

  /** Demande un plan rapproché. Ignoré pendant le temps de repos, sauf s'il est plus important que le plan en cours. */
  request(moment: Moment, target: () => { x: number; y: number }, now: number, hold = this.config.hold): void {
    if (!this.config.enabled || !this.config.triggers[moment]) return;
    const priority = PRIORITY[moment];
    if (this.shot && this.shot.priority >= priority) return;
    if (!this.shot && now < this.readyAt && priority < PRIORITY.lastStand) return;
    this.shot = { target, until: now + Math.min(hold, this.maxShot), priority };
  }

  /** Plan imposé (ralenti, vainqueur) : zoom et durée propres, au-dessus de tout autre plan. */
  cinema(target: () => { x: number; y: number }, now: number, hold: number, zoom: number): void {
    if (!this.config.enabled) return;
    this.shot = { target, until: now + hold, priority: CINEMA, zoom };
  }

  /**
   * Zoom de talent caché (brief du 30/11/2026) : toujours tourné, même quand les gros plans ordinaires sont coupés,
   * sauf pendant un plan de cinéma ou un dernier carré. Rend vrai si le plan est pris.
   */
  talent(target: () => { x: number; y: number }, now: number, hold: number, zoom: number): boolean {
    if (this.shot && this.shot.priority >= PRIORITY.lastStand) return false;
    this.shot = { target, until: now + hold, priority: PRIORITY.heroDeath + 0.5, zoom };
    return true;
  }

  /**
   * Contrechamp bref (l'empereur qui tombe dans sa loge) : passe outre le temps de repos et les
   * gros plans ordinaires, jamais un plan de cinéma ni un dernier carré.
   */
  cutaway(target: () => { x: number; y: number }, now: number, hold: number, zoom: number): void {
    if (!this.config.enabled || !this.config.triggers.cutaway || (this.shot && this.shot.priority >= PRIORITY.lastStand)) return;
    this.shot = { target, until: now + hold, priority: PRIORITY.lastStand - 0.5, zoom };
  }

  /**
   * Plan imposé, cadré dès cette image (sans glissement depuis le plan large) : ouverture de la vidéo sur le face-à-face.
   * Ignore `enabled` : c'est un plan de mise en scène, pas un gros plan de réalisateur.
   */
  snap(target: () => { x: number; y: number }, now: number, hold: number, zoom: number): void {
    this.shot = { target, until: now + hold, priority: CINEMA, zoom };
    const t = target();
    this.x = t.x;
    this.y = t.y + (this.height / 2 - SAFE.centerY) / zoom;
    this.cam.setZoom(zoom);
    this.cam.centerOn(this.x, this.y);
  }

  /** Retour immédiat au plan large (fin de combat, cartons). */
  release(now: number): void {
    this.shot = null;
    this.readyAt = now;
  }

  update(now: number): void {
    if (this.shot && now >= this.shot.until) {
      this.shot = null;
      this.readyAt = now + this.config.cooldown;
    }
    const wide = { x: this.width / 2, y: this.height / 2 };
    let zoom = this.shot ? (this.shot.zoom ?? this.config.zoom) : 1;
    let focus = wide;
    let k = this.config.follow;
    if (this.shot) {
      // La cible apparaît au centre de la zone utile (y 860), pas au milieu du canvas (960).
      const t = this.shot.target();
      focus = { x: t.x, y: t.y + (this.height / 2 - SAFE.centerY) / zoom };
    } else {
      // Phase calme : léger zoom vers la mêlée, à mi-chemin du centre (le cadre reste celui de l'arène).
      const d = this.config.drift;
      const m = d.zoom > 1 ? this.drift() : null;
      if (m) {
        zoom = d.zoom;
        focus = { x: (wide.x + m.x) / 2, y: (wide.y + m.y) / 2 };
      }
      k = d.follow;
      // Retour au plan large après un gros plan : à la vitesse habituelle.
      if (Math.abs(this.cam.zoom - zoom) > 0.25) k = this.config.follow;
    }
    this.x += (focus.x - this.x) * k;
    this.y += (focus.y - this.y) * k;
    this.cam.setZoom(this.cam.zoom + (zoom - this.cam.zoom) * k);
    this.cam.centerOn(this.x, this.y);
  }
}
