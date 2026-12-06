import test from 'node:test';
import assert from 'node:assert/strict';
import scene from '../src/scene/scene.json' with { type: 'json' };
import { houses, groups, garages, driveways, gardens, lightHouse } from '../src/scene/houses.ts';
import { distToRing, inside, inRings, nearestOnRings, ribbon } from '../src/scene/houses/geometry.ts';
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

test('every garage is parallel (or square) to its house and set back to the rear half of it', () => {
  for (const g of garages) {
    const F = frameOf(g.owners[0]);
    assert.ok(turnBetween(g.frame.front, F.front) < 1.2, `${g.id} is ${turnBetween(g.frame.front, F.front).toFixed(1)} degrees off ${g.owners[0]}`);
    for (const p of ringOfFrame(g.frame)) {
      const d = -((p[0] - F.origin[0]) * F.front[0] + (p[1] - F.origin[1]) * F.front[1]);
      assert.ok(d >= 0.4 * F.depth - 0.1, `${g.id} reaches ${d.toFixed(1)} m back from the front of ${g.owners[0]} (depth ${F.depth})`);
    }
  }
});

test('every Maple Walk house has a garage with its own drive or one shared with its pair', () => {
  const maple = houses.filter((h) => h.street === 'Maple Walk');
  assert.equal(maple.length, 14);
  for (const h of maple) assert.ok(h.garage && garages.some((g) => g.id === h.garage && g.owners.includes(h.id)), h.id);
  for (const h of houses.filter((x) => ['plot-03', 'plot-59'].includes(x.id))) assert.ok(h.garage, h.id);
});

test('the turned houses face the way their neighbours do', () => {
  const same = (a: string, b: string) => assert.ok(Math.abs(byId.get(a)!.front.angle - byId.get(b)!.front.angle) < 15, `${a} fronts ${byId.get(a)!.front.angle}, ${b} ${byId.get(b)!.front.angle}`);
  same('plot-04', 'plot-05');
  same('plot-69', 'plot-68');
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
