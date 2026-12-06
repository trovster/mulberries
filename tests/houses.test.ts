import test from 'node:test';
import assert from 'node:assert/strict';
import scene from '../src/scene/scene.json' with { type: 'json' };
import { houses, groups, garages, driveways, gardens, lightHouse } from '../src/scene/houses.ts';
import { distToRing, inside, inRings, nearestOnRings, ribbon, ringDistance } from '../src/scene/houses/geometry.ts';
import { MIN_SPOT_GAP } from '../src/scene/houses/derive.ts';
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

test('every garage is parallel (or square) to its house and set back to the rear half of it (a joined pair shares one angle, so up to 3 degrees)', () => {
  for (const g of garages) {
    const F = frameOf(g.owners[0]);
    const tol = joinedWith(g.id).length ? 3 : 1.2;
    assert.ok(turnBetween(g.frame.front, F.front) < tol, `${g.id} is ${turnBetween(g.frame.front, F.front).toFixed(1)} degrees off ${g.owners[0]}`);
    for (const p of ringOfFrame(g.frame)) {
      const d = -((p[0] - F.origin[0]) * F.front[0] + (p[1] - F.origin[1]) * F.front[1]);
      assert.ok(d >= 0.4 * F.depth - 0.1, `${g.id} reaches ${d.toFixed(1)} m back from the front of ${g.owners[0]} (depth ${F.depth})`);
    }
  }
});

test('every Maple Walk house has a garage with its own drive or one shared with its pair (plot-06, plot-16 and plot-17 park in their curtilage)', () => {
  const maple = houses.filter((h) => h.street === 'Maple Walk' && !['plot-06', 'plot-16', 'plot-17'].includes(h.id));
  assert.equal(maple.length, 11);
  for (const h of maple) assert.ok(h.garage && garages.some((g) => g.id === h.garage && g.owners.includes(h.id)), h.id);
  for (const id of ['plot-06', 'plot-16', 'plot-17']) assert.ok(!byId.get(id)!.garage && driveways.find((d) => d.houseId === id)!.garageId === null, id);   // plot-06 parks on its drive: gm7 is plot-07's
  for (const h of houses.filter((x) => ['plot-03', 'plot-59'].includes(x.id))) assert.ok(h.garage, h.id);
});

test('garage owners: gm7 plot-07, gp2 plot-08, gp4 plot-02, gm8 plot-14, gm9 plot-15, each alone; plot-06 has none and parks on its drive', () => {
  const owners = (id: string) => garages.find((g) => g.id === id)!.owners;
  assert.deepEqual(owners('gm7'), ['plot-07']);
  assert.deepEqual(owners('gp2'), ['plot-08']);
  assert.deepEqual(owners('gp4'), ['plot-02']);
  assert.deepEqual(owners('gm8'), ['plot-14']);
  assert.deepEqual(owners('gm9'), ['plot-15']);
  assert.deepEqual(['plot-02', 'plot-06', 'plot-07', 'plot-08', 'plot-14', 'plot-15'].map((id) => byId.get(id)!.garage), ['gp4', null, 'gm7', 'gp2', 'gm8', 'gm9']);
});

test('gp4 stands on plot-02\'s west parking pad, clear of the house, and its drive is plot-02\'s, reaching Aspen Lane', () => {
  const g = garages.find((x) => x.id === 'gp4')!, F = frameOf('plot-02'), d = driveways.find((x) => x.id === 'drive-02')!;
  const c = ringOfFrame(g.frame).reduce((q, p) => [q[0] + p[0] / 4, q[1] + p[1] / 4], [0, 0]) as Pt;
  assert.ok(locIn(F, c)[0] < 0, 'gp4 is west of plot-02');
  assert.ok(ringDistance(ringOfFrame(g.frame), byId.get('plot-02')!.footprint) > 0.3);
  assert.equal(d.garageId, 'gp4');
  assert.ok(d.spots[0].x < byId.get('plot-02')!.footprint.reduce((m, p) => Math.min(m, p[0]), 1e9), 'the car is on the west pad');
  assert.ok(Math.min(...roads.map((r) => distToRing(d.entry, r))) <= 1.5);
});

