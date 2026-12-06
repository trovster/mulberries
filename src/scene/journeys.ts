/* Journeys: from the map (streets, roads) and the drives to timetables the render workers can sample.
   Pure and deterministic: no Math.random, no Date, no module state. The worker (src/engine/journeys.js) only reads the
   result (`CITY.journeys`) and evaluates `positionAt`, so every worker draws identical frames for the same t.

   Geometry (scene metres, x right, y up; headings in radians from +x):
   - UK: cars keep left. A car's lane is its street's centreline offset to the LEFT of its direction of travel
     (1.4 m on the 7 m estate roads, 2.2 m on the 9.5 m Butt Lane).
   - The Butt Lane mini roundabout is a ring (radius `RING`) around the junction of Butt Lane and Mulberry Lane. Cars
     circulate CLOCKWISE (decreasing angle with y up), enter by turning left off their lane and leave by turning left.
   - Drives: a nose-in car reverses out, stops, and drives off; it comes home forwards. A nose-out car drives out and
     reverses in. Either way it parks in the same spot with the same heading.
   A journey is chunks of path (drive, connector, lane, ring ...) merged into legs of ~0.5 m samples with a speed
   profile (corner and ring speed limits, acceleration, pauses at gear changes) giving each sample its time. */
import type { CityJourneys, JourneyCar, JourneyLeg, ParkedCar, Roundabout } from './types.ts';
import { vehicles, bodyColours, bodyModels } from './vehicles.ts';
import type { Arm, VehicleConfig } from './vehicles.ts';

export type Pt = [number, number];

/** What this module needs from a driveway record (houses.ts `Driveway` satisfies it; heading is in degrees). */
export interface DrivewayLike {
  houseId: string;
  spots: { x: number; y: number; heading: number }[];
  entry: Pt;
  path?: Pt[];
  polygon?: Pt[];
}

/** The parts of scene.json used here. */
export interface JourneyScene {
  meta: { half?: number; size: number };
  buildings: { id: string; ring: Pt[]; dw?: number; street?: string; obb?: { c: Pt; ax: Pt; L: number; W: number } }[];
  roads: Pt[][][];
  paths: Pt[][][];
  water?: Pt[][][];
  streets: { name: string; p: Pt[] }[];
  routes: { kind: string; name: string; p: Pt[] }[];
}

export const RING = 3.7;
export const DISC = 1.75;
export const LANE_ESTATE = 1.4;
export const LANE_BUTT = 2.2;
export const HALF_ESTATE = 3.5;
export const STEP = 0.45;
const TAU = Math.PI * 2;
const APPROACH = 8.5; // distance from the junction centre where a lane hands over to the ring connector
const CAR_L = 4.6;
const CAR_W = 1.86;

/* ---------- small geometry ---------- */
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const unit = (v: Pt): Pt => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};
const wrap = (a: number): number => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
const mod = (a: number, n: number): number => ((a % n) + n) % n;
const angleOf = (v: Pt): number => Math.atan2(v[1], v[0]);
const polar = (c: Pt, r: number, a: number): Pt => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];

export function inRing(p: Pt, r: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i];
    const b = r[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
/** Inside a polygon-with-holes group ([outer, ...holes]). */
export const inRings = (p: Pt, rs: Pt[][]): boolean => rs.reduce((c, r) => (inRing(p, r) ? !c : c), false);
export const inAny = (p: Pt, groups: Pt[][][]): boolean => groups.some((g) => inRings(p, g));

function segProject(p: Pt, a: Pt, b: Pt): { q: Pt; d: number; t: number } {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  const q: Pt = [a[0] + dx * t, a[1] + dy * t];
  return { q, d: dist(p, q), t };
}

/** Uniformly spaced points (at most `ds` apart) along a polyline, ends included. */
export function resample(pts: Pt[], ds: number = STEP): Pt[] {
  const clean = pts.filter((p, i) => !i || dist(p, pts[i - 1]) > 1e-6);
  if (clean.length < 2) return clean;
  const cum = [0];
  for (let i = 1; i < clean.length; i++) cum.push(cum[i - 1] + dist(clean[i], clean[i - 1]));
  const n = Math.max(1, Math.ceil(cum[cum.length - 1] / ds));
  const out: Pt[] = [];
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const s = (cum[cum.length - 1] * k) / n;
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const f = (s - cum[j]) / (cum[j + 1] - cum[j] || 1);
    out.push([clean[j][0] + (clean[j + 1][0] - clean[j][0]) * f, clean[j][1] + (clean[j + 1][1] - clean[j][1]) * f]);
  }
  return out;
}

/** The polyline moved `off` metres to the left of its direction of travel (mitred at the corners). */
export function offsetLeft(pts: Pt[], off: number): Pt[] {
  const clean = pts.filter((p, i) => !i || dist(p, pts[i - 1]) > 1e-6);
  const dirs = clean.slice(1).map((p, i) => unit(sub(p, clean[i])));
  const nrm = (d: Pt): Pt => [-d[1], d[0]];
  return clean.map((p, i) => {
    const a = dirs[Math.max(0, i - 1)];
    const b = dirs[Math.min(dirs.length - 1, i)];
    const na = nrm(a);
    const nb = nrm(b);
    const k = Math.max(0.35, 1 + na[0] * nb[0] + na[1] * nb[1]);
    return [p[0] + (off * (na[0] + nb[0])) / k, p[1] + (off * (na[1] + nb[1])) / k];
  });
}

