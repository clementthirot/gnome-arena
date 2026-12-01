// Chargement : transforme le manifeste en textures (placeholders générés ou sprite sheets chargées).
import Phaser from 'phaser';
import { asPlaceholder, manifest } from '../manifest';
import { drawPlaceholder } from '../placeholders';
import type { ArenaParams } from './ArenaScene';
import { LOOPING_ANIMS } from '../animations';
import { recolorInPlace } from '../recolor';

/** Version des images, fixée au build (vite.config.ts) ; « dev » hors Vite (tests). */
const ASSET_VERSION = typeof __ASSET_VERSION__ === 'string' ? __ASSET_VERSION__ : 'dev';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('boot');
  }

  /** Clés dont la sheet n'a pas chargé : elles retombent sur leur silhouette de secours. */
  private failed = new Set<string>();

  preload(): void {
    // Anti-cache : chaque fichier chargé porte la version du déploiement (les fichiers de public/ gardent leur nom).
    this.load.on(Phaser.Loader.Events.ADD, (_key: string, _type: string, _loader: unknown, file: Phaser.Loader.File) => {
      if (typeof file.url === 'string' && !file.url.startsWith('data:') && !file.url.includes('?')) file.url += `?v=${ASSET_VERSION}`;
    });
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      console.warn(`[manifest] image introuvable : ${file.url}`);
      this.failed.add(file.key.replace(/^unit_/, ''));
    });
    for (const [key, entry] of Object.entries(manifest.assets)) {
      if (entry.type === 'spritesheet') {
        this.load.spritesheet(`unit_${key}`, entry.url, { frameWidth: entry.frameWidth, frameHeight: entry.frameHeight });
      }
    }
    for (const [key, entry] of Object.entries(manifest.accessories)) {
      if (entry.type === 'image') this.load.image(`acc_img_${key}`, entry.url);
    }
    for (const [key, entry] of Object.entries(manifest.overlays)) {
      if (entry.type === 'image') this.load.image(`ovl_img_${key}`, entry.url);
    }
    // Illustrations PixelLab facultatives (titre, sols, effets) : repli sur le dessin par code.
    if (manifest.art.title) this.load.image('art_title', manifest.art.title);
    for (const [biome, url] of Object.entries(manifest.art.grounds)) this.load.image(`art_ground_${biome}`, url);
    if (manifest.art.trample?.base) this.load.image('art_trample_base', manifest.art.trample.base);
    if (manifest.art.stands) this.load.image('art_stands', manifest.art.stands);
    if (manifest.art.king) this.load.image('art_king', manifest.art.king);
    if (manifest.art.throne) this.load.image('art_throne', manifest.art.throne);
    for (const [key, dj] of [['dj', manifest.art.dj], ['djb', manifest.art.djBottom]] as const) {
      if (!dj) continue;
      this.load.image(`${key}_booth`, dj.booth);
      this.load.spritesheet(`${key}_dance`, dj.dance, { frameWidth: dj.frame, frameHeight: dj.frame });
      this.load.spritesheet(`${key}_hype`, dj.hype, { frameWidth: dj.frame, frameHeight: dj.frame });
    }
    if (manifest.art.discoBall) {
      const db = manifest.art.discoBall;
      this.load.spritesheet('disco_ball', db.url, { frameWidth: db.frame, frameHeight: db.frame });
    }
    if (manifest.art.gloom) {
      const gl = manifest.art.gloom;
      this.load.spritesheet('gloom_small', gl.small, { frameWidth: gl.smallFrame, frameHeight: gl.smallFrame });
      this.load.spritesheet('gloom_big', gl.big, { frameWidth: gl.bigFrame, frameHeight: gl.bigFrame });
    }
    for (const k of ['pattern', 'card', 'plaque', 'crown', 'gift', 'cloud', 'holly', 'bubble', 'curtainPortrait', 'curtainGarland', 'signCry', 'signBrawl'] as const) {
      const url = manifest.art.menu[k];
      if (url) this.load.image(`ui_${k}`, url);
    }
    for (const [key, entry] of Object.entries(manifest.effects)) if (entry.sprite) this.load.image(`fx_img_${key}`, entry.sprite.url);
    manifest.staging.gas.sprites.forEach((url, i) => this.load.image(`gas_puff_${i}`, url));
    manifest.staging.crowd.props.forEach((prop) => this.load.image(`crowd_prop_${prop.url}`, prop.url));
    if (manifest.staging.gas.freeze.sprite) this.load.image('ice_block', manifest.staging.gas.freeze.sprite);
    if (manifest.staging.juice.crater) this.load.image('crater', manifest.staging.juice.crater.url);
    // Cadre de la machine à sous : image facultative, sinon dessiné par slotMachine.ts.
    if (manifest.staging.reveal.slot.url) this.load.image('ui_slot_frame', manifest.staging.reveal.slot.url);
  }

  create(params: ArenaParams): void {
    for (const [key, entry] of Object.entries(manifest.assets)) {
      const texture = `unit_${key}`;
      if (entry.type === 'placeholder') {
        this.textures.addCanvas(texture, drawPlaceholder(entry));
        continue;
      }
      // Une sheet absente peut aussi arriver « chargée » mais illisible (le serveur renvoie une page HTML).
      if (!this.textures.exists(texture)) this.failed.add(key);
      if (this.failed.has(key)) {
        const fallback = asPlaceholder(entry);
        if (fallback) this.textures.addCanvas(texture, drawPlaceholder(fallback));
        continue;
      }
      if (entry.recolor) recolorInPlace(this, texture, entry.recolor);
      // Sheet en 8 directions : une animation par ligne (clé suffixée par l'indice de direction).
      const columns = this.textures.get(texture).source[0].width / entry.frameWidth;
      const rows = entry.directions ? Array.from({ length: entry.directions }, (_, d) => d) : [undefined];
      for (const [name, anim] of Object.entries(entry.animations)) {
        if (!anim) continue;
        // Une image hors de la sheet donnerait une animation vide, qui plante au premier affichage.
        const total = this.textures.get(texture).frameTotal - 1; // sans l'image __BASE
        const lastRow = rows.length - 1;
        if (anim.frames.some((f) => f < 0 || (entry.directions && f >= columns) || f + lastRow * columns >= total)) {
          console.warn(`Animation ${key}.${name} : images hors de la sheet (${columns} colonnes), ignorée.`);
          continue;
        }
        for (const d of rows) {
          this.anims.create({
            key: d === undefined ? `${texture}_${name}` : `${texture}_${name}_${d}`,
            frames: this.anims.generateFrameNumbers(texture, { frames: anim.frames.map((f) => f + (d ?? 0) * columns) }),
            frameRate: anim.fps,
            // Coup de pied, blessure, relevé : une seule fois. En boucle, ils bloquaient l'unité dans le geste
            // (coups de pied en se déplaçant au lieu de courir), car le rendu attend la fin d'un coup avant de relancer la marche.
            repeat: LOOPING_ANIMS.includes(name) ? -1 : 0,
          });
        }
      }
    }
    if (this.textures.exists('disco_ball') && !this.anims.exists('disco_ball'))
      this.anims.create({ key: 'disco_ball', frames: this.anims.generateFrameNumbers('disco_ball'), frameRate: manifest.art.discoBall?.fps ?? 10, repeat: -1 });
    // Nuages du Grunch : boucle de pluie.
    for (const k of ['gloom_small', 'gloom_big']) {
      if (this.textures.exists(k) && !this.anims.exists(k))
        this.anims.create({ key: k, frames: this.anims.generateFrameNumbers(k), frameRate: manifest.art.gloom?.fps ?? 8, repeat: -1 });
    }
    // DJ : danse en boucle, bras levés une fois (les gestes de l'ancien roi).
    for (const key of ['dj', 'djb']) {
      if (!this.textures.exists(`${key}_dance`) || !this.textures.exists(`${key}_hype`)) continue;
      this.anims.create({ key: `${key}_dance`, frames: this.anims.generateFrameNumbers(`${key}_dance`), frameRate: 9, repeat: -1 });
      this.anims.create({ key: `${key}_hype`, frames: this.anims.generateFrameNumbers(`${key}_hype`), frameRate: 12, repeat: 0 });
    }
    this.registry.set('fallbackVisuals', this.failed);
    this.scene.start('arena', params);
  }
}
