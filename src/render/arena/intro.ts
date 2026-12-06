// Avant le coup d'envoi : intro classique (titre, héros, pronostic, compte à rebours), ouverture rapide avec
// révélation du vote (reveal.ts), face-à-face des héros (faceoff.ts) et scénette d'ouverture (hook.ts).
import Phaser from 'phaser';
import { Battle } from '../../sim/battle';
import { TEAMS } from '../../sim/battle';
import { battleSetup } from '../scenes/ArenaScene';
import { directionOf } from '../animations';
import { sound } from '../audio';
import { faceoffCenter, faceoffSpan, lineup, planFaceoff, speechBubble } from '../faceoff';
import { castActors, hookTimeline, pickScenette, planLines, PROJECTILES, scenettesFor } from '../hook';
import { manifest } from '../manifest';
import { conceptDay, openAfterConcept, playOpening, type ConceptStar, type OpeningContext } from '../reveal';
import { TEAM_COLORS, textStyle } from '../text';
import { themeId } from '../themes';
import type { ArenaScene } from '../scenes/ArenaScene';
import { SCALE, UI_DEPTH } from './constants';

/** Titre « gnomes contre gobelins », puis « COMBAT ! » (ms). La présentation des héros s'insère entre les deux. */
const TITLE_MS = 1700;
const GO_MS = 900;

/** Petite étoile jaune de dessin animé (7 × 7, contour noir). */
function starCanvas(): HTMLCanvasElement {
  const rows = ['...#...', '..#y#..', '##yyy##', '#yyyyy#', '.#yyy#.', '#y#.#y#', '#.....#'];
  const canvas = document.createElement('canvas');
  canvas.width = 7;
  canvas.height = 7;
  const ctx = canvas.getContext('2d')!;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      ctx.fillStyle = ch === '#' ? '#000000' : '#ffe14a';
      ctx.fillRect(x, y, 1, 1);
    }),
  );
  return canvas;
}

/** Point d'exclamation de dessin animé, jaune au contour noir. */
function exclamationCanvas(): HTMLCanvasElement {
  const rows = ['.###.', '#yyy#', '#yyy#', '#yyy#', '.#y#.', '..#..', '.....', '.###.', '#yyy#', '.###.'];
  const canvas = document.createElement('canvas');
  canvas.width = 5;
  canvas.height = rows.length;
  const ctx = canvas.getContext('2d')!;
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      ctx.fillStyle = ch === '#' ? '#000000' : '#ffe14a';
      ctx.fillRect(x, y, 1, 1);
    }),
  );
  return canvas;
}

export class ArenaIntro {
  /** Face-à-face (ou scénette) en cours : noms des héros à taille d'écran, barres de vie cachées. */
  faceoffOn = false;
  /** Scénette d'ouverture en cours : les unités hors du plan serré sont cachées (seuls deux personnages à l'image). */
  hookHidden = false;
  private faceoffPlayed = false;

  constructor(private readonly s: ArenaScene) {}

  /** Intro choisie par le manifeste (classique, ou ouverture rapide), sauf si le combat démarre tout de suite. */
  play(): void {
    const s = this.s;
    if (manifest.staging.intro === 'classic') this.playClassic();
    else {
      s.time.timeScale = s.tweens.timeScale = s.params.introSlow ? 0.4 : 1;
      if (s.params.teaserDone) openAfterConcept(this.openingContext(), s.params.teaserDone.star);
      else {
        const from = this.teaserStart();
        if (from !== undefined) this.playTeaser(from);
        else this.playOpening();
      }
    }
  }

  /**
   * Hook d'extrait (Clément, 06/12/2026) : début de l'extrait (s de combat), ou undefined s'il ne se joue pas (pas
   * d'écran concept, pas de pouvoir du jour, pouvoir jamais déclenché). L'extrait commence `lead` s avant le
   * déclenchement du pouvoir, trouvé en rejouant le combat sans rendu (il est déterministe).
   */
  private teaserStart(): number | undefined {
    const s = this.s;
    const cfg = manifest.staging.concept.teaser;
    const p = s.battle.power;
    if (!cfg.enabled || !p || !conceptDay(s.params.episode)) return undefined;
    const ability = s.battle.units[p.unit].abilities[p.ability].id;
    const dry = new Battle(s.params.data, battleSetup(s.params));
    while (!dry.result && dry.time < 40) {
      dry.step();
      if (dry.events.some((e) => e.type === 'cast' && e.unit === p.unit && e.ability === ability)) return Math.max(0, dry.time - cfg.lead);
    }
    return undefined;
  }