/** Round the corners of a polyline with circular arcs (radius from the turn angle, cut back to fit the segments). */
export function fillet(pts: Pt[], radius: (turn: number) => number, share = 0.5): Pt[] {
  if (pts.length < 3) return pts.slice();
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const a = unit(sub(p, pts[i - 1]));
    const b = unit(sub(pts[i + 1], p));
    const th = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1])));
    if (th < 0.02 || th > 3.0) {
      out.push(p);
      continue;
    }
    const l0 = dist(p, pts[i - 1]) * share;
    const l1 = dist(pts[i + 1], p) * share;
    const t = Math.min(radius(th) * Math.tan(th / 2), l0, l1);
    const r = t / Math.tan(th / 2);
    const S: Pt = [p[0] - a[0] * t, p[1] - a[1] * t];
    const sgn = a[0] * b[1] - a[1] * b[0] > 0 ? 1 : -1;
    const c: Pt = [S[0] - a[1] * sgn * r, S[1] + a[0] * sgn * r];
    const a0 = Math.atan2(S[1] - c[1], S[0] - c[0]);
    const steps = Math.max(2, Math.ceil((r * th) / 0.3));
    for (let k = 0; k <= steps; k++) out.push(polar(c, r, a0 + (sgn * th * k) / steps));
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Smooth connector from p0 (moving along v0) to p1 (moving along v1): a cubic Bezier, tangent-continuous at both ends. */
export function bezier(p0: Pt, v0: Pt, p1: Pt, v1: Pt): Pt[] {
  const d = dist(p0, p1);
  const k = Math.max(0.42 * d, Math.min(d, 2.4));
  const c0: Pt = [p0[0] + v0[0] * k, p0[1] + v0[1] * k];
  const c1: Pt = [p1[0] - v1[0] * k, p1[1] - v1[1] * k];
  const n = Math.max(4, Math.ceil((d * 1.4) / 0.3));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * c0[0] + 3 * u * t * t * c1[0] + t * t * t * p1[0],
      u * u * u * p0[1] + 3 * u * u * t * c0[1] + 3 * u * t * t * c1[1] + t * t * t * p1[1],
    ]);
  }
  return out;
}

/** Tightest bend a car makes pulling out of or into a drive (metres). `easeBends` aims a little above it. */
export const MIN_TURN = 3;

const circumradius = (a: Pt, b: Pt, c: Pt): number => {
  const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  return cross < 1e-9 ? Infinity : (dist(a, b) * dist(b, c) * dist(a, c)) / (2 * cross);
};

/** The tightest bend of a path, sampled every STEP metres. */
export const tightestBend = (pts: Pt[]): number => {
  const p = resample(pts);
  let r = Infinity;
  for (let i = 1; i < p.length - 1; i++) r = Math.min(r, circumradius(p[i - 1], p[i], p[i + 1]));
  return r;
};

/** Relax a polyline until no bend is tighter than `rMin` metres. The first and last few samples stay put, so the car's
 *  heading at the parking spot and where it joins the lane are kept. Bends are cut a little inside, never pushed out. */
export function easeBends(pts: Pt[], rMin: number): Pt[] {
  const p = resample(pts, 0.3).map((q) => [q[0], q[1]] as Pt);
  const n = p.length;
  const pin = 2;
  const radius = circumradius;
  const tight = (i: number): boolean => ![1, 2, 3].every((k) => i - k < 0 || i + k >= n || radius(p[i - k], p[i], p[i + k]) >= rMin);
  const toward = (i: number, t: Pt): void => void (p[i] = [(p[i][0] + t[0]) / 2, (p[i][1] + t[1]) / 2]);
  for (let it = 0; it < 4000; it++) {
    let moved = false;
    for (let i = pin; i < n - pin; i++) {
      if (!tight(i)) continue;
      moved = true;
      toward(i, [(p[i - 1][0] + p[i + 1][0]) / 2, (p[i - 1][1] + p[i + 1][1]) / 2]);
    }
    if (!moved) break;
  }
  return p;
}

/** A pose-to-pose connector (p0 leaving along unit v0, arriving at p1 along unit v1): one circular arc between two straights
 *  where the two tangent lines meet ahead of both ends, otherwise the smooth Bezier. The arc is as wide as the straights allow. */
export function connect(p0: Pt, v0: Pt, p1: Pt, v1: Pt, radius = MIN_TURN + 0.4): Pt[] {
  const det = v0[0] * v1[1] - v0[1] * v1[0];
  const d = sub(p1, p0);
  const a = det ? (d[0] * v1[1] - d[1] * v1[0]) / det : -1; // p0 + a v0 = p1 - b v1
  const b = det ? (d[0] * v0[1] - d[1] * v0[0]) / det : -1;
  if (a < 0.5 || b < 0.5 || Math.abs(det) < 0.2) return bezier(p0, v0, p1, v1);
  const corner: Pt = [p0[0] + v0[0] * a, p0[1] + v0[1] * a];
  return resample(fillet([p0, corner, p1], () => radius, 1));
}

/** Push a path (resampled to 0.3 m) off the walls of buildings so a car's body clears them. The first two samples (the parking spot) stay put. */
export function keepClear(pts: Pt[], rings: Pt[][], gap: number): Pt[] {
  const p = resample(pts, 0.3).map((q) => [q[0], q[1]] as Pt);
  for (let i = 2; i < p.length; i++) {
    for (const r of rings) {
      let best: { q: Pt; d: number } | null = null;
      for (let k = 0; k < r.length; k++) {
        const e = segProject(p[i], r[k], r[(k + 1) % r.length]);
        if (!best || e.d < best.d) best = e;
      }
      if (best && best.d < gap && best.d > 1e-6) {
        const u = unit(sub(p[i], best.q));
        p[i] = [p[i][0] + u[0] * (gap - best.d), p[i][1] + u[1] * (gap - best.d)];
      }
    }
  }
  return p;
}

const turnRadius = (th: number): number => (th > 0.6 ? 5 : 60);

/* ---------- the street graph ---------- */
interface Graph {
  nodes: Pt[];
  adj: number[][];
}

function buildGraph(streets: { name: string; p: Pt[] }[]): { g: Graph; ids: Map<string, number[]> } {
  const g: Graph = { nodes: [], adj: [] };
  const node = (p: Pt): number => {
    let i = g.nodes.findIndex((q) => dist(p, q) < 0.35);
    if (i < 0) {
      i = g.nodes.length;
      g.nodes.push(p);
      g.adj.push([]);
    }
    return i;
  };
  const ids = new Map<string, number[]>();
  for (const s of streets) {
    const row = s.p.map(node);
    ids.set(s.name, row);
    for (let i = 1; i < row.length; i++) {
      if (row[i] === row[i - 1]) continue;
      g.adj[row[i]].push(row[i - 1]);
      g.adj[row[i - 1]].push(row[i]);
    }
  }
  return { g, ids };
}

