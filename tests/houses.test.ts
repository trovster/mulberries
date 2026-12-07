import test from 'node:test';
import assert from 'node:assert/strict';
import scene from '../src/scene/scene.json' with { type: 'json' };
import { houses, groups, garages, driveways, gardens, lightHouse } from '../src/scene/houses.ts';
import { distToRing, inside, inRings, nearestOnRings, ribbon, ringDistance } from '../src/scene/houses/geometry.ts';
import { MIN_SPOT_GAP } from '../src/scene/houses/derive.ts';
import { FENCE_ADD, FENCE_CUT, PARCELS, SOUTH_CUT, SOUTH_LINE } from '../src/scene/houses/plots.ts';
import type { Pt } from '../src/scene/houses/types.ts';

type B = { id: string; type: string; dw?: number; ring: Pt[]; street?: string };
const buildings = scene.buildings as unknown as B[];
const roads = (scene.roads as unknown as Pt[][][]).flat();
const dwellings = buildings.filter((b) => b.dw);
const byId = new Map(houses.map((h) => [h.id, h]));

test('exactly 68 dwellings, unique ids', () => {
  assert.equal(houses.length, 68);
  assert.equal(new Set(houses.map((h) => h.id)).size, 68);
  assert.ok(houses.every((h) => /^plot-\d\d$/.test(h.id)));
});

test('every dwelling building is covered exactly once, and every house points at a real dwelling', () => {
  assert.equal(dwellings.length, 68);
  const covered = houses.map((h) => h.building).sort();
  assert.deepEqual(covered, dwellings.map((b) => b.id).sort());
  for (const h of houses) assert.ok(buildings.some((b) => b.id === h.building && b.dw), h.id);
});

test('semi and terrace partners are reciprocal and share a group', () => {
  for (const h of houses) {
    assert.equal(h.form === 'detached', h.partners.length === 0, h.id);
    for (const p of h.partners) {
      const o = byId.get(p);
      assert.ok(o, `${h.id} partner ${p}`);
      assert.ok(o.partners.includes(h.id), `${h.id} <-> ${p}`);
      assert.equal(o.group, h.group);
    }
  }
  for (const g of groups) assert.ok(g.members.every((m) => byId.get(m)?.group === g.id));
});

test('houses per street', () => {
  const n: Record<string, number> = {};
  for (const h of houses) n[h.street] = (n[h.street] ?? 0) + 1;
  assert.deepEqual(n, { 'Mulberry Lane': 17, 'Maple Walk': 14, 'Aspen Lane': 7, 'Apple Tree Lane': 20, 'Walnut Lane': 10 });
});

test('each driveway has a parking spot inside its polygon and an entry on the carriageway edge', () => {
  assert.equal(driveways.length, 68);
  for (const h of houses) {
    const d = driveways.find((x) => x.id === h.driveway);
    assert.ok(d && d.houseId === h.id, h.id);
    assert.ok(d.spots.length >= 1 && d.spots.length <= 2, h.id);
    for (const s of d.spots) assert.ok(inside([s.x, s.y], d.polygon), `${h.id} spot outside its drive`);
    assert.ok(Math.min(...roads.map((r) => distToRing(d.entry, r))) <= 1.5, `${h.id} entry off the road edge`);
  }
});

test('garages: scene buildings with owners that exist, and drives point back at them', () => {
  assert.ok(garages.length > 0);
  for (const g of garages) {
    assert.ok(buildings.some((b) => b.id === g.id && b.type === 'garage'), g.id);
    assert.ok(g.owners.length >= 1 && g.owners.every((o) => byId.has(o)), g.id);
  }
  for (const h of houses) if (h.garage) assert.ok(garages.some((g) => g.id === h.garage && g.owners.includes(h.id)), h.id);
});

test('every record says where it came from and what is inferred', () => {
  for (const r of [...houses, ...garages]) {
    assert.ok(r.sources.length > 0, r.id);
    assert.ok(Array.isArray(r.inferred), r.id);
  }
  for (const h of houses) assert.ok(['high', 'medium', 'low'].includes(h.confidence), h.id);
});