  /**
   * L'extrait : le combat est avancé sans rendu jusqu'à `from`, joue `ms` avec sa musique (la transformation et son
   * thème), puis un flou très fort monte sous l'écran concept posé en voile, le combat se fige. À la fin de
   * l'attribution, la scène repart du début du combat (openAfterConcept).
   */
  private playTeaser(from: number): void {
    const s = this.s;
    const cfg = manifest.staging.concept.teaser;
    s.announcer.silent = true;
    s.fastForward(from);
    s.board?.setShown(false, 0);
    s.running = true;
    s.show.start(false);
    sound.startMusic(manifest.staging.combatMusic);
    s.atSim(cfg.ms / 1000, () => {
      const blur = s.cameras.main.postFX?.addBlur(2, 2, 2, 0, 0xffffff, 8);
      if (blur) s.tweens.add({ targets: blur, strength: cfg.blur, duration: cfg.blurMs, ease: 'Quad.easeOut' });
      // Le thème et la musique de l'extrait s'effacent ; la boîte à musique de l'écran concept prend le relais.
      sound.heroTheme(false, 0, cfg.blurMs / 1000);
      sound.fadeMusic(0, cfg.blurMs / 1000);
      s.time.delayedCall(cfg.blurMs, () => (s.running = false));
      playOpening({
        ...this.openingContext(),
        teaser: {
          veil: cfg.veil,
          veilMs: cfg.blurMs,
          handoff: (star?: ConceptStar) => {
            s.scene.start('arena', { ...s.params, teaserDone: { star } });
          },
        },
      });
    });
  }

  private playClassic(): void {
    const s = this.s;
    const { width: w, height: h } = s.scale;
    const veil = s.add.rectangle(0, 0, w, h, 0x000000, 0.55).setOrigin(0).setDepth(9950);
    const gnomes = s.add.text(w / 2, h * 0.4, TEAM_COLORS.gnomes.label, textStyle(84, TEAM_COLORS.gnomes.main)).setOrigin(0.5).setDepth(9951);
    const vs = s.add.text(w / 2, h * 0.47, 'contre', textStyle(40)).setOrigin(0.5).setDepth(9951);
    const goblins = s.add.text(w / 2, h * 0.54, TEAM_COLORS.goblins.label, textStyle(84, TEAM_COLORS.goblins.main)).setOrigin(0.5).setDepth(9951);
    const title = [gnomes, vs, goblins];
    if (s.params.episode) {
      title.push(s.add.text(w / 2, h * 0.3, `ÉPISODE ${s.params.episode.number}`, textStyle(44, '#ffe14a')).setOrigin(0.5).setDepth(9951));
    }
    sound.fanfare();
    // Le titre tombe du ciel et rebondit.
    gnomes.y = -200;
    goblins.y = -200;
    vs.setScale(0);
    s.tweens.add({ targets: gnomes, y: h * 0.4, duration: 650, ease: 'Bounce.easeOut' });
    s.tweens.add({ targets: goblins, y: h * 0.54, duration: 650, delay: 180, ease: 'Bounce.easeOut' });
    s.tweens.add({ targets: vs, scale: 1, duration: 300, delay: 650, ease: 'Back.easeOut' });

    const heroesMs = s.battle.units.some((u) => u.hero) && manifest.staging.heroIntro.enabled ? manifest.staging.heroIntro.duration * 1000 : 0;
    const show = manifest.staging.show;
    const pronoMs = show.prono.duration * 1000;
    const countMs = show.countdown ? 3 * 550 : 0;
    const goAt = TITLE_MS + heroesMs + pronoMs + countMs;
    s.time.delayedCall(TITLE_MS + heroesMs, () => {
      s.tweens.add({ targets: title, alpha: 0, duration: 200 });
      this.prono(pronoMs);
    });
    if (countMs) {
      ['3', '2', '1'].forEach((n, i) =>
        s.time.delayedCall(TITLE_MS + heroesMs + pronoMs + i * 550, () => {
          sound.play('beep');
          const t = s.add.text(w / 2, h / 2, n, textStyle(160, '#ffffff')).setOrigin(0.5).setDepth(9952).setScale(2);
          s.tweens.add({ targets: t, scale: 0.9, duration: 260, ease: 'Back.easeOut' });
          s.tweens.add({ targets: t, alpha: 0, delay: 380, duration: 150, onComplete: () => t.destroy() });
        }),
      );
    }
    if (heroesMs) {
      s.time.delayedCall(TITLE_MS, () => {
        s.tweens.add({ targets: title, alpha: 0, duration: 200 });
        this.heroRoster(heroesMs, veil);
      });
    }
    s.time.delayedCall(goAt, () => {
      s.tweens.add({ targets: title, alpha: 0, duration: 200 });
      sound.play('gong');
      sound.startMusic(manifest.staging.combatMusic);
      const go = s.add.text(w / 2, h / 2, 'COMBAT !', textStyle(110, '#ffe14a')).setOrigin(0.5).setDepth(9951).setScale(2.5).setAlpha(0);
      s.tweens.add({ targets: go, scale: 1, alpha: 1, duration: 260, ease: 'Quad.easeOut' });
      s.tweens.add({ targets: [go, veil], alpha: 0, delay: 650, duration: 250, onComplete: () => go.destroy() });
    });
    s.time.delayedCall(goAt + GO_MS, () => {
      title.forEach((t) => t.destroy());
      veil.destroy();
      s.running = true;
      s.show.start();
    });
  }