/** Shortest distances and next hops towards `target` over the graph. */
function towards(g: Graph, target: number): { d: number[]; next: number[] } {
  const d = g.nodes.map(() => Infinity);
  const next = g.nodes.map(() => -1);
  d[target] = 0;
  const open = [target];
  while (open.length) {
    open.sort((a, b) => d[b] - d[a]);
    const u = open.pop() as number;
    for (const v of g.adj[u]) {
      const nd = d[u] + dist(g.nodes[u], g.nodes[v]);
      if (nd < d[v] - 1e-9) {
        d[v] = nd;
        next[v] = u;
        open.push(v);
      }
    }
  }
  return { d, next };
}

/* ---------- the world: roundabout, arms, routes ---------- */
export interface World {
  scene: JourneyScene;
  half: number;
  C: Pt;
  graph: Graph;
  ids: Map<string, number[]>;
  hops: { d: number[]; next: number[] };
  /** Butt Lane arms: centreline from the centre outwards, extended past the plate edge. */
  arm: Record<Arm, Pt[]>;
  armOut: Record<Arm, Pt[]>; // lane leaving the centre
  armIn: Record<Arm, Pt[]>; // lane arriving at the centre
  mulberry: Pt[]; // Mulberry Lane from the centre
}

const extend = (pts: Pt[], by: number): Pt[] => {
  const a = pts[pts.length - 2];
  const b = pts[pts.length - 1];
  const u = unit(sub(b, a));
  return [...pts, [b[0] + u[0] * by, b[1] + u[1] * by]];
};

function laneOf(centre: Pt[], off: number): Pt[] {
  return resample(fillet(offsetLeft(centre, off), turnRadius));
}

export function makeWorld(scene: JourneyScene): World {
  const butt = scene.streets.find((s) => s.name === 'Butt Lane');
  const mul = scene.streets.find((s) => s.name === 'Mulberry Lane');
  if (!butt || !mul) throw new Error('journeys: scene needs Butt Lane and Mulberry Lane');
  const C = mul.p[0];
  const ci = butt.p.reduce((best, p, i) => (dist(p, C) < dist(butt.p[best], C) ? i : best), 0);
  if (dist(butt.p[ci], C) > 1) throw new Error('journeys: Mulberry Lane does not start on Butt Lane');
  const a1 = extend(butt.p.slice(0, ci + 1).reverse(), 25);
  const a2 = extend(butt.p.slice(ci), 25);
  const west = a1[a1.length - 1][0] < a2[a2.length - 1][0] ? a1 : a2;
  const south = west === a1 ? a2 : a1;
  const arm: Record<Arm, Pt[]> = { west, south };
  const armOut = {} as Record<Arm, Pt[]>;
  const armIn = {} as Record<Arm, Pt[]>;
  for (const k of ['west', 'south'] as Arm[]) {
    armOut[k] = laneOf(arm[k], LANE_BUTT);
    armIn[k] = laneOf([...arm[k]].reverse(), LANE_BUTT);
  }
  const { g, ids } = buildGraph(scene.streets);
  const cNode = g.nodes.findIndex((q) => dist(q, C) < 0.35);
  return {
    scene,
    half: scene.meta.half ?? scene.meta.size / 2,
    C,
    graph: g,
    ids,
    hops: towards(g, cNode),
    arm,
    armOut,
    armIn,
    mulberry: mul.p,
  };
}

/** The roundabout as the worker paints it. */
export function roundaboutOf(w: World): Roundabout {
  const arms = (['west', 'south'] as Arm[]).map((k) => ({ u: unit(sub(w.arm[k][1], w.C)), w: 4.75 }));
  arms.push({ u: unit(sub(w.mulberry[1], w.C)), w: HALF_ESTATE });
  return { c: w.C, disc: DISC, ring: RING, arms };
}

interface Route {
  /** Centreline from just behind the drive's join to the centre (departure), extended a little past the join. */
  centre: Pt[];
  street: string;
  lane: number;
}

/** Street nearest a point (by centreline distance) and the projection on it. */
function nearestStreet(w: World, p: Pt): { name: string; seg: number; q: Pt; d: number } {
  let best = { name: '', seg: 0, q: p, d: Infinity };
  for (const s of w.scene.streets) {
    for (let i = 1; i < s.p.length; i++) {
      const r = segProject(p, s.p[i - 1], s.p[i]);
      if (r.d < best.d) best = { name: s.name, seg: i - 1, q: r.q, d: r.d };
    }
  }
  return best;
}

function routeFor(w: World, entry: Pt): Route {
  const near = nearestStreet(w, entry);
  const row = w.ids.get(near.name) as number[];
  const u = row[near.seg];
  const v = row[near.seg + 1];
  const P = near.q;
  const du = dist(P, w.graph.nodes[u]) + w.hops.d[u];
  const dv = dist(P, w.graph.nodes[v]) + w.hops.d[v];
  const viaU = du <= dv;
  const first = viaU ? u : v;
  const nodes: number[] = [first];
  while (w.hops.next[nodes[nodes.length - 1]] >= 0) nodes.push(w.hops.next[nodes[nodes.length - 1]]);
  const centre: Pt[] = [];
  /* a run-up of 4.5 m behind the entry along the street (on past `other` when that node is close: a finely drawn street), so the
     connector always has a straight to start from */
  const behind: Pt[] = [];
  let run = 0, at = P;
  for (let k = viaU ? near.seg + 1 : near.seg; k >= 0 && k < row.length && run < 4.5; k += viaU ? 1 : -1) {
    const nxt = w.graph.nodes[row[k]], l = dist(at, nxt);
    if (l < 0.05) continue;
    const f = Math.min(1, (4.5 - run) / l);
    behind.push([at[0] + (nxt[0] - at[0]) * f, at[1] + (nxt[1] - at[1]) * f]);
    run += l; at = nxt;
  }
  centre.push(...behind.filter((q) => dist(q, P) > 0.6).reverse());
  centre.push(P);
  for (const n of nodes) centre.push(w.graph.nodes[n]);
  const clean = centre.filter((p, i) => !i || dist(p, centre[i - 1]) > 0.05);
  const butt = near.name === 'Butt Lane';
  return { centre: clean, street: near.name, lane: butt ? LANE_BUTT : LANE_ESTATE };
}

