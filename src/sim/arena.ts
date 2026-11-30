// L'arène elle-même : incidents (tirage, télégraphe, impact), événement final, zone qui se resserre, fin du combat.
import type { ArenaEventDef, TeamId } from '../data/schema';
import type { Battle } from './battle';
import { hypot } from './detmath';
import { runEffects } from './effects';
import type { BattleResult } from './types';

/** Fin lisible : il reste trop peu d'unités pour un incident (les héros finissent le combat). */
export function quietEnd(b: Battle): boolean {
  const q = b.data.battle.events.quietBelow;
  return q > 0 && b.aliveCount() < q;
}

/** Trop d'explosions d'incident déjà en attente : la suivante attend (fin lisible). */
function crowded(b: Battle): boolean {
  const max = b.data.battle.events.maxPending;
  return max > 0 && b.pendingIncidents.length >= max;
}

/** Temps fort (signature, talent, incident, retournement de jauge) : retient l'heure, pour le rythme des incidents. */
export function noteHighlights(b: Battle): void {
  for (const e of b.events) {
    if (e.type === 'special' && (e.talent || b.units[e.unit]?.abilities.find((a) => a.id === e.ability)?.signature)) b.lastHighlightAt = b.time;
  }
}

export function updateIncidents(b: Battle): void {
  const cfg = b.data.battle.events;
  if (cfg.perMinute <= 0 || b.data.events.length === 0) return;
  const interval = 60 / cfg.perMinute;
  if (b.nextIncidentAt < 0) b.nextIncidentAt = cfg.firstAt + b.rng.range(0, interval);
  // Rythme : un temps fort toutes les 8 à 10 s ; sans rien depuis highlightGap, l'incident part tout de suite.
  const due = b.time >= b.nextIncidentAt || (cfg.highlightGap > 0 && b.time >= cfg.firstAt && b.time - b.lastHighlightAt >= cfg.highlightGap);
  if (due && (quietEnd(b) || crowded(b))) {
    // Fin calme ou ciel déjà chargé : on repousse sans tirer au sort (rien ne tombe).
    b.nextIncidentAt = b.time + 1;
    if (quietEnd(b)) b.lastHighlightAt = b.time;
  } else if (due) {
    const eligible = b.data.events.filter((e) => e.enabled && e.from <= b.time && (e.until === undefined || b.time < e.until));
    if (eligible.length > 0) {
      const boost = b.biome.physics.eventWeights;
      const weights = Object.fromEntries(eligible.map((e) => [e.id, e.weight * (boost[e.id] ?? 1)]).filter(([, w]) => (w as number) > 0));
      const picked = b.rng.weighted(weights);
      const def = eligible.find((e) => e.id === picked)!;
      const target = incidentPoint(b, def);
      if (target) {
        const [x, y] = target;
        // Les projectiles d'incident tombent des gradins, du côté le plus proche.
        const f = b.field;
        const fromX = x + b.rng.range(-cfg.launchSpread, cfg.launchSpread);
        const fromY = y < f.y + f.height / 2 ? f.y - cfg.launchDepth : f.y + f.height + cfg.launchDepth;
        // L'ombre reste jusqu'à l'impact, vol du projectile compris.
        const projectile = def.effects.find((e) => e.type === 'projectile');
        const flight = projectile ? Math.max(0.1, hypot(x - fromX, y - fromY) / projectile.speed) : 0;
        b.pendingIncidents.push({ def, x, y, fromX, fromY, at: b.time + def.telegraph });
        b.events.push({ type: 'incident', event: def.id, label: def.label, visual: def.visual, x, y });
        b.lastHighlightAt = b.time;
        if (def.telegraph + flight > 0) {
          b.events.push({ type: 'telegraph', event: def.id, visual: def.visual, x, y, radius: def.telegraphRadius, duration: def.telegraph + flight });
        }
      }
    }
    // Les catastrophes s'intensifient à mesure que l'arène se resserre.
    const { minScale } = b.data.battle.ending;
    const ramp = minScale < 1 ? 1 + ((cfg.endRamp - 1) * (1 - b.zoneScale)) / (1 - minScale) : 1;
    b.nextIncidentAt = b.time + (interval / ramp) * b.rng.range(...cfg.intervalJitter);
  }

  for (let i = b.pendingIncidents.length - 1; i >= 0; i--) {
    const inc = b.pendingIncidents[i];
    if (b.time < inc.at) continue;
    b.pendingIncidents.splice(i, 1);
    runEffects(b, inc.def.effects, { source: null, team: null, x: inc.x, y: inc.y, fromX: inc.fromX, fromY: inc.fromY });
  }
}