test('gm8 mirrors gm9 across the plot-14/plot-15 party wall, set back behind the pair, and drive-14 keeps its parking spot', () => {
  const F = frameOf('plot-14'), loc = (id: string): Pt => locIn(F, ringOfFrame(garages.find((g) => g.id === id)!.frame).reduce((q, p) => [q[0] + p[0] / 4, q[1] + p[1] / 4], [0, 0]) as Pt);
  const [s8, d8] = loc('gm8'), [s9, d9] = loc('gm9');
  assert.ok(Math.abs(s8 + s9 - F.width) < 0.6, `gm8 ${s8.toFixed(2)} and gm9 ${s9.toFixed(2)} are not mirrored about the pair (${F.width})`);
  assert.ok(Math.abs(d8 - d9) < 0.6 && d8 > F.depth + 1, 'both stand behind the pair\'s rear wall');
  const d = driveways.find((x) => x.id === 'drive-14')!;
  assert.equal(d.garageId, 'gm8');
  assert.ok(d.spots.length >= 1);
});

test('plot-08\'s garage gp2 stands beside its south wall, behind the front wall as far back as gm7, with a short straight drive out to the Maple Walk end and nothing across its garden', () => {
  const g = garages.find((x) => x.id === 'gp2')!, d = driveways.find((x) => x.id === 'drive-08')!, F = frameOf('plot-08'), h = byId.get('plot-08')!;
  const ring = ringOfFrame(g.frame), loc = ring.map((p) => locIn(F, p));
  assert.ok(Math.max(...loc.map((p) => p[0])) < h.unit.s0, 'gp2 is south of plot-08\'s south wall');
  assert.ok(Math.min(...loc.map((p) => p[1])) >= 4.3, 'gp2\'s door end is set back 4.3 m or more behind the front wall (gm7 stands 4.4 m back)');
  assert.ok(ringDistance(ring, h.footprint) > 0.1, 'gp2 clear of the house');
  for (const r of roads) assert.ok(ringDistance(ring, r) > 0.2, 'gp2 clear of Aspen Lane\'s kerb');
  assert.equal(d.garageId, 'gp2');
  const streets = scene.streets as unknown as { name: string; p: Pt[] }[];
  const maple = streets.find((s) => s.name === 'Maple Walk')!;
  assert.ok(nearestOnRings(d.entry, [maple.p]).d < 6, 'drive-08 leaves at the Maple Walk end of Aspen Lane');
  const dir = (a: Pt, b: Pt): number => Math.atan2(b[1] - a[1], b[0] - a[0]);
  for (let i = 1; i + 1 < d.path.length; i++) {
    const a = dir(d.path[i - 1], d.path[i]), b = dir(d.path[i], d.path[i + 1]);
    assert.ok(Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) < 0.6 || Math.hypot(d.path[i + 1][0] - d.path[i][0], d.path[i + 1][1] - d.path[i][1]) > 1.5, 'drive-08 bends sharply at its end');
  }
  const u = h.unit;
  for (const dv of driveways) for (const p of dv.polygon) {
    const [s, back] = locIn(F, p);
    assert.ok(!(s > u.s0 + 0.3 && s < u.s1 - 0.3 && back > F.depth + 0.5 && back < F.depth + 22), `${dv.id} crosses plot-08's rear garden`);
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

test('the pair plot-14/plot-15 has two first-floor windows on each front wall plus one in the shared gable, and two on the rear', () => {
  for (const id of ['plot-14', 'plot-15']) {
    const w = byId.get(id)!.windows;
    assert.equal(w.front.first.length, 3, id);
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
      assert.ok(hidden || !driveways.some((d) => inside(c, ribbon(d.path, 1.6)) && Math.hypot(c[0] - d.path[0][0], c[1] - d.path[0][1]) > 1), `lawn at ${c} is on a drive`);   // the mouth of a drive, where it meets the footway, is the cut's square end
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

test('no fence runs along the side wall of a garage beside its house or in front of it: the side fence starts at its rear wall (gm8 and gm9)', () => {
  for (const g of garages.filter(besideHouse)) {
    const F = g.frame;
    for (const [a, b] of gardens.fences) {
      const [s, d] = locIn(F, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      assert.ok(!(s > -0.3 && s < F.width + 0.3 && d > -4 && d < F.depth - 0.1) || g.owners[0] === 'plot-03', `a fence runs beside or in front of ${g.id}`);   // plot-03's runs on to the road (HOUSE_LINE_FENCES)
    }
  }
});

test('gm8 and gm9 mirror each other: a fence on the far side of each garage, behind its rear wall, away from the pair', () => {
  for (const id of ['gm8', 'gm9']) {
    const g = garages.find((x) => x.id === id)!, F = g.frame, house = byId.get(g.owners[0])!;
    const hc = house.footprint.reduce((q, p) => [q[0] + p[0] / house.footprint.length, q[1] + p[1] / house.footprint.length], [0, 0]) as Pt;
    const far = locIn(F, hc)[0] > F.width / 2 ? -1 : 1;   // the side of the garage away from its house
    const near = gardens.fences.filter(([a, b]) => {
      const [s, d] = locIn(F, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      return d > F.depth - 0.1 && d < F.depth + 8 && (far < 0 ? s > -1.5 && s < 0.3 : s > F.width - 0.3 && s < F.width + 1.5);
    });
    assert.ok(near.length >= 1, `${id} has no fence on its far side behind it`);
  }
});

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

test('Aspen Lane\'s north footway is bushes from plot-02\'s east boundary to the Maple Walk corner, plot-02\'s own frontage keeps its footway, and no fence stands beside the bushes', () => {
  const hedge = (scene as unknown as { hedges: { id: string; p: Pt[]; border?: boolean }[] }).hedges.find((h) => h.id === 'hedge-aspen-north')!;
  const paths = scene.paths as unknown as Pt[][][];
  assert.ok(hedge && hedge.border);
  for (let i = 0; i + 1 < hedge.p.length; i++) for (const p of along(hedge.p[i], hedge.p[i + 1])) {
    assert.ok(!paths.some((r) => inRings(p, r)), `a footway is still under the hedge at ${p}`);
    assert.ok(!roads.some((r) => inRings(p, r)), `the hedge is on the carriageway at ${p}`);
    for (const [a, b] of gardens.fences) assert.ok(Math.hypot((a[0] + b[0]) / 2 - p[0], (a[1] + b[1]) / 2 - p[1]) > 0.6, `a fence stands beside the bushes at ${p}`);
  }
  const F = frameOf('plot-02'), front: Pt = [F.origin[0] + F.along[0] * 4 + F.front[0] * 1.8, F.origin[1] + F.along[1] * 4 + F.front[1] * 1.8];
  assert.ok(paths.some((r) => inRings(front, r)), 'plot-02 has lost the footway in front of its door');
});

test('no fence stands in front of a front wall (plot-02, plot-06 to plot-12, plot-14, plot-15): ahead of the front line, within the house\'s width', () => {
  for (const h of ['plot-02', 'plot-06', 'plot-07', 'plot-08', 'plot-09', 'plot-10', 'plot-11', 'plot-12', 'plot-14', 'plot-15'].map((id) => byId.get(id)!)) {   // the west of the estate (plot-03's fence runs on out to the road along its house line, HOUSE_LINE_FENCES)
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

test('gp1 stands in the open space west of plot-04, clear of the house, door along the house towards Mulberry Lane, with a drive to the road', () => {
  const g = garages.find((x) => x.id === 'gp1')!, h = byId.get('plot-04')!;
  assert.ok(ringDistance(ringOfFrame(g.frame), h.footprint) > 6);
  assert.ok(turnBetween(g.frame.front, frameOf('plot-04').along) < 1.2);
  const d = driveways.find((x) => x.garageId === 'gp1')!;
  assert.ok(Math.min(...roads.map((r) => distToRing(d.entry, r))) <= 1.5);
});

test('Apple Tree Lane block: plot-40 has no garage (it parks on its drive); ga2+ga3 and ga4+ga6 are joined double garages, side by side with one shared wall and doors on one side', () => {
  assert.ok(!garages.some((g) => g.id === 'ga7'));
  assert.equal(byId.get('plot-40')!.garage, null);
  assert.equal(driveways.find((d) => d.houseId === 'plot-40')!.garageId, null);
  assert.deepEqual(['plot-35', 'plot-37', 'plot-38', 'plot-39'].map((id) => byId.get(id)!.garage), ['ga2', 'ga3', 'ga4', 'ga6']);
  for (const [a, b] of [['ga2', 'ga3'], ['ga4', 'ga6']]) {
    const A = garages.find((g) => g.id === a)!.frame, B = garages.find((g) => g.id === b)!.frame;
    assert.deepEqual(joinedWith(a), [b]);
    assert.ok(Math.hypot(A.front[0] - B.front[0], A.front[1] - B.front[1]) < 0.01, `${a} and ${b} have their doors on different sides`);
    const c = (F: typeof A): Pt => [F.origin[0] + F.along[0] * F.width / 2 - F.front[0] * F.depth / 2, F.origin[1] + F.along[1] * F.width / 2 - F.front[1] * F.depth / 2];
    const [ca, cb] = [c(A), c(B)];
    assert.ok(Math.abs(Math.hypot(ca[0] - cb[0], ca[1] - cb[1]) - A.width) < 0.05, `${a} and ${b} are not one garage width apart`);
    assert.ok(Math.abs((cb[0] - ca[0]) * A.front[0] + (cb[1] - ca[1]) * A.front[1]) < 0.05, `${a} and ${b} doors are not in one line`);
  }
  for (const [id, drive] of [['ga2', 'drive-35'], ['ga3', 'drive-37'], ['ga4', 'drive-38'], ['ga6', 'drive-39']]) assert.equal(driveways.find((d) => d.id === drive)!.garageId, id);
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

test('gm1: the fence between plot-21 and plot-22 meets the east end of its rear (south) wall, so the garage and its drive stand on one side of that line', () => {
  const g = garages.find((x) => x.id === 'gm1')!, F = g.frame;
  const rearEast = [F.origin[0] + F.along[0] * F.width - F.front[0] * F.depth, F.origin[1] + F.along[1] * F.width - F.front[1] * F.depth] as Pt;
  const rearWest = [F.origin[0] - F.front[0] * F.depth, F.origin[1] - F.front[1] * F.depth] as Pt;
  const ends = [rearEast, rearWest].map(nearestFenceEnd);
  assert.ok(Math.min(...ends) < 0.4, `no fence ends at a corner of gm1's rear wall (nearest ${ends.map((v) => v.toFixed(2))})`);
});

test('plot-59: the garden is closed on its west side by a fence whose end meets the rear wall of gw1', () => {
  const g = garages.find((x) => x.id === 'gw1')!, F = g.frame;
  const rear = [0, 1, 2, 3, 4].map((k) => [F.origin[0] + F.along[0] * (F.width * k) / 4 - F.front[0] * F.depth, F.origin[1] + F.along[1] * (F.width * k) / 4 - F.front[1] * F.depth] as Pt);
  const d = Math.min(...rear.map(nearestFenceEnd));
  assert.ok(d < 0.4, `no fence ends on gw1's rear wall (nearest ${d.toFixed(2)} m)`);
  // the lawn of plot-59 does not wrap round the west of gw1: nothing of it lies beside gw1's door side
  const lawn = gardens.lawns[houses.findIndex((h) => h.id === 'plot-59')];
  const front = [F.origin[0] + F.along[0] * F.width / 2, F.origin[1] + F.along[1] * F.width / 2] as Pt;
  for (let x = front[0] - 6; x <= front[0] + 6; x += 0.5) for (let y = front[1] - 6; y <= front[1] + 6; y += 0.5) {
    const [s, dd] = locIn(F, [x, y]);
    if (dd < -0.5 && dd > -4 && s > -3 && s < F.width + 3) assert.ok(!inRings([x, y], lawn), `plot-59's lawn reaches gw1's door side at ${x},${y}`);
  }
});