/* ---------- motion: chunks -> legs ---------- */
interface Chunk {
  pts: Pt[];
  rev: boolean;
  vmax: number;
}
const chunk = (pts: Pt[], rev: boolean, vmax: number): Chunk => ({ pts, rev, vmax });

const A_ACC = 1.6;
const A_BRAKE = 2.4;
const A_SIDE = 2.4;

function speedProfile(vmax: number[], ds: number[], v0: number, v1: number): number[] {
  const n = vmax.length;
  const v = vmax.slice();
  v[0] = Math.min(v0, v[0]);
  for (let i = 1; i < n; i++) v[i] = Math.min(v[i], Math.sqrt(v[i - 1] * v[i - 1] + 2 * A_ACC * ds[i - 1]));
  v[n - 1] = Math.min(v[n - 1], v1);
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] * v[i + 1] + 2 * A_BRAKE * ds[i]));
  return v;
}

/** Merge chunks (a new segment at every change between forward and reverse), give every sample a heading and a time. */
export function assemble(chunks: Chunk[], startRest: boolean, endRest: boolean, pause: number): JourneyLeg {
  const segs: { pts: Pt[]; vmax: number[]; rev: boolean }[] = [];
  for (const c of chunks) {
    const pts = resample(c.pts);
    const last = segs[segs.length - 1];
    if (last) {
      const gap = dist(last.pts[last.pts.length - 1], pts[0]);
      if (gap > 0.6) throw new Error(`journey chunks are not connected (${gap.toFixed(2)} m)`);
    }
    if (last && last.rev === c.rev) {
      const gap = dist(last.pts[last.pts.length - 1], pts[0]);
      for (let i = gap < 0.05 ? 1 : 0; i < pts.length; i++) {
        last.pts.push(pts[i]);
        last.vmax.push(c.vmax);
      }
    } else {
      segs.push({ pts: pts.slice(), vmax: pts.map(() => c.vmax), rev: c.rev });
    }
  }
  const T: number[] = [];
  const X: number[] = [];
  const Y: number[] = [];
  const H: number[] = [];
  let clock = 0;
  segs.forEach((s, si) => {
    const n = s.pts.length;
    const th: number[] = [];
    for (let i = 0; i < n; i++) {
      let a = Math.max(0, i - 1);
      let b = Math.min(n - 1, i + 1);
      while (a > 0 && dist(s.pts[a], s.pts[b]) < 1e-6) a--;
      while (b < n - 1 && dist(s.pts[a], s.pts[b]) < 1e-6) b++;
      th.push(Math.atan2(s.pts[b][1] - s.pts[a][1], s.pts[b][0] - s.pts[a][0]));
    }
    const cum = [0];
    for (let i = 1; i < n; i++) cum.push(cum[i - 1] + dist(s.pts[i], s.pts[i - 1]));
    const lim = s.vmax.map((vm, i) => {
      const lo = Math.max(0, i - 3);
      const hi = Math.min(n - 1, i + 3);
      const kappa = Math.abs(wrap(th[hi] - th[lo])) / Math.max(cum[hi] - cum[lo], 0.8);
      return Math.min(vm, Math.sqrt(A_SIDE / Math.max(kappa, 1e-3)));
    });
    const ds = cum.slice(1).map((c, i) => c - cum[i]);
    const lastSeg = si === segs.length - 1;
    const v = speedProfile(lim, ds, si === 0 ? (startRest ? 0 : lim[0]) : 0, lastSeg ? (endRest ? 0 : lim[n - 1]) : 0);
    if (si > 0) clock += pause;
    for (let i = 0; i < n; i++) {
      if (i > 0) clock += (2 * ds[i - 1]) / Math.max(v[i] + v[i - 1], 0.4);
      T.push(Math.round(clock * 100) / 100);
      X.push(Math.round(s.pts[i][0] * 100) / 100);
      Y.push(Math.round(s.pts[i][1] * 100) / 100);
      H.push(Math.round(wrap(th[i] + (s.rev ? Math.PI : 0)) * 1000) / 1000);
    }
  });
  return { dur: T[T.length - 1], t: T, x: X, y: Y, h: H };
}

/* ---------- pose at a time ---------- */
export interface Pose {
  x: number;
  y: number;
  h: number;
  state: 'parked' | 'driving' | 'away';
  /** 0 when not drawn (away, or at the plate edge), 1 when fully drawn. */
  alpha: number;
  /** Speed, m/s. */
  v: number;
}

const hidden: Pose = { x: 0, y: 0, h: 0, state: 'away', alpha: 0, v: 0 };

function sampleLeg(leg: JourneyLeg, u: number, bound: number): Pose {
  const t = leg.t;
  let lo = 0;
  let hi = t.length - 1;
  while (hi - lo > 1) {
    const m = (hi + lo) >> 1;
    if (t[m] <= u) lo = m;
    else hi = m;
  }
  const dt = t[hi] - t[lo];
  const f = dt > 1e-9 ? Math.max(0, Math.min(1, (u - t[lo]) / dt)) : 0;
  const x = leg.x[lo] + (leg.x[hi] - leg.x[lo]) * f;
  const y = leg.y[lo] + (leg.y[hi] - leg.y[lo]) * f;
  const h = leg.h[lo] + wrap(leg.h[hi] - leg.h[lo]) * f;
  const v = dt > 1e-9 ? Math.hypot(leg.x[hi] - leg.x[lo], leg.y[hi] - leg.y[lo]) / dt : 0;
  const edge = bound - Math.max(Math.abs(x), Math.abs(y));
  const alpha = Math.max(0, Math.min(1, (edge - 1.5) / 4.5));
  return { x, y, h, state: 'driving', alpha, v };
}