  /** Ouverture rapide et révélation du vote précédent (src/render/reveal.ts). */
  private playOpening(): void {
    playOpening(this.openingContext());
  }

  /** Ce que l'ouverture (reveal.ts) demande à la scène. */
  private openingContext(): OpeningContext {
    const s = this.s;
    return {
      scene: s,
      data: s.params.data,
      units: s.battle.units,
      episode: s.params.episode,
      uiDepth: UI_DEPTH,
      spriteOf: (i) => s.views[i]?.sprite,
      accessoryOf: (i, visual) => s.overlays.accessoryOf(i, visual),
      focus: (target, hold) => s.director.request('heroDuel', target, s.battle.time, hold),
      frame: (target, zoom) => (target && manifest.staging.camera.triggers.reveal ? s.director.cinema(target, s.battle.time, 60, zoom) : s.director.release(s.battle.time)),
      emperorSays: (text, ms) => s.show.emperorSays(text, ms, 'raise'),
      faceoff: (maxLines, delayMs) => this.startFaceoff(maxLines, delayMs),
      faceoffEnd: () => this.endFaceoff(),
      hook: () => this.startHook(),
      go: () => {
        s.time.timeScale = s.tweens.timeScale = 1;
        s.running = true;
        s.show.start(!this.faceoffPlayed);
        s.kickoff();
      },
    };
  }

  /**
   * Face-à-face d'avant-combat (src/render/faceoff.ts) : héros alignés au centre par leurs décalages d'affichage,
   * caméra cadrée dessus dès la première image, répliques planifiées. Rend la durée des répliques (ms), 0 sans face-à-face.
   */
  private startFaceoff(maxLines: number, delayMs: number): number {
    const s = this.s;
    const cfg = manifest.staging.faceoff;
    const heroes = s.battle.units.filter((u) => u.hero && u.state !== 'dead');
    if (!cfg.enabled || !TEAMS.every((t) => heroes.some((u) => u.team === t))) return 0;
    const lines = planFaceoff(heroes, cfg, maxLines);
    if (!lines.length) return 0;
    const spots = lineup(heroes, s.battle.field, cfg);
    for (const u of heroes) {
      const v = s.views[u.index];
      const spot = spots.get(u.index)!;
      v.offX = spot.x - u.x;
      v.offY = spot.y - u.y;
      // Ils se regardent : les lutins (en bas) vers le haut, les vilains (en haut) vers la caméra.
      if (v.dir !== undefined) v.poseDir = u.team === 'gnomes' ? 4 : 0;
    }
    this.faceoffOn = true;
    this.faceoffPlayed = true;
    const c = faceoffCenter(s.battle.field);
    s.director.snap(() => ({ x: c.x * SCALE, y: c.y * SCALE }), s.battle.time, 3600, cfg.zoom);
    for (const l of lines) {
      s.time.delayedCall(delayMs + l.at, () => {
        const i = l.unit.index;
        const v = s.views[i];
        // Vilains en haut : bulle au-dessus du nom ; lutins en bas : bulle sous les pieds.
        const below = l.unit.team === 'gnomes';
        speechBubble(
          s,
          l.text,
          () => {
            const cam = s.cameras.main;
            const b = s.overlays.bodyRect(i);
            const sx = (v.sprite.x - cam.worldView.x) * cam.zoom;
            return below ? { x: sx, y: (b.bottom - cam.worldView.y) * cam.zoom + 8, below } : { x: sx, y: (b.top - cam.worldView.y) * cam.zoom - 84, below };
          },
          UI_DEPTH + 40,
          l.ms,
        );
        sound.play('beep');
        s.tweens.add({ targets: v, squash: 0.85, duration: 90, yoyo: true, repeat: 1 });
      });
    }
    return faceoffSpan(lines);
  }

