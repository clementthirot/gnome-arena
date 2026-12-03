// Réactions visuelles de l'arène à chaque événement du combat : une entrée par type d'événement.
// Le son est à part (events.ts, EVENT_SOUNDS) ; les modules spécialisés (show, signatures, upgradeFx)
// reçoivent aussi chaque événement, voir ArenaScene.handleEvents. Mode d'emploi : docs/rendu.md.
import { opposingTeam } from '../../sim/battle';
import { Bricks, directionOf, type BrickContext } from '../animations';
import { PRIORITY } from '../announcer';
import { drawAccessory } from '../placeholders';
import { effectVisual, manifest } from '../manifest';
import { rand } from '../random';
import { TEAM_COLORS } from '../text';
import type { ArenaScene } from '../scenes/ArenaScene';
import { hex, SCALE } from './constants';
import type { EventHandlers } from './events';

/** Nom d'un incident sans le point d'exclamation, pour « CHUTE DE ROCHE SUR LES LUTINS ! ». */
function incidentName(s: ArenaScene, id: string | undefined): string {
  const def = s.battle.data.events.find((d) => d.id === id);
  return (def?.label ?? '').replace(/\s*!+\s*$/, '').toUpperCase();
}

export function arenaEventFx(s: ArenaScene): EventHandlers {
  const gore = manifest.staging.gore;
  const ctx: BrickContext = {
    scene: s,
    particles: s.particles,
    scale: SCALE,
    gore: gore.enabled ? { color: hex(gore.color), dark: hex(gore.dark), drops: gore.dropsPerHit } : null,
  };
  const units = () => s.battle.units;
  const view = (i: number) => s.views[i];
  /** Les deux tribunes exultent (part des supporters de chaque camp). */
  const cheerBoth = (share: number) => {
    s.crowd.cheer('gnomes', share);
    s.crowd.cheer('goblins', share);
  };

  return {
    attack: (e) => {
      const u = units()[e.unit];
      const t = units()[e.target];
      const d = Math.hypot(t.x - u.x, t.y - u.y) || 1;
      const v = view(e.unit);
      // Le coup part vers la cible, quelle que soit la direction de marche.
      if (v.dir !== undefined) v.dir = directionOf(t.x - u.x, t.y - u.y);
      if (e.kind === 'melee') {
        const windup = e.windup ?? 0;
        s.unitAnim.playStrike(v, e.move === 'kick' ? 'kick' : 'attack', windup);
        // La fente part avec le coup, au moment où il touche.
        const lunge = () => v.sprite.active && Bricks.attack(ctx, v, (t.x - u.x) / d, (t.y - u.y) / d, manifest.staging.juice.impact.lunge);
        if (windup > 0) s.time.delayedCall((windup * 1000) / s.unitAnim.simRate(), lunge);
        else lunge();
      } else {
        // Geste de lancer si la sheet en a un ; sinon, un skin en 8 directions ne joue pas un coup de poing à distance.
        if (!s.unitAnim.playThrow(v) && v.dir === undefined) s.unitAnim.playOnce(v, 'attack');
        Bricks.shoot(ctx, v, (t.x - u.x) / d, (t.y - u.y) / d);
      }
    },

    hit: (e) => {
      const u = units()[e.unit];
      if (e.knockback > 100) s.juice.debris(u.x, u.y, 3);
      if (e.damage > 8) s.topHud.kick = Math.min(1, s.topHud.kick + 0.5);
      const heavy = e.knockback > 100 || e.damage > 8;
      Bricks.hurt(ctx, view(e.unit), u.x, u.y - u.radius, e.knockback > 100);
      // Impact : étoile au point de contact (côté frappeur), étincelles dans le sens du coup, recul ; gros coup :
      // micro arrêt sur image et secousse légère, espacés (staging.juice.impact).
      const src = e.source >= 0 && e.source !== e.unit ? units()[e.source] : undefined;
      const dx = src ? u.x - src.x : 0;
      const dy = src ? u.y - src.y : 0;
      const dl = Math.hypot(dx, dy) || 1;
      const impact = manifest.staging.juice.impact;
      if (u.z <= 0 || heavy) Bricks.strike(ctx, view(e.unit), u.x - (dx / dl) * u.radius * 0.6, u.y - u.radius - (dy / dl) * u.radius * 0.4, dx / dl, dy / dl, heavy, impact);
      if (heavy) s.cinema.heavyHit();
      // Petit « AÏE ! » sur les coups qui font reculer, espacé (staging.comic).
      const words = manifest.staging.comic;
      if (e.knockback > words.hurtKnockback && s.battle.time >= s.nextSplashAt) {
        s.nextSplashAt = s.battle.time + words.gapMs / 1000;
        s.comic(u.x, u.y - u.radius * 2, words.hurtWords[Math.floor(rand() * words.hurtWords.length)], words.hurtColor);
      }
      if (u.state !== 'dead' && u.z <= 0) s.unitAnim.playReaction(view(e.unit), 'hurt');
    },

    impact: (e) => {
      Bricks.impact(ctx, view(e.unit), e.x, e.y);
      if (units()[e.unit].hero) {
        s.cinema.hitStop();
        const sp = view(e.unit).sprite;
        s.director.request('heroCharge', () => sp, s.battle.time);
      }
    },

    miss: (e) => {
      const shooter = units()[e.source];
      if (!s.crowd.strayShot(e.x, e.y, shooter) && shooter) s.juice.shotDebris(e.x, e.y, e.x - shooter.x, e.y - shooter.y, shooter.team === 'gnomes' ? 'gnomes' : 'goblins');
    },

    charge: (e) => {
      // Anticipation : le chargeur se ramasse avant de bondir.
      view(e.unit).squash = 0.7;
      s.tweens.add({ targets: view(e.unit), squash: 1, duration: 200, ease: 'Back.easeOut' });
    },

    panic: (e) => Bricks.panic(ctx, view(e.unit)),

    death: (e) => {
      const u = units()[e.unit];
      const v = view(e.unit);
      s.finale.onDeath(u, v);
      v.sprite.setDepth(-400 + u.y * 0.01);
      v.sprite.anims.stop();
      s.unitAnim.playOnce(v, 'death');
      Bricks.death(ctx, v, u.x, u.y, !!u.hero, u.z > 0);
      if (u.z <= 0) s.juice.puddle(u.x, u.y, u.radius, !!u.hero);
      s.juice.debris(u.x, u.y, u.hero ? 8 : 4);
      s.juice.dropItem(u, u.x, u.y);
      s.crowd.cheer(opposingTeam(u.team), u.hero ? 1 : 0.15);
      if (u.hero) s.heroDown(u, e.killer);
    },

    gag: (e) => {
      const u = units()[e.unit];
      if (e.kind === 'headClash') {
        s.comic(e.x, e.y, 'BONK !', '#ffffff');
        s.cameras.main.shake(140, 0.006);
        s.cinema.hitStop();
      } else if (e.kind === 'dance') s.popup(u, '♪ ♫', '#ffe14a');
      else if (e.kind === 'danceInterrupted') s.popup(u, '!?', '#ff8080');
      else if (e.kind === 'weaponLost') {
        s.popup(u, '?!', '#ffffff');
        // L'arme s'envole en tournoyant jusqu'à son point de chute.
        if (!s.textures.exists('lost_weapon')) s.textures.addCanvas('lost_weapon', drawAccessory('sword', '#d8dce8', '#8a5a2b'));
        const sp = view(e.unit).sprite;
        const img = s.add.image(sp.x, sp.y - 10, 'lost_weapon').setScale(SCALE * 0.8).setDepth(9600);
        s.tweens.add({ targets: img, x: e.x * SCALE, duration: 450 });
        s.tweens.add({ targets: img, y: [sp.y - 60, e.y * SCALE], angle: 540, duration: 450, ease: 'Sine.easeIn', onComplete: () => img.setDepth(-413) });
        s.lostWeapons.get(e.unit)?.destroy();
        s.lostWeapons.set(e.unit, img);
      } else if (e.kind === 'weaponFound') {
        s.lostWeapons.get(e.unit)?.destroy();
        s.lostWeapons.delete(e.unit);
        s.popup(u, '!', '#ffffff');
      } else if (e.kind === 'bowled') s.juice.debris(e.x, e.y, 2);
    },

    beamCharge: (e) => s.fxLayer.beamCharge(e.visual, e.segments, e.width, e.duration),

    bounce: (e) => Bricks.bounce(ctx, view(e.unit), e.x, e.y, e.impact),

    spawn: (e) => s.addReinforcement(units()[e.unit]),

    launch: (e) => {
      const v = view(e.unit);
      v.squash = 1.35;
      s.tweens.add({ targets: v, squash: 1, duration: 260, ease: 'Quad.easeOut' });
      // Vrille en vol : plus rapide pour un K.O.
      v.spin = (rand() < 0.5 ? -1 : 1) * (units()[e.unit].state === 'dead' ? 900 : 480);
    },

    land: (e) => {
      const splash = manifest.staging.koSplash;
      // Onomatopée réservée aux vraies grosses chutes, et pas plus d'une à la fois.
      // Temps de combat (pas l'horloge de la scène) : le tirage du mot ne dépend pas du framerate.
      const loud = e.dead && e.impact >= splash.minImpact && s.battle.time >= s.nextSplashAt;
      if (loud) s.nextSplashAt = s.battle.time + Math.max(splash.gapMs, manifest.staging.comic.gapMs) / 1000;
      const word = loud ? { text: splash.words[Math.floor(rand() * splash.words.length)], color: splash.color } : undefined;
      Bricks.land(ctx, view(e.unit), e.x, e.y, e.impact, word);
      if (!e.dead) s.unitAnim.playReaction(view(e.unit), 'getup');
      if (e.dead) {
        const u = units()[e.unit];
        s.juice.puddle(e.x, e.y, u.radius, !!u.hero);
        // Le corps retourne au sol, sous les vivants.
        view(e.unit).sprite.setDepth(-400 + e.y * 0.01);
        s.crowd.cheer(opposingTeam(u.team), 0.25);
      }
    },

    finale: (e) => {
      // L'événement final s'annonce : tempête, pluie de cadeaux ou public qui descend dans l'arène.
      const fin = manifest.staging.finale;
      // Priorité d'un K.O. de héros : ni un héros en feu ni un incident ne la chassent avant la fin de son temps.
      const P = PRIORITY.heroDown;
      if (e.finale === 'blizzard') s.banner(manifest.staging.gas.banner, manifest.staging.gas.accent, 2500, P);
      else if (e.finale === 'gifts') s.banner(fin.gifts.banner, fin.gifts.color, 2500, P);
      else {
        s.banner(fin.invasion.banner, fin.invasion.color, 2500, P);
        s.finale.startInvasion();
      }
      cheerBoth(0.6);
    },

    special: (e) => {
      const u = units()[e.unit];
      const eq = u.abilities.find((x) => x.id === e.ability);
      if (e.misfire) {
        s.popup(u, 'OUPS !', '#ff8080');
        const sp = view(e.unit).sprite;
        s.director.request('misfire', () => sp, s.battle.time);
      }
      // Sorts et capacités : plus d'annonce dans le bandeau (seuls incidents d'arène et K.O., Clément 01/12/2026).
      // Coup spécial au contact (batte de Triple T) : le héros frappe avec son animation de coup.
      const first = eq?.special?.effects[0];
      if (!e.misfire && first?.type === 'damage' && first.radius === 0) s.unitAnim.playStrike(view(e.unit), 'attack', 0);
    },

    effect: (e) => {
      const look = effectVisual(e.visual);
      s.fxLayer.effect(e.visual, e.x, e.y, e.radius);
      s.juice.crater(e.x, e.y, e.visual);
      if (look.word) s.effectWord(e.x, e.y - e.radius * 0.6, look.word);
      if (e.source >= 0 && look.spinSource) view(e.source).whirlUntil = s.time.now + look.duration * 1000;
      s.crowd.hitStands(e.x, e.y, e.radius + 6, e.radius >= 12);
      if (e.radius >= manifest.staging.easterEggs.emperorFall.minRadius) s.emperorFall();
      if (e.radius >= manifest.staging.camera.bigImpactRadius) {
        s.cameras.main.shake(320, 0.014);
        s.cameras.main.flash(140, 255, 236, 200);
        s.cinema.hitStop();
        cheerBoth(0.6);
        const at = { x: e.x * SCALE, y: e.y * SCALE };
        s.director.request('bigImpact', () => at, s.battle.time);
      } else if (e.radius >= 12) s.cameras.main.shake(90, 0.003);
    },

    beam: (e) => {
      s.fxLayer.beam(e.visual, e.fromX, e.fromY, e.toX, e.toY, e.width);
      // Le rayon finit dans le muret : les spectateurs juste derrière trinquent.
      if (e.width) s.crowd.hitStands(e.toX, e.toY, 16);
      if (e.width) s.cameras.main.shake(120, 0.004);
    },

    fuse: (e) => s.fxLayer.fuse(e.visual, e.x, e.y, e.duration),

    obstacle: (e) => s.obstacles.event(e),

    telegraph: (e) => s.fxLayer.telegraph(e.visual, e.x, e.y, e.radius, e.duration),

    incident: (e) => {
      // La tomate du public n'est plus annoncée (demande de Clément du 30/11/2026) : le jet suffit.
      // Un incident de retournement est annoncé par l'événement twist (avec le camp visé).
      if (e.event !== 'tomato' && !e.twist) s.toast(e.label, PRIORITY.incident);
      cheerBoth(0.3);
    },

    twist: (e) => {
      // Retournement de situation : bandeau en deux temps (annonce puis effet), cri dans les gradins du camp mené.
      const cfg = manifest.staging.twists;
      const foe = opposingTeam(e.team);
      const label = (t: string) =>
        t.replace('{team}', TEAM_COLORS[e.team].label).replace('{foe}', TEAM_COLORS[foe].label).replace('{event}', incidentName(s, e.event));
      const color = TEAM_COLORS[e.team].main;
      const f = s.battle.field;
      // Bandeau réservé aux événements d'arène et aux K.O. (Clément, 01/12/2026) : incident, renfort et rage y passent
      // à l'effet ; l'annonce reste le cri du public.
      if (e.phase === 'warn' && e.lever !== 'incident') {
        s.comic(f.x + f.width / 2, e.team === 'gnomes' ? f.y + f.height + 18 : f.y - 6, cfg.shout[e.lever], color);
        s.crowd.cheer(e.team, 0.8);
      } else if (e.phase === 'go') {
        s.banner(label(cfg.go[e.lever]), color, 1800, PRIORITY.twist);
        s.crowd.cheer(e.team, 1);
        if (e.lever === 'rage') s.cameras.main.shake(160, 0.004);
      }
    },

    end: () => s.finish(),
  };
}