/* positionAt:begin  (src/engine/journeys.js carries a copy of this function; tests/journeys.test.ts runs both) */
/** Where a car is at time t (seconds, any value). A pure function of its arguments. */
export function positionAt(car: JourneyCar, t: number, bound = 125): Pose {
  const u = mod(t - car.start, car.period);
  const a = car.legs[0];
  if (u < a.dur) return sampleLeg(a, u, bound);
  if (car.kind === 'through') return hidden;
  const b = car.legs[1];
  const w = u - a.dur - car.away;
  if (w < 0) return hidden;
  if (w < b.dur) return sampleLeg(b, w, bound);
  const s = car.spot as { x: number; y: number; h: number };
  return { x: s.x, y: s.y, h: s.h, state: 'parked', alpha: 1, v: 0 };
}
/* positionAt:end */

/* ---------- parked cars ---------- */
export const carRect = (x: number, y: number, h: number, L = CAR_L, W = CAR_W): Pt[] => {
  const c = Math.cos(h);
  const s = Math.sin(h);
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([a, b]) => [x + (c * L * a) / 2 - (s * W * b) / 2, y + (s * L * a) / 2 + (c * W * b) / 2] as Pt);
};

/** Stable pseudo-random number in [0, 1) from a string. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

export const KERB_OFFSET = HALF_ESTATE - CAR_W / 2 - 0.1;

/** On-street parking along Mulberry Lane: nudged along the street until clear of drive mouths and junctions. */
export function kerbCars(w: World, drives: DrivewayLike[], cfg: VehicleConfig): ParkedCar[] {
  const street = w.scene.streets.find((s) => s.name === cfg.kerb.street);
  if (!street) throw new Error('journeys: kerb street missing');
  const pts = street.p;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i], pts[i - 1]));
  const at = (s: number): { p: Pt; d: Pt } => {
    let i = 1;
    while (i < pts.length - 1 && cum[i] < s) i++;
    const d = unit(sub(pts[i], pts[i - 1]));
    const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1]);
    return { p: [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f], d };
  };
  const junctions = w.scene.streets
    .filter((s) => s.name !== street.name)
    .flatMap((s) => [s.p[0], s.p[s.p.length - 1]])
    .filter((p) => pts.some((q) => dist(p, q) < 0.4));
  const clear = (p: Pt, others: Pt[], mind: number): boolean => others.every((q) => dist(p, q) > mind);
  const entries = drives.map((d) => d.entry);
  const placed: Pt[] = [];
  const out: ParkedCar[] = [];
  cfg.kerb.cars.forEach((k, i) => {
    for (let n = 0; n < 40; n++) {
      const s = k.s + (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 2.5;
      if (s < 22 || s > cum[cum.length - 1] - 8) continue;
      const { p: c, d } = at(s);
      const f: Pt = [d[0] * k.dir, d[1] * k.dir];
      const p: Pt = [c[0] - f[1] * KERB_OFFSET, c[1] + f[0] * KERB_OFFSET];
      if (!clear(p, entries, 4.4) || !clear(c, junctions, 9)) continue;
      if (!clear(p, placed, 7)) continue;
      // the whole body must sit on the carriageway (road edges bend at corners and junction mouths)
      const body = carRect(p[0], p[1], angleOf(f)).map((q): Pt => [q[0] + (p[0] - q[0]) * 0.04, q[1] + (p[1] - q[1]) * 0.04]);
      if (!body.every((q) => inAny(q, w.scene.roads))) continue;
      placed.push(p);
      const m = (hash('kerb' + i) * 997) | 0;
      out.push({ id: 'kerb-' + i, x: p[0], y: p[1], h: angleOf(f), model: bodyModels[m % bodyModels.length], colour: bodyColours[(m >> 3) % bodyColours.length], where: 'kerb' });
      return;
    }
    throw new Error('journeys: no room for kerb car ' + i);
  });
  return out;
}

/** Bend a lane away from kerb-parked cars on its left, a little towards the centreline and back (smooth, ~9 m either side). */
function dodge(lane: Pt[], kerb: ParkedCar[]): Pt[] {
  return lane.map((p, i) => {
    const a = lane[Math.max(0, i - 1)];
    const b = lane[Math.min(lane.length - 1, i + 1)];
    const d = unit(sub(b, a));
    let shift = 0;
    for (const k of kerb) {
      const kd: Pt = [Math.cos(k.h), Math.sin(k.h)];
      if (d[0] * kd[0] + d[1] * kd[1] < 0.5) continue;
      const rel = sub(p, [k.x, k.y]);
      const along = Math.abs(rel[0] * kd[0] + rel[1] * kd[1]);
      const lat = Math.abs(rel[0] * kd[1] - rel[1] * kd[0]);
      if (lat > 3.6 || along > 9) continue;
      const w = Math.max(0, Math.min(1, (9 - along) / 3.5));
      shift = Math.max(shift, 0.8 * w * w * (3 - 2 * w));
    }
    return shift ? ([p[0] + d[1] * shift, p[1] - d[0] * shift] as Pt) : p;
  });
}

/* ---------- building a journey ---------- */
const deg = (a: number): number => (a * Math.PI) / 180;

const firstWithin = (lane: Pt[], C: Pt, d: number): number => {
  const i = lane.findIndex((p) => dist(p, C) <= d);
  if (i < 1) throw new Error('journeys: lane never reaches the junction');
  return i;
};
const firstBeyond = (lane: Pt[], C: Pt, d: number): number => {
  const i = lane.findIndex((p) => dist(p, C) >= d);
  if (i < 0) throw new Error('journeys: lane never leaves the junction');
  return i;
};
const nearest = (pts: Pt[], p: Pt): number => pts.reduce((b, q, i) => (dist(q, p) < dist(pts[b], p) ? i : b), 0);
const tangentAt = (pts: Pt[], i: number): Pt => unit(sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]));