  /**
   * Scénette d'ouverture (src/render/hook.ts), ramenée à ≈ 4 s (audit de rétention) : plan serré où les deux personnages
   * prennent plus de la moitié de la largeur, deux répliques enchaînées sans pause, l'ombre du projectile grandit au sol
   * pendant la deuxième, BONK, court silence, dézoom. L'arène, le public, la jauge et le compteur sont déjà en place :
   * seules les unités qui entreraient dans le plan serré attendent le dézoom. Rend les repères, undefined sans scénette.
   */
  private startHook(): { impact: number; dezoom: number; brawl: number; fight: number; title: string; part: string; cry?: string } | undefined {
    const s = this.s;
    const cfg = manifest.staging.hook;
    const scenette = pickScenette(scenettesFor(themeId), s.params.scenette, s.params.episode?.number);
    if (!scenette) return undefined;
    const field = s.battle.field;
    const actors = castActors(scenette, s.battle.units, field);
    if (!actors) return undefined;
    const lines = planLines(scenette, cfg);
    const cry = scenette.cry ?? cfg.cry;
    const tl = hookTimeline(lines, cfg, cry);
    const c = faceoffCenter(field);
    // Les deux personnages face à face au centre, de profil.
    actors.forEach((u, k) => {
      const v = s.views[u.index];
      const side = k === 0 ? -1 : 1;
      v.offX = c.x + side * cfg.spread - u.x;
      v.offY = c.y - u.y;
      if (v.dir !== undefined) v.poseDir = directionOf(-side, 0);
      else v.poseFlip = side > 0;
    });
    this.faceoffOn = true;
    this.hookHidden = true;
    // Seules les unités qui entreraient dans le plan serré attendent le dézoom ; les autres sont déjà à leur poste.
    const halfW = s.scale.width / (2 * cfg.zoom * SCALE) + 6;
    const halfH = s.scale.height / (2 * cfg.zoom * SCALE) + 6;
    const inShot = s.battle.units.filter((u) => u !== actors[0] && u !== actors[1] && Math.abs(u.x - c.x) < halfW && Math.abs(u.y - c.y) < halfH);
    for (const u of inShot) {
      s.views[u.index].sprite.setAlpha(0);
      s.overlays.hide(u.index);
    }
    // Noms des héros hors champ : bornés à l'écran, ils flotteraient dans le plan serré ; ils reviennent au dézoom.
    for (const u of s.battle.units) if (u.hero && !inShot.includes(u)) s.overlays.hide(u.index, true);
    // Cadre un peu au-dessus des pieds : les bulles tiennent au-dessus des têtes.
    s.director.snap(() => ({ x: c.x * SCALE, y: (c.y - 3) * SCALE }), s.battle.time, tl.fight + 1000, cfg.zoom);
    this.snowfall(tl.dezoom + 400);
    sound.musicBox();
    const bubbleAt = (i: number) => () => {
      const cam = s.cameras.main;
      const v = s.views[i];
      const b = s.overlays.bodyRect(i);
      return { x: (v.sprite.x - cam.worldView.x) * cam.zoom, y: (b.top - cam.worldView.y) * cam.zoom - 12, below: false };
    };
    for (const l of lines) {
      s.time.delayedCall(l.at, () => {
        const u = actors[l.by];
        speechBubble(s, l.text, bubbleAt(u.index), UI_DEPTH + 40, l.ms, 40);
        // La boîte à musique baisse le temps de la réplique.
        sound.duck(l.ms);
        s.tweens.add({ targets: s.views[u.index], squash: 0.85, duration: 90, yoyo: true, repeat: 1 });
      });
    }
    // Le projectile tombe en cloche sur la tête de la cible : son ombre grandit au sol pendant la dernière réplique.
    const victim = actors[scenette.gag.target];
    const survivor = actors[1 - scenette.gag.target];
    const vv = s.views[victim.index];
    const last = lines[lines.length - 1];
    const shadowFrom = lines.length > 1 ? last.at : Math.max(0, tl.impact - 1100);
    const shadow = s.add.ellipse(0, 0, 14 * SCALE, 5 * SCALE, 0x000000, 0.35).setDepth(-430).setScale(0.1).setAlpha(0);
    const placeShadow = () => shadow.setPosition(vv.sprite.x, vv.sprite.y + 1 * SCALE);
    placeShadow();
    s.time.delayedCall(shadowFrom, () => {
      shadow.setAlpha(1);
      s.tweens.add({ targets: shadow, scale: 1, duration: Math.max(200, tl.impact - shadowFrom), ease: 'Quad.easeIn', onUpdate: placeShadow });
    });
    s.time.delayedCall(tl.launch, () => {
      const key = `fx_img_${PROJECTILES[scenette.gag.projectile] ?? scenette.gag.projectile}`;
      const half = s.scale.width / (2 * cfg.zoom);
      const head = () => {
        const b = s.overlays.bodyRect(victim.index);
        return { x: vv.sprite.x, y: (b.top + b.bottom) / 2 - 2 * SCALE };
      };
      const h0 = head();
      const from = scenette.gag.from;
      const top = h0.y - s.scale.height / (2 * cfg.zoom) - 20;
      const start = from === 'top' ? { x: h0.x + 6 * SCALE, y: top } : { x: h0.x + (from === 'left' ? -1 : 1) * (half + 24), y: top + 40 };
      const p = s.textures.exists(key) ? s.add.image(start.x, start.y, key).setScale(SCALE * 0.9) : s.add.circle(start.x, start.y, 2.5 * SCALE, 0x1a1a1a).setStrokeStyle(SCALE, 0x000000);
      p.setDepth(UI_DEPTH - 10);
      sound.play('whoosh');
      s.tweens.add({ targets: p, x: h0.x, y: h0.y, angle: 720, duration: cfg.flightMs, ease: 'Quad.easeIn', onComplete: () => p.destroy() });
    });
    s.time.delayedCall(tl.impact, () => {
      // Coupure nette : la boîte à musique s'arrête sur le choc, puis silence.
      sound.cutMusicBox();
      sound.play('bonk');
      s.cameras.main.shake(120, 0.01);
      s.tweens.add({ targets: shadow, alpha: 0, duration: 200, onComplete: () => shadow.destroy() });
      this.hookKnockout(victim.index, scenette.gag.from, cfg.silenceMs);
      // Le survivant sursaute, un « ! » au-dessus de la tête, regarde la caméra, interdit, puis lève les yeux vers le ciel
      // d'où est tombé le charbon (Clément, 01/12/2026).
      const sv = s.views[survivor.index];
      sv.squash = 0.6;
      s.tweens.add({ targets: sv, squash: 1, duration: 260, ease: 'Back.easeOut' });
      const oy = sv.offY;
      s.tweens.addCounter({ from: 0, to: 1, duration: 320, ease: 'Sine.easeInOut', onUpdate: (tw) => (sv.offY = oy - 5 * Math.sin(Math.PI * (tw.getValue() ?? 0))) });
      if (sv.dir !== undefined) sv.poseDir = 0;
      this.surprise(survivor.index, tl.dezoom - tl.impact);
      s.time.delayedCall(420, () => {
        const toward = Math.sign(victim.x + s.views[victim.index].offX - (survivor.x + sv.offX)) || 1;
        if (sv.dir !== undefined) sv.poseDir = directionOf(toward, -1);
        else sv.poseFlip = toward < 0;
      });
    });
    s.time.delayedCall(tl.dezoom, () => {
      s.director.release(s.battle.time);
      sound.play('whoosh');
      sound.startMusic(manifest.staging.combatMusic);
      // Les quelques unités cachées par le plan serré reviennent pendant le dézoom.
      const back: Phaser.GameObjects.GameObject[] = [];
      const auras: Phaser.GameObjects.Image[] = [];
      for (const u of s.battle.units) {
        if (inShot.includes(u)) back.push(s.views[u.index].sprite);
        const aura = s.overlays.revealTargets(u.index, back);
        if (aura) auras.push(aura);
      }
      s.tweens.add({ targets: back, alpha: 1, duration: Math.round(cfg.returnMs * 0.6) });
      for (const aura of auras) s.tweens.add({ targets: aura, alpha: 0.85, duration: Math.round(cfg.returnMs * 0.6) });
      s.time.delayedCall(cfg.returnMs, () => (this.hookHidden = false));
      for (const u of actors) {
        const v = s.views[u.index];
        const ox = v.offX;
        const oy = v.offY;
        // Angle ramené dans [-180, 180] : la victime ne refait pas trois tours en revenant.
        const a0 = ((((v.poseAngle ?? 0) % 360) + 540) % 360) - 180;
        v.poseAngle = a0;
        // Les deux personnages marchent jusqu'à leur poste, tournés vers lui (au lieu de glisser figés).
        if (v.dir !== undefined) v.poseDir = directionOf(-ox, -oy);
        else v.poseFlip = ox > 0;
        v.poseGait = 'walk';
        s.tweens.addCounter({
          from: 0,
          to: 1,
          duration: cfg.returnMs,
          ease: 'Sine.easeInOut',
          onUpdate: (tw) => {
            const k = tw.getValue() ?? 0;
            v.offX = ox * (1 - k);
            v.offY = oy * (1 - k);
            if (v.poseAngle !== undefined) v.poseAngle = a0 * Math.max(0, 1 - 3 * k);
          },
          onComplete: () => {
            v.offX = 0;
            v.offY = 0;
            v.poseDir = undefined;
            v.poseFlip = undefined;
            v.poseAngle = undefined;
            v.poseGait = undefined;
            v.sprite.setVisible(true);
          },
        });
      }
      s.time.delayedCall(cfg.returnMs, () => (this.faceoffOn = false));
    });
    const day = s.params.episode?.round?.day ?? s.params.episode?.number ?? 1;
    return { impact: tl.impact, dezoom: tl.dezoom, brawl: tl.brawl, fight: tl.fight, title: cfg.title, part: cfg.part.replace('{n}', String(day)), cry };
  }