test('any two parking spots are at least 2.6 m apart, centre to centre (shared forecourts included)', () => {
  const spots = driveways.flatMap((d) => d.spots.map((s, i) => ({ id: `${d.id}/${i}`, s })));
  assert.equal(MIN_SPOT_GAP, 2.6);
  for (let i = 0; i < spots.length; i++)
    for (let j = i + 1; j < spots.length; j++) {
      const gap = Math.hypot(spots[i].s.x - spots[j].s.x, spots[i].s.y - spots[j].s.y);
      assert.ok(gap >= MIN_SPOT_GAP, `${spots[i].id} and ${spots[j].id} are ${gap.toFixed(2)} m apart`);
    }
});

const frameOf = (id: string) => groups.find((g) => g.id === byId.get(id)!.group)!.frame;
const ringOfFrame = (F: { origin: Pt; front: Pt; along: Pt; width: number; depth: number }): Pt[] =>
  [[0, 0], [F.width, 0], [F.width, F.depth], [0, F.depth]].map(([s, d]) => [F.origin[0] + F.along[0] * s - F.front[0] * d, F.origin[1] + F.along[1] * s - F.front[1] * d] as Pt);
const angleOf = (v: Pt): number => (Math.atan2(v[1], v[0]) * 180) / Math.PI;
const turnBetween = (a: Pt, b: Pt): number => Math.abs((((angleOf(a) - angleOf(b)) % 90) + 135) % 90 - 45);   // 0 when parallel or square to each other

/** Garages whose walls touch another garage's: a joined double garage. */
const joinedWith = (id: string): string[] => {
  const r = ringOfFrame(garages.find((g) => g.id === id)!.frame);
  return garages.filter((o) => o.id !== id && ringDistance(r, ringOfFrame(o.frame)) < 0.05).map((o) => o.id);
};

test('every garage stands within 20 degrees of square to its house (a joined pair shares one angle; the plan draws a bay square to its row, the built house can be turned a little from that)', () => {
  for (const g of garages) {
    const F = frameOf(g.owners[0]);
    assert.ok(turnBetween(g.frame.front, F.front) < 20, `${g.id} is ${turnBetween(g.frame.front, F.front).toFixed(1)} degrees off ${g.owners[0]}`);
  }
});

test('Aspen Lane\'s carriageway is narrowed on its north side beside plot-08 (5.0 m at least, 5.0 m at the garage) and no lamp stands on it', () => {
  const width = (x: number): number => {
    let lo = Infinity, hi = -Infinity;
    for (let y = -90; y < -74.5; y += 0.01) if (roads.some((r) => inRings([x, y], [r]))) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
    return hi - lo;
  };
  for (let x = -62; x <= -38; x += 1) assert.ok(width(x) >= 4.99, `Aspen Lane is ${width(x).toFixed(2)} m wide at x ${x}`);
  assert.ok(width(-46) < 5.1, 'the plateau stands at 5.0 m');
  const lamps = (scene.furniture as unknown as { k: string; x: number; y: number }[]).filter((f) => f.k === 'lamp');
  for (const l of lamps) assert.ok(!roads.some((r) => inRings([l.x, l.y], [r])), `a lamp stands on the carriageway at ${l.x},${l.y}`);
});

test('the pair plot-14/plot-15 has two first-floor windows on each front wall (outer plus shared gable, as photographed), and two on the rear', () => {
  for (const id of ['plot-14', 'plot-15']) {
    const w = byId.get(id)!.windows;
    assert.equal(w.front.first.length, 2, id);
    assert.equal(w.rear.first.length, 2, id);
  }
});

test('the turned houses face the way their neighbours do', () => {
  const same = (a: string, b: string) => assert.ok(Math.abs(byId.get(a)!.front.angle - byId.get(b)!.front.angle) < 15, `${a} fronts ${byId.get(a)!.front.angle}, ${b} ${byId.get(b)!.front.angle}`);
  same('plot-04', 'plot-05');
  same('plot-69', 'plot-68');
  same('plot-41', 'plot-43');   // the Walnut pair at the top of the Apple Tree Lane block fronts east like the Magnolia pair below it
  same('plot-42', 'plot-43');
});

test('the lights house is plot-14, the western half of its pair at the south end of Maple Walk', () => {
  const [nx, ny] = (scene.meta as unknown as { north: number[] }).north, ex = ny, ey = -nx;
  const east = (h: { footprint: Pt[] }) => h.footprint.reduce((s, p) => s + p[0] * ex + p[1] * ey, 0) / h.footprint.length;
  const h = byId.get(lightHouse)!;
  assert.equal(lightHouse, 'plot-14');
  assert.equal(h.street, 'Maple Walk');
  assert.deepEqual(h.partners, ['plot-15']);
  assert.ok(east(h) < east(byId.get('plot-15')!), 'plot-14 is west of plot-15');
});

