/* Gardens: a plot for every house (side boundaries on the midline between neighbouring walls, rear boundaries on the midline
   where gardens meet back to back), the lawns that fill front and back gardens, and the close-board fences on the side and rear
   boundaries. Front gardens stay open-plan, so fences start just behind the front wall. Pure and deterministic; the worker engine
   (src/engine/houses.js) draws what this returns. Lawns are cut around drives, roads and footways; fences are cut out of every
   drive, garage, house, road and footway (and kept 0.25 m clear of them), so none crosses one. */
import type { Driveway, Frame, Garage, Gardens, Group, House, Pt } from './types.ts';
import { add, dot, inRings, inside, ribbon, sub } from './geometry.ts';

export interface Ground {
  half: number;
  roads: Pt[][][];
  paths: Pt[][][];
  water?: Pt[][][];
  lawns: { kind: string; r: Pt[][] | Pt[] }[];
}

/** Plot of the house where the fence runs on from the garage out to the road along the house line (the angled house by the roundabout). */
export const HOUSE_LINE_FENCES = ['plot-03'];

const CELL = 0.125;
const PANEL = 2.4;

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
    const i = this.ix(p[0]), j = this.ix(p[1]);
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

/** Douglas-Peucker on a closed ring (split at the point farthest from the first), dropping points within `eps` of the chord. */
function simplify(ring: Pt[], eps: number): Pt[] {
  const open = (pts: Pt[]): Pt[] => {
    const a = pts[0], b = pts[pts.length - 1];
    let k = 0, dmax = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs((b[0] - a[0]) * (a[1] - pts[i][1]) - (a[0] - pts[i][0]) * (b[1] - a[1])) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
      if (d > dmax) { dmax = d; k = i; }
    }
    return dmax > eps ? [...open(pts.slice(0, k + 1)).slice(0, -1), ...open(pts.slice(k))] : [a, b];
  };
  if (ring.length < 4) return ring;
  let f = 0;
  for (let i = 1; i < ring.length; i++) if (Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]) > Math.hypot(ring[f][0] - ring[0][0], ring[f][1] - ring[0][1])) f = i;
  return [...open(ring.slice(0, f + 1)).slice(0, -1), ...open([...ring.slice(f), ring[0]]).slice(0, -1)];
}

const at = (F: Frame, s: number, d: number): Pt => [F.origin[0] + F.along[0] * s - F.front[0] * d, F.origin[1] + F.along[1] * s - F.front[1] * d];
const ringOf = (F: Frame, s0: number, s1: number, d0: number, d1: number): Pt[] => [at(F, s0, d0), at(F, s1, d0), at(F, s1, d1), at(F, s0, d1)];
const asPolys = (l: { r: Pt[][] | Pt[] }): Pt[][] => (Array.isArray(l.r[0][0]) ? (l.r as Pt[][]) : [l.r as Pt[]]);