  /**
   * Flocons à l'écran pendant la scénette : la première image bouge déjà (la neige de l'arène ne tombe qu'une fois le
   * combat lancé). Tirage par hachage, identique d'une lecture à l'autre.
   */
  private snowfall(ms: number): void {
    const s = this.s;
    const { width: w, height: h } = s.scale;
    const flakes: Phaser.GameObjects.Rectangle[] = [];
    for (let i = 0; i < 70; i++) {
      const r = (k: number) => {
        let t = Math.imul((i * 7 + k) ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
        t = Math.imul(t ^ (t >>> 13), 0xc2b2ae35) >>> 0;
        return ((t ^ (t >>> 16)) >>> 0) / 4294967296;
      };
      const size = 6 + Math.round(r(1) * 8);
      const x = r(2) * w;
      const y = r(3) * h;
      const f = s.add.rectangle(x, y, size, size, 0xffffff, 0.75 + r(4) * 0.25).setDepth(UI_DEPTH + 30);
      flakes.push(f);
      const fall = 2600 + r(5) * 2200;
      s.tweens.add({ targets: f, y: { from: y, to: y + h * 0.9 }, x: x + (r(6) - 0.5) * 120, duration: fall, repeat: -1 });
    }
    s.time.delayedCall(ms, () => s.tweens.add({ targets: flakes, alpha: 0, duration: 500, onComplete: () => flakes.forEach((f) => f.destroy()) }));
  }

  /** Carton du match décisif (cinquième manche à 2–2), au coup d'envoi. */
  decisiveCard(text: string): void {
    const s = this.s;
    const { width: w } = s.scale;
    // Aplat uni sous le texte (charte), comme les autres cartons du thème.
    const backing = manifest.staging.reveal.textBacking;
    const style = textStyle(96, '#ff8080', backing ? { backgroundColor: backing, padding: { x: 28, y: 14 } } : {});
    const t = s.add.text(w / 2, 760, text, style).setOrigin(0.5).setDepth(UI_DEPTH + 70).setScale(2.4).setAlpha(0).setAngle(-6);
    sound.play('gong');
    s.time.delayedCall(140, () => sound.play('badge_in'));
    s.cameras.main.shake(160, 0.006);
    s.tweens.add({ targets: t, scale: 1, alpha: 1, duration: 260, ease: 'Back.easeOut' });
    s.tweens.add({ targets: t, alpha: 0, scale: 0.9, delay: 1500, duration: 300, onComplete: () => t.destroy() });
  }

  /** « ! » de dessin animé au-dessus de la tête (pixel art, suit le personnage), qui saute puis disparaît après `ms`. */
  private surprise(i: number, ms: number): void {
    const s = this.s;
    const v = s.views[i];
    if (!s.textures.exists('surprise_mark')) s.textures.addCanvas('surprise_mark', exclamationCanvas());
    const mark = s.add.image(v.sprite.x, v.sprite.y, 'surprise_mark').setOrigin(0.5, 1).setScale(SCALE).setDepth(UI_DEPTH - 9);
    const t0 = s.time.now;
    const follow = () => {
      const t = s.time.now - t0;
      // Bond à l'apparition (0,18 s), puis immobile.
      const hop = t < 180 ? Math.sin((Math.PI * t) / 180) * 3 * SCALE : 0;
      const b = s.overlays.bodyRect(i);
      mark.setPosition(v.sprite.x, b.top - 1 * SCALE - hop);
    };
    follow();
    s.events.on('update', follow);
    sound.play('ding');
    s.time.delayedCall(Math.max(400, ms), () => {
      s.events.off('update', follow);
      mark.destroy();
    });
  }

  /** K.O. cartoon du hook : la victime s'envole en vrille hors du cadre, des étoiles tournent autour de sa tête. */
  private hookKnockout(i: number, from: 'left' | 'right' | 'top', silenceMs: number): void {
    const s = this.s;
    const v = s.views[i];
    const away = from === 'left' ? 1 : from === 'right' ? -1 : (v.offX >= 0 ? 1 : -1);
    const ox = v.offX;
    const oy = v.offY;
    const spin = away * 1080;
    s.comic(v.sprite.x / SCALE, (v.sprite.y - v.sprite.displayHeight) / SCALE, 'BONK !', '#ffffff');
    s.tweens.addCounter({
      from: 0,
      to: 1,
      duration: Math.min(900, silenceMs * 0.6),
      ease: 'Quad.easeOut',
      onUpdate: (tw) => {
        const k = tw.getValue() ?? 0;
        v.offX = ox + away * 70 * k;
        v.offY = oy - 110 * k + 40 * k * k;
        v.poseAngle = spin * k;
      },
    });
    // Étoiles de dessin animé autour de la tête.
    if (!s.textures.exists('ko_star')) s.textures.addCanvas('ko_star', starCanvas());
    const stars = [0, 1, 2, 3].map(() => s.add.image(v.sprite.x, v.sprite.y, 'ko_star').setScale(SCALE * 0.75).setDepth(UI_DEPTH - 9));
    const t0 = s.time.now;
    const orbit = () => {
      const t = (s.time.now - t0) / 1000;
      const top = v.sprite.y - v.sprite.displayHeight * 0.6;
      stars.forEach((star, k) => {
        const a = t * 9 + (k * Math.PI) / 2;
        star.setPosition(v.sprite.x + Math.cos(a) * 9 * SCALE, top + Math.sin(a) * 3 * SCALE);
      });
    };
    s.events.on('update', orbit);
    s.time.delayedCall(Math.min(1100, silenceMs * 0.8), () => {
      s.events.off('update', orbit);
      s.tweens.add({ targets: stars, alpha: 0, duration: 150, onComplete: () => stars.forEach((star) => star.destroy()) });
    });
  }

  /** Fin du face-à-face : retour au plan large, les héros bondissent jusqu'à leur poste. */
  private endFaceoff(): void {
    if (!this.faceoffOn) return;
    const s = this.s;
    const cfg = manifest.staging.faceoff;
    s.director.release(s.battle.time);
    sound.play('whoosh');
    for (const u of s.battle.units) {
      const v = s.views[u.index];
      if (!u.hero || (v.offX === 0 && v.offY === 0)) continue;
      const ox = v.offX;
      const oy = v.offY;
      s.tweens.addCounter({
        from: 0,
        to: 1,
        duration: cfg.returnMs,
        ease: 'Sine.easeInOut',
        onUpdate: (tw) => {
          const k = tw.getValue() ?? 0;
          v.offX = ox * (1 - k);
          v.offY = oy * (1 - k) - Math.sin(Math.PI * k) * 14;
        },
        onComplete: () => {
          v.offX = 0;
          v.offY = 0;
          v.poseDir = undefined;
        },
      });
    }
    // Les noms reprennent leur taille de combat une fois le dézoom fini.
    s.time.delayedCall(cfg.returnMs, () => (this.faceoffOn = false));
  }

  /** « Qui va gagner ? Dis-le en commentaire ! » */
  private prono(durationMs: number): void {
    const s = this.s;
    const { width: w, height: h } = s.scale;
    const p = manifest.staging.show.prono;
    const items = [
      s.add.text(w / 2, h * 0.38, p.title, textStyle(64, '#ffe14a')).setOrigin(0.5).setDepth(9951),
      s.add.text(w * 0.27, h * 0.48, TEAM_COLORS.gnomes.label, textStyle(44, TEAM_COLORS.gnomes.main)).setOrigin(0.5).setDepth(9951),
      s.add.text(w / 2, h * 0.48, 'ou', textStyle(32)).setOrigin(0.5).setDepth(9951),
      s.add.text(w * 0.73, h * 0.48, TEAM_COLORS.goblins.label, textStyle(44, TEAM_COLORS.goblins.main)).setOrigin(0.5).setDepth(9951),
      s.add.text(w / 2, h * 0.57, p.subtitle, textStyle(30)).setOrigin(0.5).setDepth(9951),
    ];
    items.forEach((t, i) => {
      t.setScale(0.3).setAlpha(0);
      s.tweens.add({ targets: t, scale: 1, alpha: 1, duration: 240, delay: i * 90, ease: 'Back.easeOut' });
    });
    s.time.delayedCall(durationMs - 200, () => s.tweens.add({ targets: items, alpha: 0, duration: 180, onComplete: () => items.forEach((t) => t.destroy()) }));
  }

  /** Présentation des héros et de leurs upgrades : le public retrouve « ses » personnages. */
  private heroRoster(durationMs: number, veil: Phaser.GameObjects.Rectangle): void {
    const s = this.s;
    const { width: w, height: h } = s.scale;
    // Fond plus sombre le temps du carton : le terrain ne doit pas gêner la lecture.
    s.tweens.add({ targets: veil, fillAlpha: 0.9, duration: 200 });
    const items: Phaser.GameObjects.GameObject[] = [];
    const head = s.add.text(w / 2, h * 0.2, 'LES HÉROS', textStyle(56, '#ffe14a')).setOrigin(0.5).setDepth(9951);
    items.push(head);
    (['gnomes', 'goblins'] as const).forEach((team, col) => {
      const heroes = s.battle.units.filter((u) => u.hero && u.team === team);
      const x = w * (col === 0 ? 0.27 : 0.73);
      items.push(s.add.text(x, h * 0.29, TEAM_COLORS[team].label, textStyle(34, TEAM_COLORS[team].main)).setOrigin(0.5).setDepth(9951));
      heroes.forEach((u, i) => {
        const y = h * 0.36 + i * 230;
        const view = s.views[u.index];
        const portrait = s.add.sprite(x, y + 40, view.sprite.texture.key, 0).setScale(view.baseScale * 1.6).setDepth(9951).setFlipX(team === 'goblins');
        const name = s.add.text(x, y + 110, u.hero!.name.toUpperCase(), textStyle(34, TEAM_COLORS[team].main)).setOrigin(0.5).setDepth(9951);
        const label = s.add.text(x, y + 150, u.hero!.label, textStyle(20)).setOrigin(0.5).setDepth(9951);
        const gear = u.equipment.filter((e) => !e.innate && !e.talent).map((e) => e.short).join(' + ');
        const upgrades = s.add.text(x, y + 182, gear || '—', textStyle(18, gear ? '#ffe14a' : '#a098b0')).setOrigin(0.5).setDepth(9951);
        const group = [portrait, name, label, upgrades];
        group.forEach((o) => o.setAlpha(0));
        s.tweens.add({ targets: group, alpha: 1, duration: 250, delay: 150 + i * 220 + col * 110 });
        items.push(...group);
      });
    });
    s.time.delayedCall(durationMs - 250, () => {
      s.tweens.add({ targets: veil, fillAlpha: 0.55, duration: 220 });
      s.tweens.add({ targets: items, alpha: 0, duration: 220, onComplete: () => items.forEach((o) => o.destroy()) });
    });
  }
}
