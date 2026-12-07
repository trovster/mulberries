/* Gardens: the private land of the estate is cut into one plot per house (and its garage) once, on a 0.25 m raster, and the plots
   give the lawns and the fences.

   1. Each house gets a search rectangle in its group frame (side and rear reach to the neighbouring building, footway or road, or a
      few metres of open land; front garden out to the street). Every cell inside one or more rectangles, not under a road, footway,
      water or public green, belongs to the plot whose house or garage is nearest: so back-to-back gardens meet on the midline, and
      two gardens never overlap.
   2. Lawn = the cells of a plot, cut around drives and the street, traced into outlines (holes included) and straightened.
   3. Fence = every boundary between two plots, and between a plot and open land, a road or a footway (0.25 m clear of it): each
      boundary exactly once, behind the front building line only (front gardens stay open-plan; a side garden facing a street stays
      open up to the house's rear corner, where the street fence starts), not beside a side garage (the fence starts at the garage's
      rear wall) and not within 0.25 m of a drive. Drives are relabelled to their house's plot so a fence runs along each edge, small
      enclosed pockets are absorbed into the plot they touch, and short free-ended stubs are dropped. The boundaries are chains of cell edges, split where three
      or more areas meet (T-junctions and corners are shared vertices), straightened with Douglas-Peucker and cut into panels.
   Pure and deterministic; the worker engine (src/engine/houses.js) draws what this returns. */
import type { Driveway, Frame, Garage, Gardens, Group, House, Pt } from './types.ts';
import { add, dot, inRings, inside, nearestOnRings, ribbon, sub, unit } from './geometry.ts';

export interface Ground {
  half: number;
  roads: Pt[][][];
  paths: Pt[][][];
  water?: Pt[][][];
  lawns: { kind: string; r: Pt[][] | Pt[] }[];
  /** Hedges that are a garden boundary (`border`): ribbons that count as street for the lawns, and need no fence beside them. */
  hedges?: Pt[][][];
  /** The site plan's red outlines: a house inside one keeps its plot inside it. */
  parcels?: Pt[][];
  /** Land no plot may reach into (south of the estate's south boundary). */
  cut?: Pt[][];
  /** The estate's south boundary line: one continuous fence along it, whatever the plots do. */
  south?: Pt[];
  /** Hand fences: polylines to add (cut round buildings and drives) and boxes [x0, y0, x1, y1] that remove every panel whose middle lies in them. */
  fenceAdd?: Pt[][];
  fenceCut?: [number, number, number, number][];
}

/** Plot of the house where the fence runs on from the garage out to the road along the house line (the angled house by the roundabout). */
export const HOUSE_LINE_FENCES = ['plot-03'];

/** Shared garages that stand on the party line of their pair: the boundary between the two gardens runs along the garage's rear wall, so the
    garage and its drive lie on the first owner's side and the two fences meet the ends of that wall (gm1, plot-21 and plot-22). */
export const LINE_AT_GARAGE: string[] = [];   // none among the plan's garages (g01 to g52)

/** Garages that count as standing in the rear garden although they start within SIDE_GARAGE of the house's rear wall: fences meet their side
    walls (ga1, on the Apple Tree Lane block, door to Mulberry Lane). */
export const REAR_GARAGES: string[] = [];

/** Plot to the garage where its garden ends: the rear reach stops at the garage's nearest corner, so the closing fence runs from the garden's
    side fence to the garage's rear wall instead of the lawn wrapping round the garage (gw1, plot-59). */
export const REAR_STOPS: Record<string, string> = {};

const CELL = 0.125;   // the Mask raster
const G = 0.25;       // the plot raster
const PANEL = 2.4;
const NEAR_RING = [0.4, 0.75].flatMap((r) => Array.from({ length: 8 }, (_, k) => [r * Math.cos((k * Math.PI) / 4), r * Math.sin((k * Math.PI) / 4)] as Pt));
const STUB = 2.5;         // m: a fence piece shorter than this with a free end hanging off a junction is a stray stub and is dropped
const POCKET = 80;        // m2: the largest pocket of open land shut in by plots (more of its edge plot than street) that is shared out
const SIDE_GARAGE = 1.5;   // a garage whose front starts less than this behind the house's rear wall is 'beside' it
const NEAR_DRIVE = 0.2;   // a fence keeps this far off a drive's edge (the relabelled boundary is only 0.15 m off it at a 90 degree bend, so 0.3 left gaps there)
const SIDE_REACH = 9;   // m: a garden side open to the south boundary within this runs on to it
const FRONT_MARGIN = 1;   // fences start this far behind the front wall

