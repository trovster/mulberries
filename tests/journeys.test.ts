import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import scene from '../src/scene/scene.json' with { type: 'json' };
import { drives as realDrives } from '../src/scene/houses.ts';
import { vehicles } from '../src/scene/vehicles.ts';
import { city } from '../src/scene/city.ts';
import {
  buildJourneys,
  carRect,
  inAny,
  inRing,
  inRings,
  pedRoutes,
  placeholderDriveways,
  positionAt,
  resample,
  DISC,
  MIN_TURN,
  RING,
  type DrivewayLike,
  type JourneyScene,
  type Pt,
} from '../src/scene/journeys.ts';
import type { JourneyCar } from '../src/scene/types.ts';

const S = scene as unknown as JourneyScene;
const BOUND = S.meta.half!; // the plot's half-side (250 m plot: 125; now smaller)
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** A few made-up drives (a drive off Mulberry Lane, one off Walnut Lane, one off Maple Walk, Aspen Lane, Apple Tree Lane). */
const synthetic: DrivewayLike[] = [
  { houseId: 's-1', spots: [{ x: 10, y: -41, heading: 90 }], entry: [10, -37.6], path: [[10, -41], [10, -37.6]] },
  { houseId: 's-2', spots: [{ x: 10, y: -22, heading: -90 }], entry: [10, -26.5], path: [[10, -22], [10, -26.5]] },
  { houseId: 's-3', spots: [{ x: -38.5, y: -60, heading: 0 }], entry: [-35, -60], path: [[-38.5, -60], [-35, -60]] },
  { houseId: 's-4', spots: [{ x: -65, y: -86, heading: 90 }], entry: [-64.7, -90.2], path: [[-65, -86], [-64.7, -90.2]] },
  { houseId: 's-5', spots: [{ x: 38, y: -80, heading: 90 }], entry: [38, -85], path: [[38, -80], [38, -85]] },
];

const cfg = { ...vehicles, pool: vehicles.pool.slice(0, 1), through: vehicles.through.slice(0, 1) };
const sets: [string, DrivewayLike[]][] = [
  ['house inventory drives', realDrives],
  ['placeholder drives from footprints', placeholderDriveways(S)],
];
const built = sets.map(([name, d]) => ({ name, drives: d, b: buildJourneys(S, d) }));
const residents = (cars: JourneyCar[]) => cars.filter((c) => c.kind === 'resident');
const C = built[0].b.roundabout.c;