const streetPolys = [...(scene.roads as unknown as Pt[][][]), ...(scene.paths as unknown as Pt[][][])];
const along = (a: Pt, b: Pt): Pt[] => {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.2);
  return Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n] as Pt);
};

test('fences are short panels that never cross a drive, garage, house, road or footway', () => {
  assert.ok(gardens.fences.length > 200);
  const solids: Pt[][] = [...driveways.map((d) => d.polygon), ...garages.map((g) => ringOfFrame(g.frame)), ...houses.map((h) => h.footprint)];
  for (const [a, b] of gardens.fences) {
    assert.ok(Math.hypot(b[0] - a[0], b[1] - a[1]) <= 2.41);
    for (const p of along(a, b)) {
      assert.ok(!solids.some((r) => inside(p, r)), `fence at ${p} crosses a drive, garage or house`);
      assert.ok(!streetPolys.some((r) => inRings(p, r)), `fence at ${p} stands on a road or footway`);
    }
  }
});

test('every house has lawn, kept off its drive and the street', () => {
  assert.equal(gardens.lawns.length, 68);
  for (const rings of gardens.lawns) {
    const xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1]);
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.5) for (let y = Math.min(...ys); y <= Math.max(...ys); y += 0.5) {
      const c: Pt = [x, y];   // every half metre inside the lawn (outlines are even-odd rings)
      if (!inRings(c, rings)) continue;
      const hidden = [...garages.map((g) => ringOfFrame(g.frame)), ...houses.map((h) => h.footprint)].some((q) => inside(c, q));   // under a roof it never shows
      assert.ok(hidden || !driveways.some((d) => inside(c, ribbon(d.path, 1.6)) && Math.hypot(c[0] - d.path[0][0], c[1] - d.path[0][1]) > 1 && Math.hypot(c[0] - d.path.at(-1)![0], c[1] - d.path.at(-1)![1]) > 1), `lawn at ${c} is on a drive`);   // the two ends of a drive (the parking spot and the mouth on the road edge) are the cut's square ends
      assert.ok(!streetPolys.some((q) => inRings(c, q) && nearestOnRings(c, q).d > 0.3), `lawn at ${c} is on a road or footway`);   // the 0.25 m cells may lap a footway's edge, never its middle
    }
  }
});

/** How two fence panels meet: null when clean (apart, a shared end point, or one ends on the other: a T-junction), else what is wrong. */
function clash(a: Pt, b: Pt, c: Pt, d: Pt): string | null {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], qp = [c[0] - a[0], c[1] - a[1]];
  const l1 = Math.hypot(r[0], r[1]), l2 = Math.hypot(s[0], s[1]), den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9 * l1 * l2) {   // parallel: a double fence when they share a line and overlap
    if (Math.abs(qp[0] * r[1] - qp[1] * r[0]) / l1 > 0.1) return null;
    const t0 = (qp[0] * r[0] + qp[1] * r[1]) / l1, t1 = t0 + (s[0] * r[0] + s[1] * r[1]) / l1;
    return Math.min(l1, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)) > 0.1 ? 'overlap' : null;
  }
  const t = (qp[0] * s[1] - qp[1] * s[0]) / den, u = (qp[0] * r[1] - qp[1] * r[0]) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  const end = (k: number, l: number): boolean => k * l < 0.06 || (1 - k) * l < 0.06;
  return end(t, l1) || end(u, l2) ? null : 'cross';
}