export function buildGardens(ground: Ground, houses: House[], groups: Group[], garages: Garage[], driveways: Driveway[]): Gardens {
  const grp = new Map(groups.map((g) => [g.id, g]));
  const solid = [...ground.roads, ...ground.paths, ...(ground.water ?? []), ...ground.lawns.filter((l) => /grass|wood|recreation|basin/.test(l.kind)).map(asPolys)];
  const bbox = (r: Pt[]): [number, number, number, number] => [Math.min(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[0])), Math.max(...r.map((p) => p[1]))];
  const inBox = (q: Pt, b: number[]): boolean => q[0] >= b[0] && q[0] <= b[2] && q[1] >= b[1] && q[1] <= b[3];

  /* every house unit and garage as a ring, with who owns it */
  const unitRing = new Map<string, Pt[]>();
  const blds: { ring: Pt[]; box: number[]; owners: string[]; garage: boolean }[] = [];
  for (const h of houses) {
    const G = grp.get(h.group)!, r = ringOf(G.frame, h.unit.s0, h.unit.s1, 0, G.frame.depth);
    unitRing.set(h.id, r);
    blds.push({ ring: r, box: bbox(r), owners: [h.id], garage: false });
  }
  for (const g of garages) {
    const r = ringOf(g.frame, 0, g.frame.width, 0, g.frame.depth);
    blds.push({ ring: r, box: bbox(r), owners: g.owners, garage: true });
  }
  const solidBox = solid.map((p) => bbox(p.flat()));
  const streetBoxes = solid.map((p, i) => ({ p, b: solidBox[i] }));

  /** Distance along a ray to the first foreign building (kind 'b') or road, footway, water or green (kind 'p'). */
  const cast = (p: Pt, dir: Pt, mine: (o: { owners: string[]; garage: boolean }) => boolean, max = 14): { g: number; kind: 'b' | 'p' | null } => {
    for (let t = 0.25; t <= max; t += 0.25) {
      const q = add(p, dir, t);
      for (const o of blds) if (!mine(o) && inBox(q, o.box) && inside(q, o.ring)) return { g: t, kind: 'b' };
      for (const s of streetBoxes) if (inBox(q, s.b) && inRings(q, s.p)) return { g: t, kind: 'p' };
    }
    return { g: Infinity, kind: null };
  };

  /* what grass must avoid, and what a fence must keep clear of */
  const lawnCut = new Mask(ground.half), fenceCut = new Mask(ground.half);
  for (const p of solid) { lawnCut.fill(p); fenceCut.fill(p); }
  for (const d of driveways) { lawnCut.fill([ribbon(d.path, 2.2)]); fenceCut.fill([d.polygon]); }
  for (const o of blds) fenceCut.fill([o.ring]);
  fenceCut.grow(2);

  const lawns: Pt[][][] = [];
  const raw: [Pt, Pt][] = [];
  const keep: [Pt, Pt][] = [];
  const dupe = (a: Pt, b: Pt): boolean => {
    const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], u = sub(b, a), l = Math.hypot(u[0], u[1]) || 1;
    return keep.some(([c, e]) => {
      const mc: Pt = [(c[0] + e[0]) / 2, (c[1] + e[1]) / 2], v = sub(e, c), lv = Math.hypot(v[0], v[1]) || 1;
      return Math.hypot(m[0] - mc[0], m[1] - mc[1]) < 0.45 && Math.abs(u[0] * v[1] - u[1] * v[0]) / (l * lv) < 0.2;
    });
  };
  /** A straight boundary: free stretches become panels of at most 2.4 m, minus anything already fenced there. */
  const fence = (a: Pt, b: Pt): void => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 0.25)), dir: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    let from = -1;
    const flush = (to: number): void => {
      if (from < 0) return;
      const len = ((to - from) * L) / n;
      if (len >= 0.7) {
        const k = Math.ceil(len / PANEL);
        for (let i = 0; i < k; i++) {
          const p = add(a, dir, (from * L) / n + (len * i) / k), q = add(a, dir, (from * L) / n + (len * (i + 1)) / k);
          if (!dupe(p, q)) { keep.push([p, q]); raw.push([p, q]); }
        }
      }
      from = -1;
    };
    for (let i = 0; i <= n; i++) {
      const free = !fenceCut.at(add(a, dir, (L * i) / n));
      if (free && from < 0) from = i;
      else if (!free) flush(i - 1);
    }
    flush(n);
  };

  const mineOf = (h: House) => (o: { owners: string[]; garage: boolean }): boolean => o.owners.includes(h.id) || (!o.garage && grp.get(h.group)!.members.includes(o.owners[0]));

  /* pass 1: the plot of every house, as extents in its group frame */
  interface Plot { h: House; F: Frame; D: number; pL: number; pR: number; dB: number; sb: number; open: boolean; party: { l: boolean; r: boolean }; own: Garage[]; gSide: number }
  const plots: Plot[] = [];
  for (const h of houses) {
    const G = grp.get(h.group)!, F = G.frame, W = F.width, D = F.depth, u = h.unit;
    const own = garages.filter((g) => g.owners.includes(h.id));
    const proj = (p: Pt): Pt => { const v = sub(p, F.origin); return [dot(v, F.along), -dot(v, F.front)]; };
    const gp = own.flatMap((g) => ringOf(g.frame, 0, g.frame.width, 0, g.frame.depth).map(proj));
    const sLo = Math.min(u.s0, ...gp.map((p) => p[0])), sHi = Math.max(u.s1, ...gp.map((p) => p[0])), dRear = Math.max(D, ...gp.map((p) => p[1]));
    const mine = mineOf(h);
    const side = (from: number, dir: 1 | -1): number => {   // distance from the wall to the boundary
      let g = Infinity, kind: 'b' | 'p' | null = null;
      for (const k of [0.25, 0.5, 0.75]) {
        const r = cast(at(F, from, D * k), [F.along[0] * dir, F.along[1] * dir], mine);
        if (r.g < g) { g = r.g; kind = r.kind; }
      }
      return kind === 'b' ? Math.min(g / 2, 6) : kind === 'p' ? Math.max(0.6, Math.min(g - 0.5, 3.5)) : 3.5;
    };
    const party = { l: u.s0 > 0.05, r: u.s1 < W - 0.05 };
    const pL = party.l ? u.s0 : sLo - side(sLo, -1), pR = party.r ? u.s1 : sHi + side(sHi, 1);
    let dB = Math.max(D + 8, dRear + 2.5), open = true;
    {
      let g = Infinity, kind: 'b' | 'p' | null = null;
      for (const s of [pL + 0.5, (pL + pR) / 2, pR - 0.5]) {
        const r = cast(at(F, s, dRear), [-F.front[0], -F.front[1]], mine, 18);
        if (r.g < g) { g = r.g; kind = r.kind; }
      }
      if (kind === 'b') { dB = dRear + Math.min(g / 2, 8); open = false; }
      else if (kind === 'p') { dB = dRear + Math.max(1.2, g - 0.5); open = false; }
    }
    const front = cast(at(F, (u.s0 + u.s1) / 2, 0), F.front, () => true, 25);
    const gSide = own.length ? own.map((g) => proj(g.frame.origin)[0]).reduce((a, b) => a + b, 0) / own.length : 0;
    plots.push({ h, F, D, pL, pR, dB, sb: front.kind === 'p' ? front.g - 0.1 : 6, open, party, own, gSide });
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
      // move the plot's rear boundary to the shared line (measured along the row's front axis from the row's first house)
      const m = mid(p), shift = deep + dot(sub(m, R.origin), R.front);
      p.dB += shift / Math.max(0.5, Math.abs(dot(p.F.front, R.front)));
    }
  }

  /* pass 3: lawns and fences */
  for (const pl of plots) {
    const { h, F, D, pL, pR, dB, sb, party, own, gSide } = pl, u = h.unit;
    /* lawn: the plot rectangle (front garden to rear boundary) in cells of 0.25 m, minus what the cut mask holds. Rows with the same run stack into one rectangle;
       the rectangles' cells are then traced into outlines (holes included) and straightened to within 0.14 m, so a garden is a few rings, not a staircase of rectangles */
    const sN = Math.round((pR - pL) / 0.25), dN = Math.round((dB + sb) / 0.25);
    const cells = new Uint8Array(Math.max(0, sN * dN));
    let open = new Map<string, { i0: number; i1: number; j0: number }>();
    const rect = (r: { i0: number; i1: number; j0: number }, j1: number): void => {
      const q = ringOf(F, pL + r.i0 * 0.25, pL + (r.i1 + 1) * 0.25, -sb + r.j0 * 0.25, -sb + j1 * 0.25);
      const c: Pt = [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2];
      if (!driveways.some((d) => inside(c, d.polygon))) for (let j = r.j0; j < j1; j++) cells.fill(1, j * sN + r.i0, j * sN + r.i1 + 1);   // slivers that the narrower cut leaves under a drive's edge are dropped
    };
    for (let j = 0; j <= dN; j++) {
      const next = new Map<string, { i0: number; i1: number; j0: number }>();
      if (j < dN) {
        let i0 = -1;
        for (let i = 0; i <= sN; i++) {
          const free = i < sN && !lawnCut.at(at(F, pL + (i + 0.5) * 0.25, -sb + (j + 0.5) * 0.25));
          if (free && i0 < 0) i0 = i;
          if (!free && i0 >= 0) {
            const key = i0 + ':' + (i - 1), prev = open.get(key);
            next.set(key, prev ?? { i0, i1: i - 1, j0: j });
            i0 = -1;
          }
        }
      }
      for (const [k, r] of open) if (!next.has(k)) rect(r, j);
      open = next;
    }
    const rings = traceCells(cells, sN, dN).map((l) => simplify(l.map(([i, j]) => at(F, pL + i * 0.25, -sb + j * 0.25)), 0.14));
    if (rings.length) lawns.push(rings);

    /* fences: sides from just behind the front wall (or out to the road along the house line), rear along dB */
    const line = HOUSE_LINE_FENCES.includes(h.id), left = gSide < (u.s0 + u.s1) / 2;
    fence(at(F, pL, line && own.length && left ? -sb : party.l ? D : 1), at(F, pL, dB));
    fence(at(F, pR, line && own.length && !left ? -sb : party.r ? D : 1), at(F, pR, dB));
    fence(at(F, pL, dB), at(F, pR, dB));
  }
  return { lawns, fences: raw };
}