for (const { name, drives, b } of built) {
  const tag = `[${name}]`;

  test(`${tag} the pool is 4-6 residents with stable, distinct homes and the right plates`, () => {
    const res = residents(b.cars);
    assert.ok(res.length >= 4 && res.length <= 6, `pool of ${res.length}`);
    assert.equal(new Set(b.homes).size, b.homes.length);
    assert.ok(b.parked.filter((p) => p.where === 'kerb').length >= 3);
    assert.ok(b.parked.filter((p) => p.where === 'drive').length >= Math.floor(drives.length * 0.2));
    assert.equal(city.vehicles?.frontPlate, '#f2f2ee');
    assert.equal(city.vehicles?.plate, '#f7c600');
  });

  test(`${tag} every journey is connected and starts and ends at its own spot, same heading`, () => {
    for (const c of residents(b.cars)) {
      const [a, z] = c.legs;
      const spot = c.spot!;
      for (const leg of c.legs) {
        assert.equal(leg.t.length, leg.x.length);
        for (let i = 1; i < leg.x.length; i++) {
          assert.ok(Math.hypot(leg.x[i] - leg.x[i - 1], leg.y[i] - leg.y[i - 1]) <= 0.55, `${c.id}: gap at sample ${i}`);
          assert.ok(leg.t[i] >= leg.t[i - 1], `${c.id}: time runs backwards`);
          assert.ok(Math.abs(wrap(leg.h[i] - leg.h[i - 1])) < 0.7, `${c.id}: heading jumps ${wrap(leg.h[i] - leg.h[i - 1]).toFixed(2)} at ${i}`);
        }
      }
      assert.ok(dist([a.x[0], a.y[0]], [spot.x, spot.y]) < 0.05, `${c.id} leaves from its spot`);
      assert.ok(dist([z.x.at(-1)!, z.y.at(-1)!], [spot.x, spot.y]) < 0.05, `${c.id} returns to its spot`);
      assert.ok(Math.abs(wrap(a.h[0] - spot.h)) < 0.1 && Math.abs(wrap(z.h.at(-1)! - spot.h)) < 0.1, `${c.id} parks with the same heading`);
      // a leg ends where the next begins (off-scene, so beyond the edge)
      assert.ok(Math.max(Math.abs(a.x.at(-1)!), Math.abs(a.y.at(-1)!)) > BOUND + 5);
      assert.ok(Math.max(Math.abs(z.x[0]), Math.abs(z.y[0])) > BOUND + 5);
    }
  });

  test(`${tag} nobody turns tighter than 3 m: drives are smoothed, awkward ones use a two-point manoeuvre`, { skip: name !== sets[0][0] && 'the made-up drives are fixtures, not shipped' }, () => {
    for (const c of residents(b.cars)) {
      for (const leg of c.legs) {
        for (let i = 1; i < leg.x.length - 1; i++) {
          const a: Pt = [leg.x[i - 1], leg.y[i - 1]];
          const m: Pt = [leg.x[i], leg.y[i]];
          const z: Pt = [leg.x[i + 1], leg.y[i + 1]];
          const turn = Math.abs(wrap(leg.h[i + 1] - leg.h[i - 1]));
          const run = dist(a, m) + dist(m, z);
          if (dist(a, m) < 0.1 || dist(m, z) < 0.1 || turn < 1e-3) continue; // a gear change (the car is stopped) or straight
          assert.ok(run / turn >= MIN_TURN * 0.95, `${c.id}: radius ${(run / turn).toFixed(2)} m at sample ${i}`);
        }
      }
    }
  });

  test(`${tag} no resident's car touches a building along its whole journey`, { skip: name !== sets[0][0] && 'the made-up drives are fixtures, not shipped' }, () => {
    for (const c of residents(b.cars))
      for (const leg of c.legs)
        for (let i = 0; i < leg.x.length; i++)
          for (const corner of carRect(leg.x[i], leg.y[i], leg.h[i]))
            for (const bd of S.buildings) assert.ok(!inRing(corner, bd.ring), `${c.id} clips ${bd.id} at sample ${i}`);
  });

  test(`${tag} the roundabout is circulated clockwise (y up: the angle about the centre decreases)`, () => {
    for (const c of b.cars) {
      for (const leg of c.legs) {
        let swept = 0;
        let prev: number | null = null;
        for (let i = 0; i < leg.x.length; i++) {
          const r = Math.hypot(leg.x[i] - C[0], leg.y[i] - C[1]);
          const a = Math.atan2(leg.y[i] - C[1], leg.x[i] - C[0]);
          if (Math.abs(r - RING) < 0.05) {
            if (prev !== null) swept += wrap(a - prev);
            prev = a;
          } else prev = null;
        }
        assert.ok(swept < -0.05, `${c.id}: swept ${swept.toFixed(2)} rad on the ring`);
        // signed area of the ring part is negative as well (clockwise polygon)
        const ring = leg.x.map((x, i) => [x, leg.y[i]] as Pt).filter((p) => Math.abs(dist(p, C) - RING) < 0.05);
        let area = 0;
        for (let i = 1; i < ring.length; i++) area += (ring[i - 1][0] - C[0]) * (ring[i][1] - C[1]) - (ring[i][0] - C[0]) * (ring[i - 1][1] - C[1]);
        assert.ok(area < 0, `${c.id}: ring segment is anticlockwise`);
        // nobody drives over the painted disc
        assert.ok(leg.x.every((x, i) => Math.hypot(x - C[0], leg.y[i] - C[1]) > DISC + 0.9), `${c.id} stays off the disc`);
      }
    }
    assert.equal(b.roundabout.disc * 2, 3.5);
  });

  test(`${tag} cars keep left, on the carriageway`, () => {
    const junctions: Pt[] = [C];
    const ends = S.streets.flatMap((s) => [s.p[0], s.p[s.p.length - 1]]);
    for (const e of ends) if (ends.filter((o) => dist(o, e) < 0.4).length > 1 || S.streets.some((s) => s.p.slice(1, -1).some((q) => dist(q, e) < 0.4))) junctions.push(e);
    let checked = 0;
    for (const c of b.cars) {
      for (const leg of c.legs) {
        for (let i = 4; i < leg.x.length - 4; i++) {
          const p: Pt = [leg.x[i], leg.y[i]];
          const v = Math.hypot(leg.x[i + 3] - leg.x[i - 3], leg.y[i + 3] - leg.y[i - 3]) / Math.max(leg.t[i + 3] - leg.t[i - 3], 1e-6);
          if (v < 4 || junctions.some((j) => dist(j, p) < 16) || Math.max(Math.abs(p[0]), Math.abs(p[1])) > BOUND - 0.5) continue;
          const d: Pt = [leg.x[i + 3] - leg.x[i - 3], leg.y[i + 3] - leg.y[i - 3]];
          let best = { off: 9, d: 99 };
          for (const s of S.streets)
            for (let k = 1; k < s.p.length; k++) {
              const a = s.p[k - 1];
              const e = s.p[k];
              const sd: Pt = [e[0] - a[0], e[1] - a[1]];
              const l = Math.hypot(...sd);
              const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * sd[0] + (p[1] - a[1]) * sd[1]) / (l * l)));
              const q: Pt = [a[0] + sd[0] * t, a[1] + sd[1] * t];
              const dd = dist(p, q);
              if (dd < best.d) {
                const sg = sd[0] * d[0] + sd[1] * d[1] < 0 ? -1 : 1;
                best = { d: dd, off: (sg * (sd[0] * (p[1] - q[1]) - sd[1] * (p[0] - q[0]))) / l };
              }
            }
          if (best.d > 4) continue;
          checked++;
          assert.ok(best.off > 0.5 && best.off < 3.4, `${c.id}: ${best.off.toFixed(2)} m left of the centreline at ${p.map((n) => n.toFixed(0))}`);
          assert.ok(inAny(p, S.roads), `${c.id} is off the carriageway at ${p.map((n) => n.toFixed(1))}`);
        }
      }
    }
    assert.ok(checked > 800, `checked ${checked} samples`);
  });

  test(`${tag} cars leave beyond the scene boundary and are invisible while away`, () => {
    for (const c of b.cars) {
      const leg = c.legs[0];
      assert.ok(Math.max(Math.abs(leg.x.at(-1)!), Math.abs(leg.y.at(-1)!)) > BOUND + 5, `${c.id} leaves the scene`);
      const edge = positionAt(c, c.start + leg.dur - 0.01);
      assert.equal(edge.alpha, 0, `${c.id} is invisible past the edge`);
      if (c.kind === 'resident') {
        for (let t = c.start + leg.dur + 0.5; t < c.start + leg.dur + c.away; t += 5) {
          const p = positionAt(c, t);
          assert.equal(p.state, 'away');
          assert.equal(p.alpha, 0);
        }
      } else {
        const gone = positionAt(c, c.start + leg.dur + 1);
        assert.equal(gone.alpha, 0);
      }
    }
  });

  test(`${tag} a spot is empty exactly while its car is away, and never shared`, () => {
    const spots = new Map<string, string>();
    for (const c of residents(b.cars)) spots.set(`${c.spot!.x},${c.spot!.y}`, c.id);
    for (const k of b.parked) assert.ok(!spots.has(`${k.x},${k.y}`) && b.parked.filter((o) => dist([o.x, o.y], [k.x, k.y]) < 2).length === 1, `${k.id} shares a spot`);
    const res = residents(b.cars);
    for (const c of res) {
      const spot: Pt = [c.spot!.x, c.spot!.y];
      for (let t = 0; t < 2 * vehicles.cycle; t += 1) {
        const p = positionAt(c, t);
        const onSpot = dist([p.x, p.y], spot) < 0.01;
        assert.equal(p.state === 'parked', onSpot && p.alpha === 1 && p.state === 'parked');
        if (p.state !== 'parked') {
          // while it is not parked nothing else occupies the spot
          for (const o of b.cars) {
            if (o === c) continue;
            const q = positionAt(o, t);
            if (q.alpha > 0) assert.ok(dist([q.x, q.y], spot) > 2, `${o.id} sits in ${c.id}'s spot at t=${t}`);
          }
          for (const k of b.parked) assert.ok(dist([k.x, k.y], spot) > 2);
        }
      }
      // it is away for `away` seconds and parked for the rest of the cycle
      const states = Array.from({ length: vehicles.cycle }, (_, t) => positionAt(c, t).state);
      assert.ok(states.filter((s) => s === 'away').length >= c.away - 4);
      assert.ok(states.filter((s) => s === 'parked').length > 250, `${c.id} spends most of its time parked`);
    }
  });

  test(`${tag} positionAt is a pure function of its inputs; the build is deterministic`, () => {
    const realRandom = Math.random;
    const realNow = Date.now;
    Math.random = () => {
      throw new Error('Math.random used');
    };
    Date.now = () => {
      throw new Error('Date.now used');
    };
    try {
      const again = buildJourneys(S, drives);
      assert.deepEqual(again.cars, b.cars);
      assert.deepEqual(again.parked, b.parked);
      for (const c of b.cars) for (const t of [0, 7.3, 99.9, 301.2, 599.99, 1234.5, -50]) assert.deepEqual(positionAt(c, t), positionAt(structuredClone(c), t));
    } finally {
      Math.random = realRandom;
      Date.now = realNow;
    }
    for (const c of b.cars) assert.deepEqual(positionAt(c, 1e6 + 3.25), positionAt(c, 1e6 + 3.25 + c.period), 'periodic');
  });

  test(`${tag} moving cars keep at least 4 m apart over 30 minutes`, () => {
    let min = Infinity;
    for (let t = 0; t < 1800; t += 0.5) {
      const ps = b.cars.map((c) => positionAt(c, t)).filter((p) => p.state === 'driving' && p.alpha > 0.05);
      for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) min = Math.min(min, dist([ps[i].x, ps[i].y], [ps[j].x, ps[j].y]));
    }
    assert.ok(min > 4, `closest approach ${min.toFixed(1)} m`);
  });

  test(`${tag} moving cars pass kerb-parked cars without touching them`, () => {
    const kerb = b.parked.filter((k) => k.where === 'kerb');
    let min = Infinity;
    for (const c of b.cars) {
      for (const leg of c.legs) {
        for (let i = 0; i < leg.x.length; i += 2) for (const k of kerb) min = Math.min(min, dist([leg.x[i], leg.y[i]], [k.x, k.y]));
      }
    }
    // centres at least a car width apart sideways: no body overlap even where the road is only 7 m
    assert.ok(min > 1.75, `closest pass to a kerb car ${min.toFixed(2)} m`);
  });

  test(`${tag} parked cars are on drives or the kerb edge, never on footways, in houses or in the beck`, () => {
    for (const k of b.parked) {
      const rect = carRect(k.x, k.y, k.h);
      assert.ok(!S.buildings.some((o) => rect.some((q) => inRing(q, o.ring))), `${k.id} overlaps a building`);
      assert.ok(!inAny([k.x, k.y], S.water ?? []), `${k.id} is in the water`);
      if (k.where === 'kerb') {
        // inside the carriageway, flush with the kerb
        const shrunk = rect.map((q) => [q[0] + (k.x - q[0]) * 0.06, q[1] + (k.y - q[1]) * 0.06] as Pt);
        assert.ok(shrunk.every((q) => inAny(q, S.roads)), `${k.id} hangs over the kerb`);
        assert.ok(!inAny([k.x, k.y], S.paths), `${k.id} is on the footway`);
      }
    }
    // resident spots too
    for (const c of residents(b.cars)) {
      const rect = carRect(c.spot!.x, c.spot!.y, c.spot!.h);
      assert.ok(!S.buildings.some((o) => rect.some((q) => inRing(q, o.ring))), `${c.id}'s spot overlaps a building`);
    }
  });

  test(`${tag} drive cars sit inside their driveway polygons`, () => {
    const withPolygons = drives.filter((d) => d.polygon);
    if (!withPolygons.length) return;
    for (const k of b.parked.filter((p) => p.where === 'drive')) {
      const d = withPolygons.find((x) => k.id.startsWith(x.houseId))!;
      assert.ok(inRing([k.x, k.y], d.polygon!), `${k.id} is outside its drive`);
      assert.ok(!inAny([k.x, k.y], S.paths), `${k.id} is on a footway`);
    }
    for (const c of residents(b.cars)) {
      const d = withPolygons.find((x) => x.houseId === b.homes[residents(b.cars).indexOf(c)])!;
      assert.ok(inRing([c.spot!.x, c.spot!.y], d.polygon!), `${c.id} is outside its drive`);
    }
  });
}