/** Connectors and the clockwise ring between the end of `inPts` and the start of `outPts`. */
function viaRing(inPts: Pt[], outPts: Pt[], C: Pt, vRing: number): Chunk[] {
  const Pa = inPts[inPts.length - 1];
  const hA = unit(sub(Pa, inPts[inPts.length - 2]));
  const Pb = outPts[0];
  const hB = unit(sub(outPts[1], Pb));
  const lead = 0.7;
  const phiC = angleOf(sub(Pa, C)) - lead;
  const phiX = angleOf(sub(Pb, C)) + lead;
  let sweep = mod(phiC - phiX, TAU);
  if (sweep > TAU - 0.5) sweep = 0;
  const clockwise = (phi: number): Pt => [Math.sin(phi), -Math.cos(phi)];
  const Pc = polar(C, RING, phiC);
  const Pd = polar(C, RING, phiC - sweep);
  const ring: Pt[] = [];
  const n = Math.max(2, Math.ceil((RING * sweep) / 0.3));
  for (let i = 0; i <= n; i++) ring.push(polar(C, RING, phiC - (sweep * i) / n));
  return [
    chunk(bezier(Pa, hA, Pc, clockwise(phiC)), false, 5),
    chunk(ring, false, vRing),
    chunk(bezier(Pd, clockwise(phiC - sweep), Pb, hB), false, 5),
  ];
}

function driveGeometry(d: DrivewayLike, spotIndex: number, faceOut = false): { spot: { x: number; y: number; h: number }; pts: Pt[]; noseIn: boolean } {
  const sp = d.spots[spotIndex];
  const S: Pt = [sp.x, sp.y];
  const E = d.entry;
  const rest = (d.path ?? []).filter((p) => dist(p, E) < dist(S, E) - 2.2 && dist(p, S) > 2.2);
  const toward = unit(sub(rest.length ? rest[0] : E, S));
  const h = faceOut ? Math.atan2(toward[1], toward[0]) : deg(sp.heading); // faceOut: nose toward the road end, whatever the inventory says
  const hd: Pt = [Math.cos(h), Math.sin(h)];
  const noseIn = hd[0] * toward[0] + hd[1] * toward[1] < 0;
  const lead = noseIn ? -1 : 1;
  const A: Pt = [S[0] + hd[0] * 2.6 * lead, S[1] + hd[1] * 2.6 * lead];
  // a spot right at the road edge has no room for the straight run: A would be past the drive mouth
  const poly = [S, ...(dist(S, A) < dist(S, E) - 0.8 ? [A] : []), ...rest.filter((p) => dist(p, A) > 1.5), E];
  const smooth = resample(fillet(poly, () => 2.5));
  return { spot: { x: sp.x, y: sp.y, h }, pts: smooth, noseIn };
}

interface Ctx {
  w: World;
  cfg: VehicleConfig;
  kerb: ParkedCar[];
}

function buildResident(ctx: Ctx, pc: VehicleConfig['pool'][number], d: DrivewayLike, faceOut = false): JourneyCar {
  const { w, cfg } = ctx;
  const { spot, pts: drive, noseIn } = driveGeometry(d, 0, faceOut);
  const route = routeFor(w, d.entry);
  const E = d.entry;
  const oE = unit(sub(drive[drive.length - 1], drive[drive.length - 2]));
  const depLane = dodge(laneOf(route.centre, route.lane), ctx.kerb);
  const arrLane = dodge(laneOf([...route.centre].reverse(), route.lane), ctx.kerb);
  const speed = pc.speed;
  let out: Arm = pc.out;
  let back: Arm = pc.back;
  if (route.street === 'Butt Lane') {
    // a drive on the south arm: going on from the south arm and coming back to it would be a full lap
    if (out === 'south') out = 'west';
    if (back === 'south') back = 'west';
  }

  /* out */
  const ie = nearest(depLane, E);
  const iPa = firstWithin(depLane, w.C, APPROACH);
  const iq = noseIn ? Math.max(0, ie - 13) : Math.max(Math.min(depLane.length - 3, ie + 13), Math.min(depLane.length - 3, ie + 18, iPa - 3)); // a longer run-up lets the car swing out on a wide arc
  if (iq >= iPa - 2) throw new Error(`journeys: drive of ${d.houseId} is too close to the roundabout`);
  const Dq = tangentAt(depLane, iq);
  const conn = connect(E, oE, depLane[iq], noseIn ? [-Dq[0], -Dq[1]] : Dq);
  const laneA = depLane.slice(iq, iPa + 1);
  const outLane = w.armOut[out];
  const outPts = outLane.slice(firstBeyond(outLane, w.C, APPROACH));
  const vDrive = noseIn ? 1.8 : 2.8;
  /* A nose-out car whose drive turns too sharply for a 3 m arc makes a two-point manoeuvre: it backs straight out of its
     spot to T, stops, then pulls forward on a wide arc; coming home it reverses in to T, stops, and drives forward into the spot. */
  const rings = w.scene.buildings.map((b) => b.ring);
  const ease = (p: Pt[]): Pt[] => {
    let q = easeBends(p, MIN_TURN + 0.4);
    for (let k = 0; k < 3; k++) q = easeBends(keepClear(q, rings, 1.6), MIN_TURN + 0.4);
    return q;
  };
  const T: Pt = [spot.x - Math.cos(spot.h) * 2.5, spot.y - Math.sin(spot.h) * 2.5];
  const shunt = !noseIn && tightestBend(ease([...drive, ...conn.slice(1)])) < MIN_TURN - 0.1;
  const outDrive = shunt ? [chunk([drive[0], T], true, 1.8), chunk(ease([T, ...drive, ...conn.slice(1)]), false, vDrive)] : [chunk(ease([...drive, ...conn.slice(1)]), noseIn, vDrive)];
  const legA = assemble(
    [...outDrive, chunk(laneA, false, speed), ...viaRing(laneA, outPts, w.C, 3.6), chunk(outPts, false, speed + 1.5)],
    true,
    false,
    cfg.pause,
  );

  /* back */
  const inLane = w.armIn[back];
  const inPts = inLane.slice(0, firstWithin(inLane, w.C, APPROACH) + 1);
  const iB = firstBeyond(arrLane, w.C, APPROACH);
  const ie2 = nearest(arrLane, E);
  const iq2 = noseIn ? Math.max(iB + 2, ie2 - 13) : Math.min(arrLane.length - 3, ie2 + 18);
  if (iq2 <= iB + 1) throw new Error(`journeys: drive of ${d.houseId} is too close to the roundabout`);
  const laneB = arrLane.slice(iB, iq2 + 1);
  const D2 = tangentAt(arrLane, iq2);
  const intoDrive: Pt = [-oE[0], -oE[1]];
  const conn2 = connect(arrLane[iq2], noseIn ? D2 : [-D2[0], -D2[1]], E, intoDrive);
  const driveIn = [...drive].reverse();
  const legB = assemble(
    [chunk(inPts, false, speed + 1.5), ...viaRing(inPts, laneB, w.C, 3.6), chunk(laneB, false, speed), ...(shunt ? [chunk(ease([...conn2, ...driveIn.slice(1), T]), true, vDrive), chunk([T, drive[0]], false, 1.8)] : [chunk(ease([...conn2, ...driveIn.slice(1)]), !noseIn, vDrive)])],
    false,
    true,
    cfg.pause,
  );
  return { id: pc.id, kind: 'resident', model: pc.model, colour: pc.colour, period: cfg.cycle, start: 0, away: pc.away, spot, legs: [legA, legB] };
}

