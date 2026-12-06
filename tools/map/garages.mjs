#!/usr/bin/env node
/* Places every garage beside or behind the house it serves, and writes the result into the `add_buildings` garage entries of
   tools/map/corrections.json (ENU metres, so they survive moving the plot). Run it, then `npm run map`:

     node tools/map/garages.mjs && npm run map

   Rule (docs/houses.md): a garage's walls are parallel to its house's walls; its front wall stands level with or behind the house's
   middle (so it is set back to the rear half); it is beside the house when there is room, behind it otherwise; the door end is the one
   with the shorter drive to the road (derive.ts chooses it), and a drive must exist. Candidates are scored by the gap to the house, how
   far the drive runs and a small penalty for "behind" and for a door facing along the house. Which garage serves which plot is
   `GARAGES` in src/scene/houses/plots.ts. Nothing here is surveyed: positions stay estimated. */
import fs from 'node:fs';
import scene from '../../src/scene/scene.json' with { type: 'json' };
import { buildInventory } from '../../src/scene/houses/derive.ts';
import { GARAGES } from '../../src/scene/houses/plots.ts';
import { Grid, ccw, inRings, pathLength, ringDistance } from '../../src/scene/houses/geometry.ts';

const FILE = new URL('./corrections.json', import.meta.url);
const SIZE = [5.2, 3.4]; // [depth along the door axis, width]
// the house frames do not depend on garages, so derive them from the scene without any (this keeps the script re-runnable)
const { houses, groups } = buildInventory({ ...scene, buildings: scene.buildings.filter((b) => b.dw) });
const m = scene.meta;
const th = (-m.rotation * Math.PI) / 180;
const kx = 111320 * Math.cos((m.lat * Math.PI) / 180), ky = 110574;
const dE = (m.origin.lon - m.lon) * kx, dN = (m.origin.lat - m.lat) * ky;
const toEnu = ([x, y]) => [x * Math.cos(-th) - y * Math.sin(-th) - dE, x * Math.sin(-th) + y * Math.cos(-th) - dN];

const toScene = ([e, n]) => [(e + dE) * Math.cos(th) - (n + dN) * Math.sin(th), (e + dE) * Math.sin(th) + (n + dN) * Math.cos(th)];

/** Garages put by hand (so re-running the script does not move them): ENU centre, and which way the door faces: 'A' along the house
    front axis, 'B' along the house. Walls stay parallel to the house; the drive is found as usual.
    gp1: the empty space beside the Mulberry Lane lamp, west of plot-04, its position in the first release, door to Mulberry Lane. */
const FIXED = { gp1: { c: [-55.8, -15.0], o: 'B' }, gp3: { c: [-76.3, -34.6], o: 'A' }, gm6: { c: [-46.8, -33.3], o: 'A' },
  // gm7: where it already stood, beside plot-07's north side and set back from the front (plot-07's alone);
  // gp2: beside plot-08's south wall, 0.15 m off it and 4.4 m behind the front wall, as gm7 is, door to the front. The land there is
  //   narrow: tools/map/corrections.json `road_narrowings` pulls Aspen Lane's north kerb up to 2 m south for it (0.25 m of kerb clearance is left,
  //   so its car space is checked with the 0.05 m margin derive.ts uses, not this script's 0.35 m);
  // gm8: gm9's offset mirrored across the plot-14/plot-15 party wall (behind the pair's rear corner, door to the front, drive down the pair's side);
  // gm9: where it already stood, plot-15's alone;
  // gp4: on plot-02's west parking pad, door to Aspen Lane like the pad (plot-02's own garage)
  gm7: { c: [-43.9, -46.4], o: 'A' }, gp2: { c: [-43.68, -62.39], o: 'A', pad: 0.05 }, gm8: { c: [-36.5, -92.5], o: 'A' }, gm9: { c: [-19.9, -90.4], o: 'A' }, gp4: { c: [-75.5, -48.5], o: 'A' },
  // joined double garages on the Apple Tree Lane block (two singles side by side, 3.4 m apart along their width, one shared wall, doors on one
  // side: GARAGE_DOORS in plots.ts). `ang` is the door axis in ENU degrees, the mean of the two owners' house angles, so the pair is exactly parallel
  // (and written to 0.01 m so the walls meet): ga2 + ga3 face east into the block, ga4 + ga6 south.
  ga2: { c: [55.5, -47.5], o: 'A', ang: 170.75 }, ga3: { c: [54.95, -50.86], o: 'A', ang: 170.75 },
  ga4: { c: [52.1, -64.8], o: 'B', ang: 84.07 }, ga6: { c: [55.48, -65.15], o: 'B', ang: 84.07 } };