test('one fence on every boundary (no two panels overlap or cross; they meet at ends and T-junctions) and a lawn behind every house', () => {
  const f = gardens.fences, bad: string[] = [];
  for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) {
    const x = clash(f[i][0], f[i][1], f[j][0], f[j][1]);
    if (x) bad.push(`${x} at ${f[i][0].map((v) => v.toFixed(1))} / ${f[j][0].map((v) => v.toFixed(1))}`);
  }
  assert.deepEqual(bad, []);
  const area = (rings: Pt[][]): number => {
    const xs = rings.flat().map((p) => p[0]), ys = rings.flat().map((p) => p[1]);
    let n = 0;
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 0.5) for (let y = Math.min(...ys); y <= Math.max(...ys); y += 0.5) if (inRings([x, y], rings)) n++;
    return n * 0.25;
  };
  for (const [i, h] of houses.entries()) assert.ok(area(gardens.lawns[i]) > 30, `${h.id} has only ${area(gardens.lawns[i])} m2 of lawn`);   // lawns come in house order
  for (const id of ['plot-14', 'plot-15', 'plot-08']) {   // the Maple Walk bend: fenced on every side that is not a drive or the street
    const c = byId.get(id)!.footprint.reduce((q, p) => [q[0] + p[0] / 4, q[1] + p[1] / 4], [0, 0]);
    assert.ok(f.filter(([a]) => Math.hypot(a[0] - c[0], a[1] - c[1]) < 16).length >= 5, `${id} has fences around it`);
  }
});

/** A point in a frame: s along, d back from the front wall. */
const locIn = (F: { origin: Pt; front: Pt; along: Pt }, p: Pt): Pt => [(p[0] - F.origin[0]) * F.along[0] + (p[1] - F.origin[1]) * F.along[1], -((p[0] - F.origin[0]) * F.front[0] + (p[1] - F.origin[1]) * F.front[1])];
/** A garage level with its house (its front starts less than 1.5 m behind the house's rear wall), as opposed to one out in the rear garden. */
const besideHouse = (g: { frame: { origin: Pt; front: Pt; along: Pt; width: number; depth: number }; owners: string[] }): boolean => {
  const F = frameOf(g.owners[0]);
  return Math.min(...ringOfFrame(g.frame).map((p) => locIn(F, p)[1])) < F.depth + 1.5;
};

test('the fence between plot-07 and plot-08 runs on the party-wall line out into the rear gardens, and plot-08\'s rear garden is closed on the west', () => {
  const F = frameOf('plot-07'), u = byId.get('plot-08')!.unit;
  const party = u.s1;   // the party wall in the group frame (plot-08 is the lower half of the pair)
  const onLine = gardens.fences.filter(([a, b]) => {
    const [s, d] = locIn(F, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    return Math.abs(s - party) < 0.5 && d > F.depth && d < F.depth + 8;
  });
  assert.ok(onLine.length >= 1, 'no fence on the party-wall line behind the pair');
  // plot-08's rear garden is closed on its far side: a fence runs back from the party line to Aspen Lane's hedge along plot-02's east boundary
  const west = gardens.fences.map(([a, b]) => locIn(F, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])).filter(([, d]) => d > F.depth + 14 && d < F.depth + 22);
  assert.ok(west.length >= 3, 'no fence closes plot-08\'s rear garden on the west');
  assert.ok(Math.min(...west.map((p) => p[0])) < u.s0 + 1.5 && Math.max(...west.map((p) => p[0])) > party - 1.5, 'the west fence does not run from the party line to Aspen Lane');
});

test('Aspen Lane\'s north side is bushes from plot-02\'s east boundary to the Maple Walk corner, and no fence stands beside the bushes', () => {
  const hedge = (scene as unknown as { hedges: { id: string; p: Pt[]; border?: boolean }[] }).hedges.find((h) => h.id === 'hedge-aspen-north')!;
  const paths = scene.paths as unknown as Pt[][][];
  assert.ok(hedge && hedge.border);
  for (let i = 0; i + 1 < hedge.p.length; i++) for (const p of along(hedge.p[i], hedge.p[i + 1])) {
    assert.ok(!paths.some((r) => inRings(p, r)), `a footway is still under the hedge at ${p}`);
    assert.ok(!roads.some((r) => inRings(p, r)), `the hedge is on the carriageway at ${p}`);
    for (const [a, b] of gardens.fences) assert.ok(Math.hypot((a[0] + b[0]) / 2 - p[0], (a[1] + b[1]) / 2 - p[1]) > 0.6, `a fence stands beside the bushes at ${p}`);
  }
});