function buildThrough(ctx: Ctx, tc: VehicleConfig['through'][number]): JourneyCar {
  const { w, cfg } = ctx;
  const inLane = w.armIn[tc.from];
  const outLane = w.armOut[tc.to];
  const inPts = inLane.slice(0, firstWithin(inLane, w.C, APPROACH) + 1);
  const outPts = outLane.slice(firstBeyond(outLane, w.C, APPROACH));
  const leg = assemble([chunk(inPts, false, tc.speed), ...viaRing(inPts, outPts, w.C, 3.8), chunk(outPts, false, tc.speed)], false, false, cfg.pause);
  return { id: tc.id, kind: 'through', model: tc.model, colour: tc.colour, period: tc.every, start: 0, away: 0, legs: [leg] };
}

/* ---------- timetable ---------- */
const DT = 0.5;

/** Pick each car's start so that no two moving cars come within `clear` metres of each other over the whole cycle. */
export function schedule(cars: JourneyCar[], cfg: VehicleConfig, targets: number[], bound: number): void {
  const N = Math.round(cfg.cycle / DT);
  const trace = (c: JourneyCar): { x: Float64Array; y: Float64Array; on: Uint8Array } => {
    const x = new Float64Array(N);
    const y = new Float64Array(N);
    const on = new Uint8Array(N);
    const base = { ...c, start: 0 };
    for (let k = 0; k < N; k++) {
      const p = positionAt(base, k * DT, bound);
      x[k] = p.x;
      y[k] = p.y;
      on[k] = p.state === 'driving' && p.alpha > 0.05 ? 1 : 0;
    }
    return { x, y, on };
  };
  const placed: { tr: ReturnType<typeof trace>; shift: number }[] = [];
  // ponytail: at most MAXC cars on the road at once is a greedy cap, not a search; raise it if cars must be added
  const MAXC = 3;
  const load = new Uint8Array(N);
  cars.forEach((car, ci) => {
    const tr = trace(car);
    const target = targets[ci];
    const cand = Array.from({ length: Math.round(cfg.cycle / 2) }, (_, i) => i * 2).sort((a, b) => {
      const da = Math.min(mod(a - target, cfg.cycle), mod(target - a, cfg.cycle));
      const db = Math.min(mod(b - target, cfg.cycle), mod(target - b, cfg.cycle));
      return da - db || a - b;
    });
    const room = (shift: number, clear: number): boolean => {
      const sk = Math.round(shift / DT);
      for (let k = 0; k < N; k++) if (tr.on[mod(k - sk, N)] && load[k] >= MAXC) return false;
      for (const o of placed) {
        for (let k = 0; k < N; k++) {
          const m = mod(k - sk, N);
          if (!tr.on[m]) continue;
          const j = mod(k - o.shift, N);
          if (!o.tr.on[j]) continue;
          if (Math.hypot(tr.x[m] - o.tr.x[j], tr.y[m] - o.tr.y[j]) < clear) return false;
        }
      }
      return true;
    };
    for (let clear = cfg.clear; clear >= 5; clear--) {
      const pick = cand.find((s) => room(s, clear));
      if (pick !== undefined) {
        car.start = pick;
        for (let k = 0; k < N; k++) if (tr.on[mod(k - Math.round(pick / DT), N)]) load[k]++;
        placed.push({ tr, shift: Math.round(pick / DT) });
        return;
      }
    }
    throw new Error('journeys: no clear start for ' + car.id);
  });
}

/* ---------- pedestrians ---------- */
export function pedRoutes(scene: JourneyScene, cfg: VehicleConfig): number[] {
  return cfg.peds.routes.map(([name, nth]) => {
    let seen = 0;
    const i = scene.routes.findIndex((r) => r.kind === 'ped' && r.name === name && seen++ === nth);
    if (i < 0) throw new Error(`journeys: no pedestrian route "${name}" #${nth}`);
    return i;
  });
}