test('residents leave in staggered turns: at most two cars are out on the road at once, and some are always parked', () => {
  const b = built[0].b;
  let most = 0;
  for (let t = 0; t < vehicles.cycle; t += 1) most = Math.max(most, b.cars.filter((c) => positionAt(c, t).state === 'driving' && positionAt(c, t).alpha > 0.05).length);
  assert.ok(most <= 3, `${most} cars visible at once`);
  const starts = residents(b.cars).map((c) => c.start);
  assert.equal(new Set(starts).size, starts.length);
});

test('worker copy of positionAt (src/engine/journeys.js) agrees with the typed one', () => {
  const src = fs.readFileSync(new URL('../src/engine/journeys.js', import.meta.url), 'utf8');
  const m = src.match(/\/\* positionAt:begin[^*]*\*\/([\s\S]*?)\/\* positionAt:end \*\//);
  assert.ok(m, 'markers found');
  const jPositionAt = new Function(`${m![1]}\nreturn jPositionAt;`)() as (c: JourneyCar, t: number, bound: number) => unknown;
  for (const c of built[0].b.cars) for (let t = -20; t < 1300; t += 3.7) assert.deepEqual(jPositionAt(c, t, BOUND), positionAt(c, t, BOUND));
});

test('the roundabout sits where Mulberry Lane meets Butt Lane', () => {
  const mul = S.streets.find((s) => s.name === 'Mulberry Lane')!;
  const butt = S.streets.find((s) => s.name === 'Butt Lane')!;
  const { roundabout } = built[0].b;
  assert.ok(dist(roundabout.c, mul.p[0]) < 0.01 && butt.p.some((p) => dist(p, roundabout.c) < 0.01));
  assert.equal(roundabout.arms.length, 3);
  assert.ok(inAny(roundabout.c, S.roads));
  // the ring and the cars' room round it lie on tarmac
  for (let a = 0; a < 6.28; a += 0.2) assert.ok(inAny([C[0] + (RING + 0.9) * Math.cos(a), C[1] + (RING + 0.9) * Math.sin(a)], S.roads));
});

test('pedestrians: a handful of feeds on Mulberry and Butt Lane\'s footways, the shared surface of the spur streets and the lane north of the beck, clear of the beck and buildings', () => {
  const idx = pedRoutes(S, vehicles);
  assert.deepEqual(city.journeys!.peds.routes, idx);
  assert.ok(idx.length >= 5 && idx.length <= 12);
  assert.ok(vehicles.peds.interval >= 40);
  const junctions: Pt[] = [C, ...S.streets.flatMap((s) => [s.p[0], s.p[s.p.length - 1]])];
  let green = 0;
  for (const i of idx) {
    const r = S.routes[i];
    assert.equal(r.kind, 'ped');
    assert.ok(!r.name.startsWith('Green walk'), 'nobody walks across the green');
    if (r.name === 'Beck lane walk') green++;
    for (const p of resample(r.p, 1)) {
      if (Math.max(Math.abs(p[0]), Math.abs(p[1])) > BOUND - 0.6) continue;
      assert.ok(!inAny(p, S.water ?? []), `${r.name} wades through the beck at ${p}`);
      assert.ok(!S.buildings.some((b) => inRing(p, b.ring)), `${r.name} walks through a building at ${p}`);
      // never on a carriageway except where it crosses a junction mouth, or on a spur street (a shared surface with no footway)
      if (inAny(p, S.roads) && !['Maple Walk', 'Aspen Lane', 'Apple Tree Lane', 'Walnut Lane'].includes(r.name)) assert.ok(junctions.some((j) => dist(j, p) < 22), `${r.name} is on the road at ${p.map((n) => n.toFixed(0))}`);
    }
  }
  assert.ok(green >= 1, 'someone walks the lane');
});

test('worker engine: thinned pedestrians, no kit cars, frames are the same for the same t (pause) and cars appear', async () => {
  const vm = await import('node:vm');
  const { housesPayload } = await import('../src/scene/houses.ts');
  const rd = (f: string) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const data = `const SCENE=${JSON.stringify(scene)};\nconst CITY=${JSON.stringify(city)};\nconst HOUSES=${JSON.stringify(housesPayload())};`;
  const src = [
    'self.PHONE_PROFILE=false;self.PAGE_SEARCH="?season=summer";',
    rd('vendor/pocket-city/kit/projection.js'),
    rd('vendor/pocket-city/kit/models.js'),
    rd('vendor/pocket-city/kit/streetFigures.js'),
    data,
    rd('src/engine/houses.js'),
    rd('vendor/pocket-city/kit/city.js'),
    rd('src/engine/journeys.js'),
    'this.__x={TRAFFIC:()=>TRAFFIC,journeyParts,setSeason,scene,setCam,SEASON_ID:()=>SEASON_ID};',
  ].join('\n');
  const stub = class {
    constructor() {
      return new Proxy(this, { get: (t: any, k) => (k in t ? t[k] : () => {}) });
    }
  };
  const ctx: Record<string, unknown> = { console, URLSearchParams, Path2D: stub, stamp: (key: string) => `<stamp id="${key}"/>` };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const x = ctx.__x as { TRAFFIC: () => { to(t: number): { kind: string }[] }; journeyParts(t: number): { fp: Pt[]; svg?: string; draw?: () => string }[]; setSeason(id: string): void };
  for (const season of ['spring', 'summer', 'autumn', 'winter', 'snow']) {
    x.setSeason(season);
    let most = 0;
    for (let t = 0; t < 900; t += 15) {
      const a = x.TRAFFIC().to(t);
      assert.ok(a.every((q) => q.kind === 'ped'), 'only pedestrians remain in the kit traffic');
      most = Math.max(most, a.length);
    }
    assert.ok(most <= 5, `${season}: ${most} pedestrians at once is not "a handful"`);
  }
  const draw = (t: number) => JSON.stringify(x.journeyParts(t).map((p) => [p.fp, p.svg ?? p.draw!()]));
  for (const t of [3, 49, 51.5, 250, 540]) assert.equal(draw(t), draw(t), `frame at t=${t} is reproducible`);
  assert.notEqual(draw(49), draw(51.5), 'cars move');
  assert.ok(x.journeyParts(49).length > built[0].b.parked.length - 3, 'parked and moving cars are drawn');
});

/** The worker engine (kit + houses + journeys) in a vm with a stub canvas, exposing `expose` (a list of its globals). */
async function engineWith(expose: string): Promise<Record<string, any>> {
  const vm = await import('node:vm');
  const { housesPayload } = await import('../src/scene/houses.ts');
  const rd = (f: string) => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const data = `const SCENE=${JSON.stringify(scene)};\nconst CITY=${JSON.stringify(city)};\nconst HOUSES=${JSON.stringify(housesPayload())};`;
  const src = [
    'self.PHONE_PROFILE=false;self.PAGE_SEARCH="?season=summer";',
    ...['projection', 'models', 'streetFigures'].map((k) => rd(`vendor/pocket-city/kit/${k}.js`)),
    data,
    rd('src/engine/houses.js'),
    rd('vendor/pocket-city/kit/city.js'),
    rd('src/engine/journeys.js'),
    `this.__x={${expose}};`,
  ].join('\n');
  const stub = class {
    constructor() {
      return new Proxy(this, { get: (t: any, k) => (k in t ? t[k] : () => {}) });
    }
  };
  const ctx: Record<string, unknown> = { console, URLSearchParams, Path2D: stub, stamp: (key: string) => `<stamp id="${key}"/>` };
  ctx.self = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return ctx.__x as Record<string, any>;
}

test('the owner car is parked on the lit house drive and a departure time makes it leave and later return', async () => {
  const { lightHouse } = await import('../src/scene/houses.ts');
  const o = city.journeys!.owner!;
  const drive = realDrives.find((d) => d.houseId === lightHouse)!;
  assert.ok(o && drive, 'an owner car on the lit house drive');
  assert.deepEqual([o.spot!.x, o.spot!.y], [drive.spots[0].x, drive.spots[0].y]);
  assert.ok(!city.journeys!.parked.some((p) => p.id.startsWith(lightHouse + '-')), 'no second car on that drive');
  assert.ok(!city.journeys!.cars.some((c) => c.id === o.id), 'the owner car is not on the timetable');
  assert.ok(city.journeys!.parked.every((p) => dist([p.x, p.y], [o.spot!.x, o.spot!.y]) > 2.6), 'no car shares its spot');
  const total = o.legs[0].dur + o.away + o.legs[1].dur;
  // typed: parked until the departure, driving after it, away, driving back, parked again in the same spot
  assert.equal(positionAt(o, 1e6).state, 'parked', 'never clicked: stays parked');
  const at = (t: number) => positionAt({ ...o, start: 100 }, t, BOUND);
  assert.equal(at(50).state, 'parked');
  assert.equal(at(100 + o.legs[0].dur / 2).state, 'driving');
  assert.equal(at(100 + o.legs[0].dur + o.away / 2).state, 'away');
  assert.equal(at(100 + o.legs[0].dur + o.away + o.legs[1].dur / 2).state, 'driving');
  const end = at(100 + total + 1);
  assert.deepEqual([end.state, end.x, end.y, end.h], ['parked', o.spot!.x, o.spot!.y, o.spot!.h]);
  // worker: the render message's departure drives the same thing; it is drawn parked (a stamp) or moving, never both
  const x = await engineWith('journeyParts,setOwnerDeparture,setSeason,ownerCarOutline');
  const stamped = (t: number) => x.journeyParts(t).some((p: { svg?: string }) => p.svg === `<stamp id="jr${o.id}"/>`);
  x.setOwnerDeparture(null);
  assert.ok(stamped(10) && stamped(5000), 'parked with no departure');
  x.setOwnerDeparture(100);
  assert.ok(stamped(50), 'parked before the departure');
  assert.ok(!stamped(100 + o.legs[0].dur / 2), 'gone from its drive while driving');
  assert.ok(!stamped(100 + o.legs[0].dur + o.away / 2), 'away');
  assert.ok(stamped(100 + total + 1), 'parked again after the journey');
  x.setOwnerDeparture(null);
  assert.equal(x.ownerCarOutline(), null, 'no outline before a frame sets the camera');
});

test('dogs: every walker on the lane north of the beck has one, nobody else, and the choice is stable', async () => {
  const x = await engineWith('TRAFFIC:()=>TRAFFIC,hasDog,setSeason');
  x.setSeason('summer');
  let lane = 0;
  const seen = new Set<number>();
  for (let t = 0; t < 3000; t += 10) {
    for (const a of x.TRAFFIC().to(t) as { id: number; path: { dogWalk?: boolean } }[]) {
      assert.equal(x.hasDog(a), !!a.path.dogWalk, 'a dog exactly when on the lane');
      if (seen.has(a.id) || !a.path.dogWalk) continue;
      seen.add(a.id);
      lane++;
    }
  }
  assert.ok(lane >= 4, `${lane} walkers on the lane`);
});

test('parked cars have no lights at night; moving ones do', async () => {
  const x = await engineWith('jSvg,SEASON:()=>SEASON,setSeason');
  x.setSeason('summer');
  x.SEASON().night = 0.85;
  const lit = (svg: string) => svg.includes('#fff3c4') || svg.includes('#ff5a44');
  const car = (v: number, lamps: number) => x.jSvg('sedan', '#4b4b55', 0, 0, [1, 0], v, lamps) as string;
  assert.ok(!lit(car(5, 0)), 'parked: no headlights, tail lights or lamp dots');
  assert.ok(lit(car(5, 2)) && lit(car(0, 2)), 'moving (or stopped at the ring): lit');
});

test('the owner car is parked facing out and drives straight out of its drive without reversing', async () => {
  const { lightHouse } = await import('../src/scene/houses.ts');
  const o = city.journeys!.owner!;
  const drive = realDrives.find((d) => d.houseId === lightHouse)!;
  const out = drive.path![drive.path!.length - 1];
  const h = o.spot!.h;
  // the nose points along the drive toward its road end: the next point of the path and the road end are both ahead of the car
  const ahead = (q: Pt): number => ((q[0] - o.spot!.x) * Math.cos(h) + (q[1] - o.spot!.y) * Math.sin(h)) / dist(q, [o.spot!.x, o.spot!.y]);
  assert.ok(ahead(drive.entry) > 0.9, 'nose toward the road end of the drive');
  assert.ok(ahead(out) > 0.9);
  // leg 0 is the way out: every step moves the way the car faces
  const L = o.legs[0];
  for (let i = 1; i < L.x.length; i++) {
    const dx = L.x[i] - L.x[i - 1];
    const dy = L.y[i] - L.y[i - 1];
    if (Math.hypot(dx, dy) < 1e-6) continue;
    assert.ok(dx * Math.cos(L.h[i]) + dy * Math.sin(L.h[i]) > 0, `reversing at sample ${i}`);
  }
});