const rings = (b) => ccw(b.ring.length > 3 && b.ring[0][0] === b.ring.at(-1)[0] && b.ring[0][1] === b.ring.at(-1)[1] ? b.ring.slice(0, -1) : b.ring);
const dwellings = scene.buildings.filter((b) => b.dw);
const grid = new Grid(m.half);
grid.fill(grid.road, scene.roads);
grid.fill(grid.mask, dwellings.map((b) => [rings(b)]));
grid.fill(grid.mask, scene.water ?? []);
grid.fill(grid.mask, scene.lawns.filter((l) => /grass|wood|recreation|basin/.test(l.kind)).map((l) => (Array.isArray(l.r[0][0]) ? l.r : [l.r])));
grid.transform();
const streetPolys = [...scene.roads, ...scene.paths];
const houseRing = new Map(houses.map((h) => [h.id, h.footprint]));
const idOfPlot = (n) => 'plot-' + String(n).padStart(2, '0');

/** The car rectangle at a spot (4.6 x 1.86 m, as journeys.ts) grown by `pad`, as a ring. */
const carRing = (spot, n, pad) => {
  const u = [n[0], n[1]], v = [-n[1], n[0]], hl = 2.3 + pad, hw = 0.93 + pad;
  return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([a, b]) => [spot[0] + u[0] * a + v[0] * b, spot[1] + u[1] * a + v[1] * b]);
};

/** The drive derive.ts would make from a garage door: the shorter route of the two ends. Returns its length and the car's rectangle at
    the door, or null when there is no route or the car would stand on a wall (the spot must be clear of every building by 0.35 m). */
function drive(c, ax, need, pad = 0.35) {
  let best = null;
  for (const n of [ax, [-ax[0], -ax[1]]]) {
    const spot = [c[0] + n[0] * (SIZE[0] / 2 + 2.45), c[1] + n[1] * (SIZE[0] / 2 + 2.45)];
    let route = null;
    for (let back = 2.5; back >= 1.3 && !route; back -= 0.3) {
      const tail = [spot[0] + n[0] * back, spot[1] + n[1] * back];
      for (const clear of [1.5, 1.2, 0.9, 0.6]) if ((route = grid.route(tail, clear))) break;
    }
    if (!route) continue;
    // the drive leaves the door in line with the garage for at least `need` m (3.5, relaxed only when nothing fits) (or reaches the road first), so a car can back out of it
    let straight = 0;
    for (let k = 0; k + 1 < route.length; k++) {
      const dx = route[k + 1][0] - route[k][0], dy = route[k + 1][1] - route[k][1], l = Math.hypot(dx, dy);
      if ((dx * n[0] + dy * n[1]) / (l || 1) < 0.85) break;
      straight += l;
    }
    if (straight < need && pathLength(route) > straight + 0.3) continue;
    if (!best || pathLength(route) < best.len) best = { len: pathLength(route), car: carRing(spot, n, pad) };
  }
  if (!best) return null;
  const [a, , c3] = best.car;
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 4; j++) {
    const p = [a[0] + ((best.car[1][0] - a[0]) * i) / 8 + ((c3[0] - best.car[1][0]) * j) / 4, a[1] + ((best.car[1][1] - a[1]) * i) / 8 + ((c3[1] - best.car[1][1]) * j) / 4];
    const k = grid.at(p[0], p[1]);
    if (k < 0 || grid.road[k] || grid.dist[k] < 0.01) return null;
  }
  return best;
}