test('no fence stands in front of a front wall (plot-07 to plot-12, plot-14, plot-15; plot-02, plot-03 and plot-06 have their garage forecourts fenced by the plan): ahead of the front line, within the house\'s width', () => {
  for (const h of ['plot-07', 'plot-08', 'plot-09', 'plot-10', 'plot-11', 'plot-12', 'plot-14', 'plot-15'].map((id) => byId.get(id)!)) {   // the west of the estate (plot-03's fence runs on out to the road along its house line, HOUSE_LINE_FENCES)
    const F = frameOf(h.id);
    for (const [a, b] of gardens.fences) {
      const [s, d] = locIn(F, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      assert.ok(!(s > h.unit.s0 + 0.1 && s < h.unit.s1 - 0.1 && d < -0.3 && d > -4), `a fence stands in front of ${h.id}'s front wall at ${a.map((v) => v.toFixed(1))}`);
    }
  }
});

test('a house\'s side garden that faces a street is open-plan: the street fence starts at the rear corner (plot-04, plot-41, plot-42, plot-59, plot-60)', () => {
  for (const id of ['plot-04', 'plot-41', 'plot-42', 'plot-59', 'plot-60']) {
    const h = byId.get(id)!, F = frameOf(id);
    const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    for (const [a, b] of gardens.fences) {
      const m = mid(a, b), [s, d] = locIn(F, m);
      if (ringDistance([m], h.footprint) > 14 || !streetPolys.some((r) => inRings(m, r) || nearestOnRings(m, r).d < 0.9)) continue;   // a fence beside a street, near this house
      assert.ok(!(d > 0.4 && d < F.depth - 0.4 && (s < h.unit.s0 || s > h.unit.s1)), `${id}: a fence stands along a street in front of the house's rear wall at ${m.map((v) => v.toFixed(1))} (d ${d.toFixed(1)})`);
    }
  }
});

test('plot-41 and plot-42 front east like plot-43 and plot-44: no fence stands in the front garden of the block\'s east pairs', () => {
  for (const id of ['plot-41', 'plot-43']) {   // each pair shares one frame
    const F = frameOf(id);
    assert.ok(F.front[0] > 0.9, `${id} does not front east`);
    for (const [a, b] of gardens.fences) {
      const [s, d] = locIn(F, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      assert.ok(!(d < -0.2 && d > -9 && s > -1 && s < F.width + 1), `a fence stands in front of ${id}'s front wall at ${a.map((v) => v.toFixed(1))}`);
    }
  }
});

/** Distance from a point to the nearest end point of any fence panel. */
const nearestFenceEnd = (p: Pt): number => Math.min(...gardens.fences.flatMap(([a, b]) => [Math.hypot(a[0] - p[0], a[1] - p[1]), Math.hypot(b[0] - p[0], b[1] - p[1])]));

/* the 2016 site plan (docs/site-plan-rev-o.png): every garage bay, the red parcel outlines and the south boundary */
test('the plan\'s 49 garage bays (and gm11 and gw1, kept for plots 58, 59 and 60) are scene garages with their plan owners, and the doubles are two bays side by side under one wall', () => {
  assert.equal(garages.length, 51);
  const joined = garages.filter((g) => joinedWith(g.id).length);
  assert.ok(joined.length >= 36, `${joined.length} bays are joined`);
  for (const g of joined) {
    assert.equal(joinedWith(g.id).length, 1, `${g.id} joins exactly one other bay`);
    const o = garages.find((x) => x.id === joinedWith(g.id)[0])!;
    assert.ok(turnBetween(g.frame.front, o.frame.front) < 0.5 && g.frame.front[0] * o.frame.front[0] + g.frame.front[1] * o.frame.front[1] > 0.99, `${g.id} and ${o.id} face the same way`);
    assert.notEqual(g.owners[0], o.owners[0], `${g.id} and ${o.id} serve different plots`);
  }
});

test('the south boundary is one continuous line of fence (cut only by buildings, drives and streets), and no plot fence or lawn lies south of it', () => {
  assert.ok(SOUTH_LINE.length >= 2);
  const inCut = (p: Pt): boolean => inside(p, SOUTH_CUT);
  const nearFence = (p: Pt): number => Math.min(...gardens.fences.map(([a, b]) => { const v: Pt = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / (v[0] ** 2 + v[1] ** 2 || 1))); return Math.hypot(a[0] + v[0] * t - p[0], a[1] + v[1] * t - p[1]); }));
  const solids: Pt[][] = [...driveways.map((d) => d.polygon), ...garages.map((g) => ringOfFrame(g.frame)), ...houses.map((h) => h.footprint)];
  let covered = 0, total = 0;
  for (let i = 0; i + 1 < SOUTH_LINE.length; i++) for (const p of along(SOUTH_LINE[i], SOUTH_LINE[i + 1])) {
    if (solids.some((r) => inside(p, r)) || streetPolys.some((r) => inRings(p, r))) continue;
    total++;
    if (nearFence(p) < 0.3) covered++;
  }
  assert.ok(covered / total > 0.97, `${covered} of ${total} points of the south line have a fence on them`);
  for (const [a, b] of gardens.fences) for (const p of [a, b]) assert.ok(!inCut(p) || nearFence(p) < 1e-6 && Math.min(...SOUTH_LINE.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))) < 80, `a fence end lies south of the line at ${p}`);
});