/** A square raster of 0.125 m cells over the plot, filled from polygons (even-odd scanlines) and optionally grown. */
class Mask {
  half: number;
  n: number;
  a: Uint8Array;
  constructor(half: number) {
    this.half = half;
    this.n = Math.round((half * 2) / CELL);
    this.a = new Uint8Array(this.n * this.n);
  }
  ix(v: number): number {
    return Math.floor((v + this.half) / CELL);
  }
  fill(rings: Pt[][]): void {
    let y0 = Infinity, y1 = -Infinity;
    for (const r of rings) for (const p of r) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (let j = Math.max(0, this.ix(y0)); j <= Math.min(this.n - 1, this.ix(y1)); j++) {
      const y = -this.half + (j + 0.5) * CELL, xs: number[] = [];
      for (const r of rings) for (let i = 0; i < r.length; i++) {
        const a = r[i], b = r[(i + 1) % r.length];
        if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, this.ix(xs[k] + CELL / 2 - 1e-9)); i <= Math.min(this.n - 1, this.ix(xs[k + 1] - CELL / 2 + 1e-9)); i++) this.a[j * this.n + i] = 1;
    }
  }
  /** Grow the filled area by `cells` in every direction (a box, two passes). */
  grow(cells: number): void {
    const { n, a } = this, t = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (a[j * n + i]) for (let k = Math.max(0, i - cells); k <= Math.min(n - 1, i + cells); k++) t[j * n + k] = 1;
    a.fill(0);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (t[j * n + i]) for (let k = Math.max(0, j - cells); k <= Math.min(n - 1, j + cells); k++) a[k * n + i] = 1;
  }
  at(p: Pt): boolean {
    return this.atXY(p[0], p[1]);
  }
  atXY(x: number, y: number): boolean {
    const i = this.ix(x), j = this.ix(y);
    return i < 0 || j < 0 || i >= this.n || j >= this.n || this.a[j * this.n + i] === 1;
  }
}

/** Outlines of the filled cells of an sN x dN grid (cell i,j spans i..i+1, j..j+1): closed loops of lattice points, outer rings and holes alike (for even-odd fills). */
function traceCells(c: Uint8Array, sN: number, dN: number): [number, number][][] {
  const on = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < sN && j < dN && c[j * sN + i] === 1;
  const next = new Map<number, number[]>(), V = (i: number, j: number): number => j * (sN + 1) + i;
  const edge = (a: number, b: number): void => void (next.get(a)?.push(b) ?? next.set(a, [b]));
  for (let j = 0; j < dN; j++) for (let i = 0; i < sN; i++) {
    if (!on(i, j)) continue;
    if (!on(i, j - 1)) edge(V(i, j), V(i + 1, j));
    if (!on(i + 1, j)) edge(V(i + 1, j), V(i + 1, j + 1));
    if (!on(i, j + 1)) edge(V(i + 1, j + 1), V(i, j + 1));
    if (!on(i - 1, j)) edge(V(i, j + 1), V(i, j));
  }
  const loops: [number, number][][] = [];
  for (const [start] of next) {
    while (next.get(start)?.length) {
      const loop: [number, number][] = [];
      for (let v = start; ; ) {
        loop.push([v % (sN + 1), Math.floor(v / (sN + 1))]);
        v = next.get(v)!.pop()!;
        if (v === start) break;
      }
      loops.push(loop);
    }
  }
  return loops;
}

/** Douglas-Peucker on an open polyline: the end points stay, points within `eps` of the chord go. */
function straighten(pts: Pt[], eps: number): Pt[] {
  const a = pts[0], b = pts[pts.length - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let k = 0, dmax = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i], d = L > 1e-9 ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (d > dmax) { dmax = d; k = i; }
  }
  return dmax > eps ? [...straighten(pts.slice(0, k + 1), eps).slice(0, -1), ...straighten(pts.slice(k), eps)] : [a, b];
}

/** The same on a closed ring (split at the point farthest from the first). */
function simplify(ring: Pt[], eps: number): Pt[] {
  if (ring.length < 4) return ring;
  let f = 0;
  for (let i = 1; i < ring.length; i++) if (Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]) > Math.hypot(ring[f][0] - ring[0][0], ring[f][1] - ring[0][1])) f = i;
  return [...straighten(ring.slice(0, f + 1), eps).slice(0, -1), ...straighten([...ring.slice(f), ring[0]], eps).slice(0, -1)];
}

const at = (F: Frame, s: number, d: number): Pt => [F.origin[0] + F.along[0] * s - F.front[0] * d, F.origin[1] + F.along[1] * s - F.front[1] * d];
const ringOf = (F: Frame, s0: number, s1: number, d0: number, d1: number): Pt[] => [at(F, s0, d0), at(F, s1, d0), at(F, s1, d1), at(F, s0, d1)];
const asPolys = (l: { r: Pt[][] | Pt[] }): Pt[][] => (Array.isArray(l.r[0][0]) ? (l.r as Pt[][]) : [l.r as Pt[]]);
/** A point in a frame: s along the front, d back from the front wall. */
const loc = (F: Frame, p: Pt): Pt => { const v = sub(p, F.origin); return [dot(v, F.along), -dot(v, F.front)]; };

/** A building rectangle in its frame, owned by plot `plot` (0-based). */
interface Part { F: Frame; s0: number; s1: number; d0: number; d1: number; plot: number; garage: Garage | null; box: number[]; side?: boolean }
const rectDist = (P: Part, p: Pt): number => { const [s, d] = loc(P.F, p); return Math.hypot(Math.max(P.s0 - s, 0, s - P.s1), Math.max(P.d0 - d, 0, d - P.d1)); };

