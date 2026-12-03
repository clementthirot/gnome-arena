// Retournements de situation (brief de Clément du 01/12/2026) : 0 à 3 par combat, tirés de la seed.
//
// Le plan (nombre, heure, levier) est tiré au départ sur un générateur à part (comme la finale) : le combat est identique
// à un combat sans retournement jusqu'au premier. Chaque retournement profite au camp mené au moment de son annonce :
//   - incident : un incident d'arène (chute de roche, météore) tombe sur le camp en tête ; son ombre au sol l'annonce ;
//   - renfort : des supporters du camp mené sautent dans l'arène `warn` s après l'annonce ;
//   - rage : le camp mené frappe plus fort pendant quelques secondes (halo rouge au rendu).
// Un retournement qui tombe dans une fin trop calme (peu de combattants) ou après la fin est sauté, et n'est pas compté.
import type { ArenaEventDef, TeamId } from '../data/schema';
import { launchIncidentAt } from './arena';
import { hypot } from './detmath';
import type { Battle } from './battle';
import { hashSeed, Rng } from './rng';
import { spawnReinforcements } from './spawn';
import type { TwistLever, TwistRecord } from './types';

export interface PlannedTwist {
  /** Heure de l'effet (s). */
  at: number;
  lever: TwistLever;
  /** Camp mené, fixé à l'annonce. */
  team?: TeamId;
  state: 'planned' | 'warned' | 'done' | 'skipped';
}

/** Plan des retournements d'un combat : même seed, même plan. */
export function planTwists(b: Battle, seed: string | number): PlannedTwist[] {
  const cfg = b.data.battle.twists;
  const rng = new Rng((hashSeed(seed) ^ 0x7e1a5c3b) >>> 0);
  const count = Number(rng.weighted({ '0': cfg.count[0], '1': cfg.count[1], '2': cfg.count[2], '3': cfg.count[3] }));
  const levers = Object.fromEntries(Object.entries(cfg.levers).filter(([, w]) => w > 0)) as Record<TwistLever, number>;
  if (!count || !Object.keys(levers).length) return [];
  const [from, to] = cfg.window;
  const slice = (to - from) / count;
  const out: PlannedTwist[] = [];
  for (let i = 0; i < count; i++) {
    // Un par tranche, loin des bords de la tranche : deux retournements ne se chevauchent pas.
    const at = from + slice * i + slice * rng.range(0.2, 0.8);
    let lever = rng.weighted(levers);
    // Pas deux fois le même levier d'affilée quand on peut l'éviter.
    if (out.length && out[out.length - 1].lever === lever && Object.keys(levers).length > 1) lever = rng.weighted(levers);
    out.push({ at, lever, state: 'planned' });
  }
  return out;
}

/** Camp mené (force restante la plus basse) ; undefined à égalité parfaite. */
function trailing(b: Battle): TeamId | undefined {
  const sg = b.strength('gnomes');
  const sb = b.strength('goblins');
  if (sg === sb) return undefined;
  return sg < sb ? 'gnomes' : 'goblins';
}

const other = (t: TeamId): TeamId => (t === 'gnomes' ? 'goblins' : 'gnomes');

export function updateTwists(b: Battle): void {
  const cfg = b.data.battle.twists;
  b.twistPlan.forEach((tw, index) => {
    if (tw.state === 'done' || tw.state === 'skipped') return;
    if (tw.state === 'planned' && b.time >= tw.at - cfg.warn) {
      const team = trailing(b);
      if (!team || b.aliveCount() < cfg.minAlive || b.finaleActive) {
        tw.state = 'skipped';
        return;
      }
      tw.team = team;
      tw.state = 'warned';
      if (tw.lever === 'incident') {
        // L'ombre de l'incident est l'annonce : il part tout de suite, sur le camp en tête.
        const event = launchOnLeader(b, other(team));
        if (!event) {
          tw.state = 'skipped';
          return;
        }
        finish(b, tw, index, event);
        return;
      }
      b.events.push({ type: 'twist', phase: 'warn', lever: tw.lever, team, index });
      b.lastHighlightAt = b.time;
      return;
    }
    if (tw.state === 'warned' && b.time >= tw.at) {
      const team = tw.team!;
      if (tw.lever === 'reinforcement') {
        const r = cfg.reinforcement;
        const f = b.field;
        spawnReinforcements(b, { type: 'spawn', units: r.units, count: r.count, team, jump: r.jump, from: 'stands', spread: 60, area: 'around', height: 170, stagger: 0 }, { source: null, team: null, x: f.x + f.width / 2, y: f.y + f.height / 2, fromX: f.x + f.width / 2, fromY: f.y + f.height / 2 });
      } else {
        b.rage = { team, until: b.time + cfg.rage.duration, bonus: cfg.rage.bonus };
      }
      finish(b, tw, index);
    }
  });
}

function finish(b: Battle, tw: PlannedTwist, index: number, event?: string): void {
  tw.state = 'done';
  b.events.push({ type: 'twist', phase: 'go', lever: tw.lever, team: tw.team!, index, ...(event ? { event } : {}) });
  b.lastHighlightAt = b.time;
  b.twists.push({ t: Math.round(b.time * 10) / 10, lever: tw.lever, team: tw.team! });
}

/** Lance un incident du levier sur le camp en tête : point sur la plus grosse grappe de ses unités. */
function launchOnLeader(b: Battle, leader: TeamId): string | undefined {
  const cfg = b.data.battle.twists;
  const defs = cfg.incidents.map((id) => b.data.events.find((e) => e.id === id)).filter((e): e is ArenaEventDef => !!e);
  const units = b.alive(leader);
  if (!defs.length || !units.length) return undefined;
  const def = defs[b.rng.int(0, defs.length - 1)];
  // Quelques candidats du camp en tête, celui qui a le plus d'alliés autour (là où ça fait mal).
  let best = units[0];
  let bestCount = -1;
  for (let i = 0; i < 6; i++) {
    const c = units[b.rng.int(0, units.length - 1)];
    let n = 0;
    for (const u of units) if (hypot(u.x - c.x, u.y - c.y) <= 24) n++;
    if (n > bestCount) {
      bestCount = n;
      best = c;
    }
  }
  launchIncidentAt(b, def, best.x, best.y, true);
  return def.id;
}

export type { TwistRecord };