/* ---------- placeholder drives (used only if the house inventory has none) ---------- */
/** PLACEHOLDER: a nose-in space in front of each house, from the building footprints. houses.ts supplies the real ones. */
export function placeholderDriveways(scene: JourneyScene): DrivewayLike[] {
  const w = makeWorld(scene);
  const out: DrivewayLike[] = [];
  scene.buildings
    .filter((b) => (b.dw ?? 0) > 0 && b.obb)
    .forEach((b, i) => {
      const { c, ax, L, W } = b.obb as NonNullable<typeof b.obb>;
      const near = nearestStreet(w, c);
      const f = unit(sub(near.q, c));
      const axes: [Pt, number][] = [
        [ax, L / 2],
        [[-ax[1], ax[0]], W / 2],
      ];
      const [axis, he] = axes.reduce((m, a) => (Math.abs(a[0][0] * f[0] + a[0][1] * f[1]) > Math.abs(m[0][0] * f[0] + m[0][1] * f[1]) ? a : m));
      const sg = axis[0] * f[0] + axis[1] * f[1] > 0 ? 1 : -1;
      const fr: Pt = [axis[0] * sg, axis[1] * sg];
      const free = near.d - he - HALF_ESTATE - 1.8;
      if (free < 5.4) return;
      const S: Pt = [c[0] + fr[0] * (he + 3.1), c[1] + fr[1] * (he + 3.1)];
      const E: Pt = [near.q[0] - fr[0] * HALF_ESTATE, near.q[1] - fr[1] * HALF_ESTATE];
      const h = (Math.atan2(-fr[1], -fr[0]) * 180) / Math.PI;
      if (carRect(S[0], S[1], deg(h)).some((q) => scene.buildings.some((o) => inRing(q, o.ring)))) return;
      out.push({ houseId: 'placeholder-' + String(i + 1).padStart(2, '0'), spots: [{ x: S[0], y: S[1], heading: h }], entry: E, path: [S, E] });
    });
  return out;
}

/* ---------- the whole thing ---------- */
export interface JourneyBuild extends CityJourneys {
  /** Houses whose car makes journeys (residents), in pool order. */
  homes: string[];
}

/** Seconds the owner's car waits (start) and cycle length (period) while nobody has clicked it: far longer than any journey, so it stays parked. */
export const NEVER = -1e8;
export const ONCE = 1e9;

export function buildJourneys(scene: JourneyScene, drives: DrivewayLike[], cfg: VehicleConfig = vehicles, ownerHouse?: string): JourneyBuild {
  const w = makeWorld(scene);
  const bound = w.half;
  const kerb = kerbCars(w, drives, cfg);
  const ctx: Ctx = { w, cfg, kerb };

  /* homes: for each pool car the drive on its street at the given fraction along it */
  const used = new Set<string>();
  const ownerDrive = ownerHouse ? drives.find((d) => d.houseId === ownerHouse) : undefined;
  if (ownerDrive) used.add(ownerDrive.houseId);
  const homes: DrivewayLike[] = cfg.pool.map((pc) => {
    const pts = (w.scene.streets.find((s) => s.name === pc.street) as { p: Pt[] }).p;
    const row = drives
      .map((d) => ({ d, n: nearestStreet(w, d.entry) }))
      .filter((e) => e.n.name === pc.street && !used.has(e.d.houseId))
      .map((e) => {
        let s = 0;
        for (let i = 0; i < e.n.seg; i++) s += dist(pts[i], pts[i + 1]);
        return { d: e.d, s: s + dist(pts[e.n.seg], e.n.q) };
      })
      .sort((a, b) => a.s - b.s);
    if (!row.length) throw new Error('journeys: no drive on ' + pc.street);
    const pick = row[Math.min(row.length - 1, Math.floor(pc.at * row.length))].d;
    used.add(pick.houseId);
    return pick;
  });

  const cars: JourneyCar[] = [...cfg.through.map((t) => buildThrough(ctx, t)), ...cfg.pool.map((pc, i) => buildResident(ctx, pc, homes[i]))];
  let owner: JourneyCar | undefined;
  if (ownerDrive) {
    const o = cfg.owner;
    owner = { ...buildResident(ctx, { ...o, street: '', at: 0 }, ownerDrive, true), start: NEVER, period: ONCE };
  }
  const targets = [...cfg.through.map((_, i) => 40 + (i * cfg.cycle) / cfg.through.length / 2), ...cfg.pool.map((_, i) => 12 + (i * cfg.cycle) / cfg.pool.length)];
  for (const c of cars) {
    if (c.kind === 'resident' && c.legs[0].dur + c.away + c.legs[1].dur > cfg.cycle - 60) throw new Error(c.id + ' does not fit the cycle');
  }
  schedule(cars, cfg, targets, bound);

  /* permanently parked cars on the other drives */
  const parked: ParkedCar[] = [...kerb];
  const taken: Pt[] = [...cars, ...(owner ? [owner] : [])].flatMap((c) => (c.spot ? [[c.spot.x, c.spot.y] as Pt] : []));
  for (const d of drives) {
    if (used.has(d.houseId)) continue;
    if (hash(d.houseId) >= cfg.parkedShare) continue;
    const m = (hash('car' + d.houseId) * 9973) | 0;
    d.spots.forEach((sp, i) => {
      if (i > 0 && hash('second' + d.houseId) > 0.3) return;
      // guard only: the inventory keeps every pair of spots at least 2.6 m apart (tests/houses.test.ts), so real data never hits this
      if (taken.some((q) => dist(q, [sp.x, sp.y]) < 2.6)) return;
      taken.push([sp.x, sp.y]);
      parked.push({
        id: `${d.houseId}-${i}`,
        x: sp.x,
        y: sp.y,
        h: deg(sp.heading),
        model: bodyModels[(m + i) % bodyModels.length],
        colour: bodyColours[((m >> 2) + i * 3) % bodyColours.length],
        where: 'drive',
      });
    });
  }
  return {
    bound,
    roundabout: roundaboutOf(w),
    cars,
    ...(owner ? { owner } : {}),
    parked,
    peds: { routes: pedRoutes(scene, cfg), interval: cfg.peds.interval },
    homes: homes.map((h) => h.houseId),
  };
}