export function incidentPoint(b: Battle, def: ArenaEventDef): [number, number] | undefined {
  const alive = b.alive();
  if (alive.length === 0) return undefined;
  const z = b.zone;
  const pick = () => alive[b.rng.int(0, alive.length - 1)];
  switch (def.target) {
    case 'random_unit': {
      const u = pick();
      return [u.x, u.y];
    }
    case 'leading': {
      // Cadeaux du public : visent plutôt le camp qui mène (2 fois sur 3), pour que la pluie ne fige pas le score.
      const sg = b.strength('gnomes');
      const sb = b.strength('goblins');
      const lead = alive.filter((u) => u.team === (sg >= sb ? 'gnomes' : 'goblins'));
      const u = lead.length && b.rng.chance(0.67) ? lead[b.rng.int(0, lead.length - 1)] : pick();
      return [u.x, u.y];
    }
    case 'straggler': {
      // Pluie de cadeaux : de préférence sur ceux qui traînent hors de la zone, sinon n'importe qui.
      const out = alive.filter((u) => u.x < z.x || u.x > z.x + z.width || u.y < z.y || u.y > z.y + z.height);
      const u = out.length && b.rng.chance(0.7) ? out[b.rng.int(0, out.length - 1)] : pick();
      return [u.x, u.y];
    }
    case 'hero': {
      const heroes = alive.filter((u) => u.hero);
      const u = heroes.length ? heroes[b.rng.int(0, heroes.length - 1)] : pick();
      return [u.x, u.y];
    }
    case 'densest': {
      // Quelques candidats tirés au sort, on garde celui qui a le plus de voisins.
      let best = pick();
      let bestCount = -1;
      const { densestCandidates, densestRadius } = b.data.battle.events;
      for (let i = 0; i < densestCandidates; i++) {
        const c = pick();
        let count = 0;
        b.grid.query(c.x, c.y, densestRadius, (o) => {
          if (o.state !== 'dead' && hypot(o.x - c.x, o.y - c.y) <= densestRadius) count++;
        });
        if (count > bestCount) {
          bestCount = count;
          best = c;
        }
      }
      return [best.x, best.y];
    }
    default: {
      const m = b.data.battle.events.pointMargin;
      return [z.x + b.rng.range(m, 1 - m) * z.width, z.y + b.rng.range(m, 1 - m) * z.height];
    }
  }
}

/** Pluie de cadeaux, public qui descend des gradins : un incident de l'événement final à intervalle régulier. */
export function updateFinale(b: Battle): void {
  const f = b.finale;
  if (!b.finaleActive || f.events.length === 0) return;
  if (b.nextFinaleDropAt < 0) b.nextFinaleDropAt = b.data.battle.ending.shrinkStart;
  // Fin lisible : plus de cadeau quand il reste peu d'unités, et jamais plus de maxPending explosions à la fois.
  if (quietEnd(b)) return;
  while (b.time >= b.nextFinaleDropAt && (f.drops === 0 || b.finaleDrops < f.drops) && !crowded(b)) {
    b.finaleDrops++;
    // Cadence qui s'accélère : l'intervalle est divisé par (1 + accel × secondes écoulées depuis le début).
    const elapsed = b.time - b.data.battle.ending.shrinkStart;
    b.nextFinaleDropAt += (f.interval / (1 + f.accel * elapsed)) * b.rng.range(0.7, 1.3);
    const id = f.events[b.rng.int(0, f.events.length - 1)];
    const def = b.data.events.find((e) => e.id === id)!;
    const target = incidentPoint(b, def);
    if (!target) return;
    const [x, y] = target;
    b.pendingIncidents.push({ def, x, y, fromX: x, fromY: y, at: b.time + def.telegraph });
    // L'ombre reste jusqu'à l'explosion : vol depuis le ciel, puis mèche au sol.
    const projectile = def.effects.find((e) => e.type === 'projectile');
    const fuse = projectile?.effects.find((e) => e.type === 'fuse');
    const flight = (projectile ? (projectile.duration ?? 0) : 0) + (fuse ? fuse.delay : 0);
    if (def.telegraph + flight > 0) {
      b.events.push({ type: 'telegraph', event: def.id, visual: def.visual, x, y, radius: def.telegraphRadius, duration: def.telegraph + flight });
    }
  }
}

export function updateZone(b: Battle): void {
  const { shrinkStart, shrinkEnd, minScale } = b.data.battle.ending;
  const k = Math.min(1, Math.max(0, (b.time - shrinkStart) / (shrinkEnd - shrinkStart)));
  b.zoneScale = b.finale.shrink ? 1 - (1 - minScale) * k : 1;
  const f = b.field;
  const w = f.width * b.zoneScale;
  const h = f.height * b.zoneScale;
  b.zone = { x: f.x + (f.width - w) / 2, y: f.y + (f.height - h) / 2, width: w, height: h };
  if (k > 0 && !b.zoneAnnounced) {
    b.zoneAnnounced = true;
    b.events.push({ type: 'finale', finale: b.finale.id });
    if (b.finale.shrink) b.events.push({ type: 'zone', scale: b.zoneScale });
  }
}

export function sampleStrength(b: Battle): void {
  const sample = { t: b.time, gnomes: b.strength('gnomes'), goblins: b.strength('goblins') };
  const prev = b.history.at(-1);
  // Retournement de jauge : le camp en tête change (temps fort pour le rythme des incidents).
  if (prev && Math.sign(prev.gnomes - prev.goblins) * Math.sign(sample.gnomes - sample.goblins) < 0) b.lastHighlightAt = b.time;
  b.history.push(sample);
}

export function checkEnd(b: Battle): void {
  const gnomes = b.aliveCount('gnomes');
  const goblins = b.aliveCount('goblins');
  let winner: TeamId | 'draw' | null = null;
  let reason: BattleResult['reason'] = 'elimination';
  if (gnomes === 0 || goblins === 0) {
    winner = gnomes > 0 ? 'gnomes' : goblins > 0 ? 'goblins' : 'draw';
  } else if (b.time >= b.data.battle.ending.hardCap) {
    reason = 'timeout';
    const sg = b.strength('gnomes');
    const sb = b.strength('goblins');
    winner = sg === sb ? 'draw' : sg > sb ? 'gnomes' : 'goblins';
  }
  if (!winner) return;
  sampleStrength(b);
  b.result = { winner, reason, duration: b.time, survivors: { gnomes, goblins } };
  b.events.push({ type: 'end', winner, reason });
}
