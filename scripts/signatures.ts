// Fréquence des signatures des héros sur N seeds : npm run signatures -- --runs 50 [--heroes carl,triple_t,…]
// Compte, par héros, les signatures lancées, celles qui ont abouti et leur effet (victimes, transformés, avalés).
import { loadGameData } from '../src/data';
import { Battle } from '../src/sim';
import noel from '../src/render/themes/noel.json';

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const data = loadGameData();
const runs = Number(arg('runs', '50'));
const ids = arg('heroes', noel.heroes.join(',')).split(',');
const heroes = ids.map((id) => data.heroes.find((h) => h.id === id)!);
type Row = { started: number; cast: number; victims: number; first: number[]; uptime: number; dmg: number; kills: number; alive: number };
const rows = new Map<string, Row>();
const row = (name: string) => rows.get(name) ?? (rows.set(name, { started: 0, cast: 0, victims: 0, first: [], uptime: 0, dmg: 0, kills: 0, alive: 0 }), rows.get(name)!);
let duration = 0;
for (let seed = 1; seed <= runs; seed++) {
  const b = new Battle(data, { seed, heroes, biome: 'noel' });
  const seen = new Set<string>();
  while (!b.result) {
    b.step();
    for (const e of b.events) {
      if (e.type === 'special' || e.type === 'transform' || e.type === 'swallow' || e.type === 'buff' || e.type === 'roll') {
        const owner = e.type === 'transform' ? undefined : e.type === 'swallow' ? b.units[e.by] : b.units[e.unit];
        if (e.type === 'transform') {
          row('nuages (transformés)').victims++;
          continue;
        }
        if (!owner?.hero) continue;
        const r = row(owner.hero.name);
        if (e.type === 'special') {
          r.started++;
          if (!e.windup) r.cast++;
          if (!seen.has(owner.hero.name)) {
            seen.add(owner.hero.name);
            r.first.push(b.time);
          }
        } else if (e.type === 'swallow') r.victims++;
        else if (e.type === 'roll' && e.phase === 'end') r.victims += e.hits;
      }
      if (e.type === 'cast') {
        const u = b.units[e.unit];
        if (u.hero) row(u.hero.name).cast++;
      }
    }
  }
  duration += b.result.duration;
  for (const u of b.units) {
    if (!u.hero) continue;
    const r = row(u.hero.name);
    r.dmg += u.damageDealt;
    r.kills += u.kills;
    r.alive += u.state === 'dead' ? b.result.duration : b.result.duration;
    if (u.state === 'dead') r.uptime += u.deathTime;
    else r.uptime += b.result.duration;
  }
}
console.log(`${runs} combats, durée moyenne ${(duration / runs).toFixed(1)} s`);
for (const [name, r] of rows) {
  const first = r.first.length ? (r.first.reduce((a, b) => a + b, 0) / r.first.length).toFixed(1) : '-';
  console.log(`${name.padEnd(24)} lancées ${(r.started / runs).toFixed(2)}/combat · abouties ${(r.cast / runs).toFixed(2)} · victimes ${(r.victims / runs).toFixed(2)} · 1re à ${first} s (${r.first.length}/${runs} combats) · dégâts ${(r.dmg / runs).toFixed(0)} · K.O. ${(r.kills / runs).toFixed(1)} · en vie ${(r.uptime / runs).toFixed(0)} s`);
}