export function buildGardens(ground: Ground, houses: House[], groups: Group[], garages: Garage[], driveways: Driveway[]): Gardens {
  const grp = new Map(groups.map((g) => [g.id, g]));
  const solid = [...ground.roads, ...ground.paths, ...(ground.water ?? []), ...(ground.hedges ?? []), ...ground.lawns.filter((l) => /grass|wood|recreation|basin/.test(l.kind)).map(asPolys)];
  const bbox = (r: Pt[]): [number, number, number, number] => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
  const inBox = (q: Pt, b: number[]): boolean => q[0] >= b[0] && q[0] <= b[2] && q[1] >= b[1] && q[1] <= b[3];

  /* every house unit and garage as a ring, with who owns it */
  const blds: { ring: Pt[]; box: number[]; owners: string[]; garage: boolean }[] = [];
  for (const h of houses) {
    const F = grp.get(h.group)!.frame, r = ringOf(F, h.unit.s0, h.unit.s1, 0, F.depth);
    blds.push({ ring: r, box: bbox(r), owners: [h.id], garage: false });
  }
  for (const g of garages) {
    const r = ringOf(g.frame, 0, g.frame.width, 0, g.frame.depth);
    blds.push({ ring: r, box: bbox(r), owners: g.owners, garage: true });
  }
  const streetBoxes = solid.map((p) => ({ p, b: bbox(p.flat()) }));

  /** Distance along a ray to the first foreign building (kind 'b') or road, footway, water or green (kind 'p'). */
  const cast = (p: Pt, dir: Pt, mine: (o: { owners: string[]; garage: boolean }) => boolean, max = 14): { g: number; kind: 'b' | 'p' | null } => {
    for (let t = 0.25; t <= max; t += t < 6 ? 0.25 : 0.5) {
      const q = add(p, dir, t);
      for (const o of blds) if (!mine(o) && inBox(q, o.box) && inside(q, o.ring)) return { g: t, kind: 'b' };
      for (const s of streetBoxes) if (inBox(q, s.b) && inRings(q, s.p)) return { g: t, kind: 'p' };
    }
    return { g: Infinity, kind: null };
  };

  const mineOf = (h: House) => (o: { owners: string[]; garage: boolean }): boolean => o.owners.includes(h.id) || (!o.garage && grp.get(h.group)!.members.includes(o.owners[0]));

  /* pass 1: the search rectangle of every house, as extents in its group frame (s: side to side, d: back from the front wall, -sb the street) */
  interface Plot { h: House; F: Frame; D: number; pL: number; pR: number; dB: number; sb: number; open: boolean; own: Garage[]; gSide: number }
  const plots: Plot[] = [];
  const parts: Part[] = [];
  for (const h of houses) {
    const F = grp.get(h.group)!.frame, D = F.depth, u = h.unit;
    const own = garages.filter((g) => g.owners[0] === h.id);   // a shared garage belongs to the first owner's plot
    const gp = own.flatMap((g) => ringOf(g.frame, 0, g.frame.width, 0, g.frame.depth).map((p) => loc(F, p)));
    const sLo = Math.min(u.s0, ...gp.map((p) => p[0])), sHi = Math.max(u.s1, ...gp.map((p) => p[0])), dRear = Math.max(D, ...gp.map((p) => p[1]));
    const mine = mineOf(h);
    const side = (from: number, dir: 1 | -1): number => {   // reach from the wall to the neighbouring building or footway
      let g = Infinity, kind: 'b' | 'p' | null = null;
      for (const k of [0.25, 0.5, 0.75]) {
        const r = cast(at(F, from, D * k), [F.along[0] * dir, F.along[1] * dir], mine);
        if (r.g < g) { g = r.g; kind = r.kind; }
      }
      return kind === 'b' ? Math.min(g, 7) : kind === 'p' ? Math.max(0.6, Math.min(g + 0.3, 3.5)) : 3.5;
    };
    const party = { l: u.s0 > 0.05, r: u.s1 < F.width - 0.05 };
    // a garage stands on the boundary: the plot ends just beyond it on that side
    let pL = party.l ? u.s0 : sLo - (sLo < u.s0 - 0.5 ? 0.6 : side(sLo, -1)), pR = party.r ? u.s1 : sHi + (sHi > u.s1 + 0.5 ? 0.6 : side(sHi, 1));
    for (const g of own.filter((x) => LINE_AT_GARAGE.includes(x.id))) {   // the party line runs on to the garage's rear wall
      const gs = ringOf(g.frame, 0, g.frame.width, 0, g.frame.depth).map((q) => loc(F, q)[0]);
      if (party.r) pR = Math.max(pR, Math.max(...gs) + 0.15);
      if (party.l) pL = Math.min(pL, Math.min(...gs) - 0.15);
    }
    // rear reach: the most any of three rays finds (the building or footway behind, where the Voronoi cut or the footway ends the plot), or 8 m of open land
    let dB = dRear + 2.5, open = false;
    for (const s of [pL + 0.5, (pL + pR) / 2, pR - 0.5]) {
      const r = cast(at(F, s, dRear), [-F.front[0], -F.front[1]], mine, 32);
      if (r.kind === 'b') dB = Math.max(dB, dRear + r.g);
      else if (r.kind === 'p' && r.g <= 18) dB = Math.max(dB, dRear + r.g + 0.3);
      else open = true;
    }
    if (open) dB = Math.max(dB, D + 8);
    // the street ahead: the farthest of three rays (a street edge that is not square to the front would leave a strip of the rear garden next door in front of this house)
    const front = [u.s0 + 0.3, (u.s0 + u.s1) / 2, u.s1 - 0.3].map((s) => cast(at(F, s, 0), F.front, () => true, 25)).reduce((a, b) => (b.g > a.g && b.kind === 'p' ? b : a));
    const gSide = own.length ? own.map((g) => loc(F, g.frame.origin)[0]).reduce((a, b) => a + b, 0) / own.length : 0;
    plots.push({ h, F, D, pL, pR, dB, sb: front.kind === 'p' ? front.g + 0.3 : 6, open, own, gSide });
    const idx = plots.length - 1, box = (r: Pt[]): number[] => bbox(r);
    parts.push({ F, s0: u.s0, s1: u.s1, d0: 0, d1: D, plot: idx, garage: null, box: box(ringOf(F, u.s0, u.s1, 0, D)) });
    for (const g of own) parts.push({ F: g.frame, s0: 0, s1: g.frame.width, d0: 0, d1: g.frame.depth, plot: idx, garage: g, box: box(ringOf(g.frame, 0, g.frame.width, 0, g.frame.depth)), side: Math.min(...ringOf(g.frame, 0, g.frame.width, 0, g.frame.depth).map((q) => loc(F, q)[1])) < D + SIDE_GARAGE && !REAR_GARAGES.includes(g.id) }); // a garage level with the house, not out in the rear garden
  }

  /* pass 2: gardens that end in open land end on one line along their row (the estate's south and east edges are continuous) */
  const rows = new Map<string, Plot[]>();
  for (const p of plots) if (p.open) {
    const k = p.h.street + '/' + Math.round(p.h.front.angle / 25);
    rows.set(k, [...(rows.get(k) ?? []), p]);
  }
  for (const row of rows.values()) {
    const R = row[0].F, mid = (p: Plot): Pt => at(p.F, (p.pL + p.pR) / 2, p.dB);
    const deep = Math.max(...row.map((p) => -dot(sub(mid(p), R.origin), R.front)));
    for (const p of row) {
      const m = mid(p), shift = deep + dot(sub(m, R.origin), R.front);
      p.dB += shift / Math.max(0.5, Math.abs(dot(p.F.front, R.front)));
    }
  }

  if (ground.south) {   // a garden that ends in open land within 20 m of the south boundary runs on to it: the boundary fence is its rear fence (no second fence, no bare strip between)
    const line = ground.south;
    for (const p of plots) {
      let reach = Infinity, shut = false;
      for (const s of [p.pL + 0.5, (p.pL + p.pR) / 2, p.pR - 0.5]) {
        const o = at(p.F, s, p.dB), d: Pt = [-p.F.front[0], -p.F.front[1]];
        for (let i = 0; i + 1 < line.length; i++) {   // ray o + t d against segment line[i]..line[i+1]
          const a = line[i], v = sub(line[i + 1], a), den = d[0] * v[1] - d[1] * v[0];
          if (Math.abs(den) < 1e-9) continue;
          const w = sub(a, o), t = (w[0] * v[1] - w[1] * v[0]) / den, u = (w[0] * d[1] - w[1] * d[0]) / den;
          if (u >= 0 && u <= 1 && t >= -3) reach = Math.min(reach, Math.max(0, t));
        }
        const hit = cast(o, d, mineOf(p.h), 32);   // a building (another garden's house or garage) before the line: this garden does not reach it
        if (hit.kind === 'b' && hit.g < reach + 0.5) shut = true;
      }
      if (!shut && reach <= 20) p.dB += reach + 1.5;
      // the same sideways, for a garden that has no party wall on that side (the end of a row, or a detached house): its side runs to the boundary fence too (plot-34)
      for (const [sgn, free] of [[-1, p.pL < p.h.unit.s0 - 0.01 || p.h.unit.s0 < 0.05], [1, p.pR > p.h.unit.s1 + 0.01 || p.h.unit.s1 > p.F.width - 0.05]] as const) {
        if (!free) continue;
        let side = Infinity, blockedSide = false;
        for (const dd of [0.25, 0.5, 0.75]) {
          const o = at(p.F, sgn < 0 ? p.pL : p.pR, p.D * dd), d: Pt = [p.F.along[0] * sgn, p.F.along[1] * sgn];
          for (let i = 0; i + 1 < line.length; i++) {
            const a = line[i], v = sub(line[i + 1], a), den = d[0] * v[1] - d[1] * v[0];
            if (Math.abs(den) < 1e-9) continue;
            const w = sub(a, o), t = (w[0] * v[1] - w[1] * v[0]) / den, u = (w[0] * d[1] - w[1] * d[0]) / den;
            if (u >= 0 && u <= 1 && t >= 0) side = Math.min(side, t);
          }
          const hit = cast(o, d, mineOf(p.h), 32);
          if (hit.kind === 'b' && hit.g < side + 0.5) blockedSide = true;
        }
        if (!blockedSide && side <= SIDE_REACH) { if (sgn < 0) p.pL -= side + 1.5; else p.pR += side + 1.5; }
      }
    }
  }

  for (const [id, gid] of Object.entries(REAR_STOPS)) {
    const p = plots.find((x) => x.h.id === id), g = garages.find((x) => x.id === gid);
    if (p && g) p.dB = Math.min(p.dB, Math.min(...ringOf(g.frame, 0, g.frame.width, 0, g.frame.depth).map((q) => loc(p.F, q)[1])));
  }

  /* what grass must avoid, what a fence must keep 0.25 m clear of */
  const solidM = new Mask(ground.half), lawnCut = new Mask(ground.half), driveM = new Mask(ground.half), nearSolid = new Mask(ground.half);
  for (const p of solid) solidM.fill(p);
  lawnCut.a.set(solidM.a);
  nearSolid.a.set(solidM.a);
  for (const d of driveways) { lawnCut.fill([ribbon(d.path, 2.2)]); driveM.fill([d.polygon]); }
  nearSolid.grow(2);
  const hedgeM = new Mask(ground.half);   // 0.5 m round a border hedge: the hedge is the boundary, no fence beside it
  for (const p of ground.hedges ?? []) hedgeM.fill(p);
  hedgeM.grow(4);
  /** Within 0.75 m of a road, footway, water or green: a side boundary this close faces the street (sampled on two rings, the raster is 0.125 m). */
  const nearStreet = (p: Pt): boolean => NEAR_RING.some(([x, y]) => solidM.atXY(p[0] + x, p[1] + y));
  const driveBoxes = driveways.map((d) => ({ d, b: bbox(d.polygon).map((v, i) => v + (i < 2 ? -0.3 : 0.3)) }));
  const nearDrive = (p: Pt): boolean => driveBoxes.some(({ d, b }) => inBox(p, b) && (inside(p, d.polygon) || polyDist(p, d.polygon) < NEAR_DRIVE));
  const polyDist = (p: Pt, r: Pt[]): number => {
    let m = Infinity;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], v = sub(b, a), w = sub(p, a), t = Math.max(0, Math.min(1, dot(w, v) / (dot(v, v) || 1)));
      m = Math.min(m, Math.hypot(p[0] - a[0] - v[0] * t, p[1] - a[1] - v[1] * t));
    }
    return m;
  };

  /* pass 3: label the raster: each cell inside any search rectangle goes to the plot with the nearest building */
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const rects = plots.map((p) => ringOf(p.F, p.pL, p.pR, -p.sb, p.dB));
  for (const r of rects) for (const q of r) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
  x0 = Math.floor(x0 / G) * G - G; y0 = Math.floor(y0 / G) * G - G;
  const W = Math.ceil((x1 - x0) / G) + 2, H = Math.ceil((y1 - y0) / G) + 2;
  const lab = new Int16Array(W * H), best = new Float32Array(W * H).fill(Infinity), bld = new Uint8Array(W * H);
  const centre = (i: number, j: number): Pt => [x0 + (i + 0.5) * G, y0 + (j + 0.5) * G];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (solidM.atXY(x0 + (i + 0.5) * G, y0 + (j + 0.5) * G)) lab[j * W + i] = -1;
  const parcel = plots.map((pl) => {   // the plan's red outline round this house, if any
    const fp = pl.h.footprint, c: Pt = [fp.reduce((a, q) => a + q[0], 0) / fp.length, fp.reduce((a, q) => a + q[1], 0) / fp.length];
    return (ground.parcels ?? []).find((r) => inside(c, r)) ?? null;
  });
  const cutBoxes = (ground.cut ?? []).map((r) => ({ r, b: bbox(r) }));
  plots.forEach((pl, k) => {
    const b = bbox(rects[k]), mine = parts.filter((P) => P.plot === k);
    for (let j = Math.max(0, Math.floor((b[1] - y0) / G)); j <= Math.min(H - 1, Math.ceil((b[3] - y0) / G)); j++) for (let i = Math.max(0, Math.floor((b[0] - x0) / G)); i <= Math.min(W - 1, Math.ceil((b[2] - x0) / G)); i++) {
      const c = centre(i, j), n = j * W + i;
      if (lab[n] < 0) continue;
      if (parcel[k] && !inside(c, parcel[k]!)) continue;
      if (cutBoxes.some(({ r, b }) => inBox(c, b) && inside(c, r))) continue;
      const [s, d] = loc(pl.F, c);
      if (s < pl.pL || s > pl.pR || d < -pl.sb || d > pl.dB) continue;
      let dist = Infinity;
      for (const P of mine) dist = Math.min(dist, rectDist(P, c));
      if (dist === 0) bld[n] = 1;
      if (dist < best[n]) { best[n] = dist; lab[n] = k + 1; }
    }
  });

  /* a drive belongs to its house's plot, with 0.6 m either side: the boundary with the neighbour then runs along the drive's edge (so a drive
     through a rear garden, or beside a neighbour's side garden, is fenced from it) instead of down its middle, where no fence can stand */
  for (const d of driveways) {
    const k = houses.findIndex((h) => h.id === d.houseId) + 1, r = ribbon(d.path, 4), b = bbox(r);
    for (let j = Math.max(0, Math.floor((b[1] - y0) / G)); j <= Math.min(H - 1, Math.ceil((b[3] - y0) / G)); j++) for (let i = Math.max(0, Math.floor((b[0] - x0) / G)); i <= Math.min(W - 1, Math.ceil((b[2] - x0) / G)); i++) {
      const n = j * W + i;
      if (lab[n] >= 0 && !bld[n] && inside(centre(i, j), r)) lab[n] = k;
    }
  }

  /* land cut off from its house by a road or footway is nobody's: keep only the cells joined to a building cell of the same plot */
  {
    const seen = new Uint8Array(W * H), todo: number[] = [];
    for (let n = 0; n < W * H; n++) if (bld[n] && lab[n] > 0) { seen[n] = 1; todo.push(n); }
    while (todo.length) {
      const n = todo.pop()!, i = n % W, j = (n - i) / W;
      for (const m of [i > 0 ? n - 1 : -1, i < W - 1 ? n + 1 : -1, j > 0 ? n - W : -1, j < H - 1 ? n + W : -1]) if (m >= 0 && !seen[m] && lab[m] === lab[n]) { seen[m] = 1; todo.push(m); }
    }
    for (let n = 0; n < W * H; n++) if (lab[n] > 0 && !seen[n]) lab[n] = 0;
  }

  /* thin strips (3 cells or less) of one area inside another, and strips of open land up to 7 m across between two plots, are
     absorbed or shared out, so no double fence stands round a sliver or bare ground */
  {
    const SLIVER = 3, RUN = 28;
    const sweep = (len: number, other: number, idx: (a: number, b: number) => number, gap: boolean): void => {
      const fill: [number, number][] = [];
      for (let b = 0; b < other; b++) for (let a = 0; a < len; a++) {
        const x = lab[idx(a, b)];
        let e = a;
        while (e < len && lab[idx(e, b)] === x) e++;
        const l = a > 0 ? lab[idx(a - 1, b)] : -1, r = e < len ? lab[idx(e, b)] : -1, w = e - a;
        if (!gap && x > 0 && l >= 0 && r >= 0 && w <= SLIVER) for (let k = a; k < e; k++) fill.push([idx(k, b), l > 0 ? l : r]);
        else if (gap && x === 0 && l > 0 && r > 0 && w <= RUN) for (let k = a; k < e; k++) fill.push([idx(k, b), k - a < w / 2 ? l : r]);
        a = e - 1;
      }
      for (const [n, l] of fill) if (!bld[n]) lab[n] = l;
    };
    for (const gap of [true, false, false]) {
      sweep(W, H, (a, b) => b * W + a, gap);
      sweep(H, W, (a, b) => a * W + b, gap);
    }
  }

  /* a pocket of open land shut in by plots, drives and footways (not touching the edge of the raster, under POCKET m2) belongs to the plot it
     touches most, so no fence is left standing round bare ground between two drives */
  {
    const seen = new Uint8Array(W * H);
    for (let n0 = 0; n0 < W * H; n0++) {
      if (seen[n0] || lab[n0] !== 0) continue;
      const cells = [n0], touch = new Map<number, number>();
      let edge = false, street = 0;
      seen[n0] = 1;
      for (let q = 0; q < cells.length; q++) {
        const n = cells[q], i = n % W, j = (n - i) / W;
        if (i === 0 || j === 0 || i === W - 1 || j === H - 1) edge = true;
        for (const m of [i > 0 ? n - 1 : -1, i < W - 1 ? n + 1 : -1, j > 0 ? n - W : -1, j < H - 1 ? n + W : -1]) {
          if (m < 0) continue;
          if (lab[m] === 0 && !seen[m]) { seen[m] = 1; cells.push(m); }
          else if (lab[m] > 0) touch.set(lab[m], (touch.get(lab[m]) ?? 0) + 1);
          else if (lab[m] < 0) street++;
        }
      }
      const plotEdge = [...touch.values()].reduce((a, b) => a + b, 0);
      if (edge || cells.length * G * G > POCKET || plotEdge < street) continue;
      const owner = [...touch].sort((a, b) => b[1] - a[1])[0][0];
      for (const n of cells) lab[n] = owner;
    }
  }

  /* lawns: a plot's cells, minus the street and the drives */
  const lawns: Pt[][][] = [];
  plots.forEach((pl, k) => {
    const b = bbox(rects[k]);
    const i0 = Math.max(0, Math.floor((b[0] - x0) / G)), i1 = Math.min(W - 1, Math.ceil((b[2] - x0) / G)), j0 = Math.max(0, Math.floor((b[1] - y0) / G)), j1 = Math.min(H - 1, Math.ceil((b[3] - y0) / G));
    const sN = i1 - i0 + 1, dN = j1 - j0 + 1, cells = new Uint8Array(sN * dN);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (lab[j * W + i] !== k + 1) continue;
      const c = centre(i, j);
      if (!lawnCut.at(c) && !driveM.at(c)) cells[(j - j0) * sN + i - i0] = 1;
    }
    const rings = traceCells(cells, sN, dN).map((l) => simplify(l.map(([i, j]) => [x0 + (i0 + i) * G, y0 + (j0 + j) * G] as Pt), 0.2));
    if (rings.length) lawns.push(rings);
  });

  /* fences: the edges between cells of different areas that want a fence */
  const fl = Int16Array.from(lab, (l, n) => (l > 0 && nearSolid.atXY(x0 + ((n % W) + 0.5) * G, y0 + (Math.floor(n / W) + 0.5) * G) ? -1 : l));   // within 0.25 m of the street counts as street
  /** The garage-side boundary of a HOUSE_LINE_FENCES plot runs on out to the road: no front line, no garage cut-out. */
  const houseLine = (l: number, p: Pt): boolean => {
    const pl = plots[l - 1];
    if (!HOUSE_LINE_FENCES.includes(pl.h.id) || !pl.own.length) return false;
    const s = loc(pl.F, p)[0];
    return pl.gSide < (pl.h.unit.s0 + pl.h.unit.s1) / 2 ? s < pl.h.unit.s0 + 0.5 : s > pl.h.unit.s1 - 0.5;
  };
  const garageNear = (p: Pt, a: number, b: number): boolean => parts.some((P) => {
    if (!P.garage || !P.side || (P.plot !== a - 1 && P.plot !== b - 1) || houseLine(P.plot + 1, p)) return false;
    if ([a, b].some((l) => l > 0 && REAR_STOPS[plots[l - 1].h.id] === P.garage!.id)) return false;   // the closing fence of a REAR_STOPS garden runs on to the garage's rear wall
    const [s, d] = loc(P.F, p);
    return s > -3 && s < P.s1 + 3 && d > -4 && d < P.d1 - 0.1;   // beside or in front of the garage: the fence starts at its rear wall
  });
  const want = (a: number, b: number, p: Pt, ca: number, cb: number): boolean => {
    if (ca === cb || (ca <= 0 && cb <= 0) || bld[a] || bld[b]) return false;
    if ((ca <= 0 || cb <= 0) && hedgeM.at(p)) return false;
    const ls = [ca, cb].filter((l) => l > 0), behind = (l: number): number => -dot(sub(p, plots[l - 1].F.origin), plots[l - 1].F.front);
    // front gardens are open: in front of the front wall of every plot on the edge (a rear garden beside a neighbour's front garden is still fenced)
    if (ls.every((l) => behind(l) < FRONT_MARGIN && !houseLine(l, p))) return false;
    // a side garden that faces a street is open-plan in front of the house's rear wall: the street fence starts at the rear corner
    if ((ca <= 0 || cb <= 0) && nearStreet(p)) for (const l of ls) if (behind(l) < plots[l - 1].D && !houseLine(l, p)) return false;
    return !parts.some((P) => rectDist(P, p) < 0.2) && !nearDrive(p) && !garageNear(p, ca, cb);   // a stretch lying on a wall is the wall
  };
  const V = (i: number, j: number): number => j * (W + 1) + i;
  const nb = new Map<number, number[]>();
  const link = (a: number, b: number): void => { for (const [p, q] of [[a, b], [b, a]]) { const l = nb.get(p); if (l) l.push(q); else nb.set(p, [q]); } };
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    const n = j * W + i;
    if (want(n, n + 1, [x0 + (i + 1) * G, y0 + (j + 0.5) * G], fl[n], fl[n + 1])) link(V(i + 1, j), V(i + 1, j + 1));
    if (want(n, n + W, [x0 + (i + 0.5) * G, y0 + (j + 1) * G], fl[n], fl[n + W])) link(V(i, j + 1), V(i + 1, j + 1));
  }
  const vp = (v: number): Pt => [x0 + (v % (W + 1)) * G, y0 + Math.floor(v / (W + 1)) * G];
  const used = new Set<number>(), VM = (W + 1) * (H + 1), key = (a: number, b: number): number => (a < b ? a * VM + b : b * VM + a);
  const chains: { v: number[]; dead: [boolean, boolean] }[] = [];
  const walk = (s: number, first: number): void => {
    const v = [s];
    let prev = s, cur = first;
    used.add(key(s, first));
    for (;;) {
      v.push(cur);
      const ns = nb.get(cur)!;
      if (cur === s || ns.length !== 2) break;
      const nx = ns.find((q) => q !== prev && !used.has(key(cur, q)));
      if (nx === undefined) break;
      used.add(key(cur, nx));
      prev = cur; cur = nx;
    }
    chains.push({ v, dead: [nb.get(s)!.length === 1, nb.get(cur)!.length === 1] });
  };
  for (const pass of [(n: number) => n !== 2, (n: number) => n === 2]) for (const [s, ns] of nb) if (pass(ns.length)) for (const q of ns) if (!used.has(key(s, q))) walk(s, q);

  const stopRings = Object.values(REAR_STOPS).flatMap((id) => garages.filter((g) => g.id === id).map((g) => ringOf(g.frame, 0, g.frame.width, 0, g.frame.depth)));
  const fences: [Pt, Pt][] = [];
  const prints = houses.map((h) => ({ r: h.footprint, b: bbox(h.footprint) }));   // the OSM outlines differ from the squared rectangles by a few cm
  const hitsBuilding = (p: Pt): boolean => parts.some((P) => inBox(p, P.box) && rectDist(P, p) < 0.02) || prints.some((o) => inBox(p, o.b) && inside(p, o.r));
  const blocked = (p: Pt): boolean => hitsBuilding(p) || driveBoxes.some(({ d, b }) => inBox(p, b) && inside(p, d.polygon)) || streetBoxes.some((o) => inBox(p, o.b) && inRings(p, o.p));
  for (const { v, dead } of chains) {
    let pts = straighten(v.map(vp), 0.4).map((p) => {   // a corner of the fence within 0.9 m of a REAR_STOPS garage lands on its wall, so the fence meets it
      for (const r of stopRings) { const n = nearestOnRings(p, [r]); if (n.d > 0.02 && n.d < 0.9) return n.q; }
      return p;
    });
    // a free end close to a wall runs on to meet it
    const meet = (e: Pt, from: Pt): Pt => {
      const u = unit(sub(e, from));
      for (let t = 0.04; t <= 0.8; t += 0.04) { const c = add(e, u, t); if (hitsBuilding(c)) return add(e, u, t - 0.04); }
      return e;
    };
    if (dead[0]) pts[0] = meet(pts[0], pts[1]);
    if (dead[1]) pts[pts.length - 1] = meet(pts[pts.length - 1], pts[pts.length - 2]);
    // a stub: a short piece hanging off a junction (under STUB m), or any loose piece under 1 m
    const length = pts.reduce((l, p, i) => l + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
    if ((dead[0] && dead[1] ? length < 1 : (dead[0] || dead[1]) && length < STUB)) continue;
    for (let i = 0; i + 1 < pts.length; i++) {
      // straightening can move a line up to 0.4 m: cut out whatever now lies on a building, drive, road or footway
      const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / 0.1);
      let from = -1;
      for (let k = 0; k <= n + 1; k++) {
        const free = k <= n && !blocked(add(a, sub(b, a), k / n));
        if (free && from < 0) from = k;
        if (!free && from >= 0) {
          const p = add(a, sub(b, a), from / n), q = add(a, sub(b, a), (k - 1) / n), l = Math.hypot(q[0] - p[0], q[1] - p[1]), m = Math.ceil(l / PANEL);
          if (l >= 0.3) for (let r = 0; r < m; r++) fences.push([add(p, sub(q, p), r / m), add(p, sub(q, p), (r + 1) / m)]);
          from = -1;
        }
      }
    }
  }
  if (ground.south) {   // the south boundary is one line of fence, end to end: panels near it are replaced by the line itself (cut round buildings and drives)
    const line = ground.south, onLine = (p: Pt): number => Math.min(...line.slice(1).map((b, i) => { const a = line[i], v = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), v) / (dot(v, v) || 1))); return Math.hypot(p[0] - a[0] - v[0] * t, p[1] - a[1] - v[1] * t); }));
    for (let i = fences.length - 1; i >= 0; i--) if (fences[i].every((p) => onLine(p) < 1.1)) fences.splice(i, 1);
    const inCut = (p: Pt): boolean => (ground.cut ?? []).some((r) => inside(p, r));
    for (let i = fences.length - 1; i >= 0; i--) {   // a panel that runs on across the line stops at it: the end beyond is cut off (a panel entirely beyond goes)
      const [a, b] = fences[i], ia = inCut(a), ib = inCut(b);
      if (ia && ib) { fences.splice(i, 1); continue; }
      if (!ia && !ib) continue;
      const [n, f] = ia ? [b, a] : [a, b];   // the end on the estate's side, the end beyond the line
      let lo = 0, hi = 1;
      for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; (inCut(add(n, sub(f, n), m)) ? (hi = m) : (lo = m)); }
      const e = add(n, sub(f, n), lo);
      if (Math.hypot(e[0] - n[0], e[1] - n[1]) < 0.3) fences.splice(i, 1); else fences[i] = ia ? [e, n] : [n, e];
    }
    const free = (p: Pt): boolean => !blocked(p);
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(L / 0.1);
      let from = -1;
      for (let k = 0; k <= n + 1; k++) {
        const ok = k <= n && free(add(a, sub(b, a), k / n));
        if (ok && from < 0) from = k;
        if (!ok && from >= 0) {
          const p = add(a, sub(b, a), from / n), q = add(a, sub(b, a), (k - 1) / n), l = Math.hypot(q[0] - p[0], q[1] - p[1]), m = Math.ceil(l / PANEL);
          if (l >= 0.3) for (let r = 0; r < m; r++) fences.push([add(p, sub(q, p), r / m), add(p, sub(q, p), (r + 1) / m)]);
          from = -1;
        }
      }
    }
  }
  for (const [x0c, y0c, x1c, y1c] of ground.fenceCut ?? []) {
    for (let i = fences.length - 1; i >= 0; i--) { const m = [(fences[i][0][0] + fences[i][1][0]) / 2, (fences[i][0][1] + fences[i][1][1]) / 2]; if (m[0] >= x0c && m[0] <= x1c && m[1] >= y0c && m[1] <= y1c) fences.splice(i, 1); }
  }
  for (const line of ground.fenceAdd ?? []) {
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i], b = line[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(L / PANEL));
      for (let r = 0; r < m; r++) { const p = add(a, sub(b, a), r / m), q = add(a, sub(b, a), (r + 1) / m); if (!blocked(add(p, sub(q, p), 0.5))) fences.push([p, q]); }
    }
  }
  return { lawns, fences };
}