const placed = [];
const out = [];
for (const id of Object.keys(GARAGES).sort((a, b) => GARAGES[a][0] - GARAGES[b][0])) {
  const owner = houses.find((h) => h.id === idOfPlot(GARAGES[id][0]));
  const G = groups.find((g) => g.id === owner.group), F = G.frame;
  const W = F.width, D = F.depth, f = F.front, a = F.along;
  const at = (s, d) => [F.origin[0] + a[0] * s - f[0] * d, F.origin[1] + a[1] * s - f[1] * d];
  const own = G.members.map((x) => houseRing.get(houses.find((h) => h.id === x).id));
  let best = null;
  if (FIXED[id]) {
    const c = toScene(FIXED[id].c), v = [c[0] - F.origin[0], c[1] - F.origin[1]], s = v[0] * a[0] + v[1] * a[1], d = -(v[0] * f[0] + v[1] * f[1]);
    const o = FIXED[id].o, [es, ed] = o === 'A' ? [SIZE[1], SIZE[0]] : [SIZE[0], SIZE[1]];
    let ax = o === 'A' ? f : a;
    if (FIXED[id].ang !== undefined) { const t = ((FIXED[id].ang - m.rotation) * Math.PI) / 180; ax = [Math.cos(t), Math.sin(t)]; }   // a pair's shared angle
    const r = drive(c, ax, 0, FIXED[id].pad);
    if (!r) { console.error('fixed garage', id, 'has no drive'); process.exit(1); }
    const pv = [-ax[1], ax[0]], corner = (i, j) => [c[0] + ax[0] * i * SIZE[0] / 2 + pv[0] * j * SIZE[1] / 2, c[1] + ax[1] * i * SIZE[0] / 2 + pv[1] * j * SIZE[1] / 2];
    best = { o, s, d, es, ed, ring: FIXED[id].ang !== undefined ? [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)] : [at(s - es / 2, d - ed / 2), at(s + es / 2, d - ed / 2), at(s + es / 2, d + ed / 2), at(s - es / 2, d + ed / 2)], cost: 0, c, ax, r };
  }
  for (const [need, strict] of [[3.5, true], [3.5, false], [2, true], [2, false], [0, true], [0, false]]) {
  if (best) break;
  const cands = [];
  for (const o of ['A', 'B']) {
    const [es, ed] = o === 'A' ? [SIZE[1], SIZE[0]] : [SIZE[0], SIZE[1]];
    for (let s = -14; s <= W + 14; s += 0.5) for (let d = 0.45 * D + ed / 2; d <= D + 12; d += 0.5) {
      const ok = (() => {
        for (let i = -es / 2 - 1; i <= es / 2 + 1.001; i += 0.45) for (let j = -ed / 2 - 1; j <= ed / 2 + 1.001; j += 0.45) {
          const p = at(s + i, d + j), k = grid.at(p[0], p[1]);
          if (k < 0 || grid.road[k] || grid.dist[k] < 0.1) return false;
          // the garage itself (not the 1 m apron) must also keep off footways
          if (Math.abs(i) <= es / 2 + 0.4 && Math.abs(j) <= ed / 2 + 0.4 && streetPolys.some((r) => inRings(p, r))) return false;
        }
        return true;
      })();
      if (!ok) continue;
      const ring = [at(s - es / 2, d - ed / 2), at(s + es / 2, d - ed / 2), at(s + es / 2, d + ed / 2), at(s - es / 2, d + ed / 2)];
      const gap = Math.min(...own.map((r) => ringDistance(ring, r)));
      const beside = s + es / 2 < -0.2 || s - es / 2 > W + 0.2;
      // beside only at the owner's own end of a pair; behind only within the owner's own width
      if (strict && beside && owner.form === 'semi-left' && s > 0) continue;
      if (strict && beside && owner.form === 'semi-right' && s < W) continue;
      if (strict && !beside && (s < owner.unit.s0 || s > owner.unit.s1)) continue;
      const cost = Math.max(1, gap) + (beside ? 0 : 2) + (o === 'B' ? 1.5 : 0) + 0.15 * Math.abs(d - ed / 2 - 0.5 * D);
      cands.push({ o, s, d, es, ed, ring, cost, c: at(s, d), ax: o === 'A' ? f : a });
    }
  }
  cands.sort((p, q) => p.cost - q.cost);
  for (const c of cands.slice(0, 40)) {
    const r = drive(c.c, c.ax, need);
    if (r == null) continue;
    const total = c.cost + 0.12 * r.len;
    if (!best || total < best.total) best = { ...c, total, r };
  }
  }
  if (!best) { console.error('NO PLACE for', id); process.exit(1); }
  grid.fill(grid.mask, [[best.ring]]);
  grid.fill(grid.mask, [[best.r.car]]);   // the car at the door is as much in the way of the next garage as a wall
  grid.transform();
  placed.push(id);
  const ang = (Math.atan2(best.ax[1], best.ax[0]) * 180) / Math.PI - (-m.rotation);
  const [ce, cn] = toEnu(best.c);
  console.log(id.padEnd(4), owner.id, best.o, best.s < 0 ? 'left ' : best.s > W ? 'right' : 'rear ', 'cost', best.cost.toFixed(2), 'drive', best.r.len.toFixed(1));
  out.push({
    id, type: 'garage', centre: FIXED[id]?.ang !== undefined ? [Math.round(ce * 100) / 100, Math.round(cn * 100) / 100] : [Math.round(ce * 10) / 10, Math.round(cn * 10) / 10], size: SIZE,
    angle: Math.round((((ang % 180) + 180) % 180) * 100) / 100, estimated: true,
    reason: 'Detached garage-size gable roof (aerial: ' + (id[1] === 'p' || id[1] === 'm' ? 'Maple Walk / Mulberry Lane side' : 'rear of the houses') + '), not mapped in OSM. Placed beside or behind ' + owner.id + ' with its walls parallel to the house and its front level with the house\'s rear half (tools/map/garages.mjs); position estimated.',
  });
}

if (process.argv.includes('--dry')) process.exit(0);
// splice the array into corrections.json, keeping any add_buildings entry that is not a garage of ours
const text = fs.readFileSync(FILE, 'utf8');
const start = text.indexOf('"add_buildings"'), open = text.indexOf('[', start);
let depth = 0, end = -1, inStr = false;
for (let i = open; i < text.length; i++) {
  const ch = text[i];
  if (inStr) { if (ch === '\\') i++; else if (ch === '"') inStr = false; continue; }
  if (ch === '"') inStr = true;
  else if (ch === '[') depth++;
  else if (ch === ']' && --depth === 0) { end = i; break; }
}
const old = JSON.parse(text.slice(open, end + 1));
const entries = [...old.filter((e) => !(e.id in GARAGES)), ...out];
const body = JSON.stringify(entries, null, 2).split('\n').map((l, i) => (i ? '  ' + l : l)).join('\n');
fs.writeFileSync(FILE, text.slice(0, open) + body + text.slice(end + 1));
console.log('wrote', out.length, 'garages;', old.length - old.filter((e) => !(e.id in GARAGES)).length, 'replaced');