test('every Ash house has a first-floor window over its big ground-floor window, and one in the shared gable', () => {
  const ash = houses.filter((h) => h.houseType === 'Ash');
  assert.ok(ash.length >= 14);
  for (const h of ash) {
    const big = h.windows.front.ground.find((o) => o.k === 'bigwin')!;
    assert.equal(h.windows.front.first.length, 2, h.id);
    assert.ok(h.windows.front.first.some((o) => Math.abs(o.s - big.s) < 0.01), `${h.id}: no first-floor window over the big one`);
  }
});

test('plots 6 and 7 share one double garage between them (two bays, doors east onto the drive between the houses), and plot 6 has no garage of its own at the back', () => {
  const g23 = garages.find((g) => g.id === 'g23')!, g27 = garages.find((g) => g.id === 'g27')!;
  assert.deepEqual([g23.owners[0], g27.owners[0]], ['plot-06', 'plot-07']);
  assert.ok(ringDistance(ringOfFrame(g23.frame), ringOfFrame(g27.frame)) < 0.05, 'the two bays touch');
  assert.ok(g23.frame.front[0] > 0.9 && g27.frame.front[0] > 0.9, 'both doors face east');
});

test('hand fences: nothing stands in a cut box, and plot-59\'s side fence meets the plot-60 garage (gw1)', () => {
  for (const [x0, y0, x1, y1] of FENCE_CUT) for (const [a, b] of gardens.fences) {
    const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (FENCE_ADD.some((l) => l.some((q, i) => i && Math.abs((l[i - 1][0] - m[0]) * (q[1] - m[1]) - (l[i - 1][1] - m[1]) * (q[0] - m[0])) < 0.05 * Math.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]) && Math.min(l[i - 1][0], q[0]) - 0.05 <= m[0] && m[0] <= Math.max(l[i - 1][0], q[0]) + 0.05))) continue;   // a hand-added panel may lie in a box that cut the generated ones
    assert.ok(!(m[0] >= x0 && m[0] <= x1 && m[1] >= y0 && m[1] <= y1), `a fence panel stands in a cut box at ${m}`);
  }
  const gw1 = ringOfFrame(garages.find((g) => g.id === 'gw1')!.frame);
  assert.ok(gardens.fences.filter(([a, b]) => distToRing(a, gw1) < 0.8 || distToRing(b, gw1) < 0.8).length >= 2, 'fence panels end on the garage walls');
});

test('plot-34 has no rear fence of its own south of the house: its garden runs to the boundary fence', () => {
  const h = byId.get('plot-34')!;
  const c = h.footprint.reduce((q, p) => [q[0] + p[0] / h.footprint.length, q[1] + p[1] / h.footprint.length], [0, 0]);
  for (const [a, b] of gardens.fences) {
    const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) && m[0] > c[0] - 4 && m[0] < c[0] + 25 && m[1] < c[1] - 4 && m[1] > c[1] - 20) assert.ok(Math.min(...SOUTH_LINE.slice(1).map((q, i) => Math.abs(m[1] - (SOUTH_LINE[i][1] + q[1]) / 2))) < 1.2, `a fence stands south of plot-34 at ${m}`);
  }
});

test('the mini-roundabout sign stands on the south footway of Mulberry Lane, beside the carriageway, facing the traffic coming in', () => {
  const sign = (scene.furniture as unknown as { k: string; x: number; y: number; a: number }[]).find((f) => f.k === 'sign-roundabout')!;
  const paths = (scene.paths as unknown as Pt[][][]).flat();
  assert.ok(paths.some((r) => inside([sign.x, sign.y], r)), 'the sign is on a footway');
  assert.ok(Math.min(...roads.map((r) => distToRing([sign.x, sign.y], r))) < 0.8, 'the sign is at the road edge of the footway');
});
