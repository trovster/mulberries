/* Plain geometry for the house inventory: rings, a clearance grid and a small A* for drives. No dependencies, so Node
   (tests) and the browser run the same code. */
import type { Pt } from './types.ts';

export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const add = (a: Pt, b: Pt, k = 1): Pt => [a[0] + b[0] * k, a[1] + b[1] * k];
export const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1];
export const len = (a: Pt): number => Math.hypot(a[0], a[1]);
export const unit = (a: Pt): Pt => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l];
};
/** Rotate a vector 90 degrees counter-clockwise. */
export const rot = (a: Pt): Pt => [-a[1], a[0]];
export const area2 = (r: Pt[]): number => r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0);
export const ccw = (r: Pt[]): Pt[] => (area2(r) < 0 ? r.slice().reverse() : r.slice());
export const round = (v: number, n = 2): number => Math.round(v * 10 ** n) / 10 ** n;
export const roundPt = (p: Pt, n = 2): Pt => [round(p[0], n), round(p[1], n)];
export const angle = (v: Pt): number => round((Math.atan2(v[1], v[0]) * 180) / Math.PI, 1);

export function inside(p: Pt, r: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
/** Even-odd test against a polygon given as outer ring + holes. */
export const inRings = (p: Pt, rings: Pt[][]): boolean => rings.reduce((c, r) => (inside(p, r) ? !c : c), false);

export function segPoint(p: Pt, a: Pt, b: Pt): { d: number; q: Pt } {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  const q: Pt = [a[0] + dx * t, a[1] + dy * t];
  return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), q };
}
/** Nearest point on any ring's boundary. */
export function nearestOnRings(p: Pt, rings: Pt[][]): { d: number; q: Pt } {
  let best = { d: Infinity, q: p };
  for (const r of rings) for (let i = 0; i < r.length; i++) {
    const s = segPoint(p, r[i], r[(i + 1) % r.length]);
    if (s.d < best.d) best = s;
  }
  return best;
}
export const distToRing = (p: Pt, r: Pt[]): number => (inside(p, r) ? 0 : nearestOnRings(p, [r]).d);
export const ringDistance = (a: Pt[], b: Pt[]): number => {
  let m = Infinity;
  for (const p of a) m = Math.min(m, distToRing(p, b));
  for (const p of b) m = Math.min(m, distToRing(p, a));
  return m;
};
export const centroid = (r: Pt[]): Pt => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];

/* ---------- a clearance grid over the plot ---------- */
export const CELL = 0.5;
export class Grid {
  n: number;
  half: number;
  mask: Uint8Array; // 1 = obstacle (building, water, green)
  road: Uint8Array; // 1 = carriageway
  dist: Float32Array; // metres to the nearest obstacle (chamfer)
  constructor(half: number) {
    this.half = half;
    this.n = Math.round((half * 2) / CELL);
    this.mask = new Uint8Array(this.n * this.n);
    this.road = new Uint8Array(this.n * this.n);
    this.dist = new Float32Array(this.n * this.n);
  }
  ix(x: number): number {
    return Math.floor((x + this.half) / CELL);
  }
  cx(i: number): number {
    return -this.half + (i + 0.5) * CELL;
  }
  at(x: number, y: number): number {
    const i = this.ix(x), j = this.ix(y);
    return i < 0 || j < 0 || i >= this.n || j >= this.n ? -1 : j * this.n + i;
  }
  /** Even-odd scanline fill of polygons (outer + holes) into a grid layer. */
  fill(layer: Uint8Array, polys: Pt[][][], v = 1): void {
    for (const rings of polys) {
      let y0 = Infinity, y1 = -Infinity;
      for (const r of rings) for (const p of r) { y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
      for (let j = Math.max(0, this.ix(y0)); j <= Math.min(this.n - 1, this.ix(y1)); j++) {
        const y = this.cx(j), xs: number[] = [];
        for (const r of rings) for (let i = 0; i < r.length; i++) {
          const a = r[i], b = r[(i + 1) % r.length];
          if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) for (let i = Math.max(0, this.ix(xs[k] + CELL / 2 - 1e-9)); i <= Math.min(this.n - 1, this.ix(xs[k + 1] - CELL / 2 + 1e-9)); i++) layer[j * this.n + i] = v;
      }
    }
  }
  /** Chamfer distance transform of `mask`, in metres. */
  transform(): void {
    const { n, dist, mask } = this;
    const D = 1e6, d1 = CELL, d2 = CELL * Math.SQRT2;
    for (let k = 0; k < n * n; k++) dist[k] = mask[k] ? 0 : D;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i; let m = dist[k];
      if (i > 0) m = Math.min(m, dist[k - 1] + d1);
      if (j > 0) { m = Math.min(m, dist[k - n] + d1); if (i > 0) m = Math.min(m, dist[k - n - 1] + d2); if (i < n - 1) m = Math.min(m, dist[k - n + 1] + d2); }
      dist[k] = m;
    }
    for (let j = n - 1; j >= 0; j--) for (let i = n - 1; i >= 0; i--) {
      const k = j * n + i; let m = dist[k];
      if (i < n - 1) m = Math.min(m, dist[k + 1] + d1);
      if (j < n - 1) { m = Math.min(m, dist[k + n] + d1); if (i < n - 1) m = Math.min(m, dist[k + n + 1] + d2); if (i > 0) m = Math.min(m, dist[k + n - 1] + d2); }
      dist[k] = m;
    }
  }
  free(x: number, y: number, clear: number): boolean {
    const k = this.at(x, y);
    return k >= 0 && !this.road[k] && this.dist[k] >= clear;
  }
  /** Straight line free of obstacles at this clearance (sampled every 0.25 m). */
  clearLine(a: Pt, b: Pt, clear: number): boolean {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / 0.25));
    for (let i = 0; i <= n; i++) if (!this.free(a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, clear)) return false;
    return true;
  }
  /** A* from a point to any free cell touching the carriageway. Returns the smoothed path (last point is that cell). */
  route(from: Pt, clear: number): Pt[] | null {
    const { n } = this;
    const start = this.at(from[0], from[1]);
    if (start < 0 || this.road[start] || this.dist[start] < clear - 0.3) return null;
    const g = new Float32Array(n * n).fill(Infinity), from_ = new Int32Array(n * n).fill(-1);
    const heap: [number, number][] = [];
    const push = (f: number, k: number) => {
      heap.push([f, k]);
      let i = heap.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = (): number => {
      const top = heap[0], last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) { let m = i; const l = 2 * i + 1, r = l + 1; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; }
      }
      return top[1];
    };
    g[start] = 0;
    push(0, start);
    let goal = -1;
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    const touchesRoad = (k: number): boolean => {
      const i = k % n, j = (k / n) | 0;
      for (const [di, dj] of nb) { const q = (j + dj) * n + i + di; if (q >= 0 && q < n * n && this.road[q]) return true; }
      return false;
    };
    while (heap.length) {
      const k = pop();
      if (touchesRoad(k)) { goal = k; break; }
      const i = k % n, j = (k / n) | 0;
      for (const [di, dj] of nb) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const q = jj * n + ii;
        if (this.road[q] && !touchesRoad(k)) continue;
        if (this.dist[q] < clear && q !== start) continue;
        const c = g[k] + (di && dj ? CELL * Math.SQRT2 : CELL) * (1 + (this.dist[q] < clear + 0.6 ? 0.15 : 0));
        if (c < g[q]) { g[q] = c; from_[q] = k; push(c, q); }
      }
    }
    if (goal < 0) return null;
    const raw: Pt[] = [];
    for (let k = goal; k >= 0; k = from_[k]) raw.push([this.cx(k % n), this.cx((k / n) | 0)]);
    raw.reverse();
    raw[0] = from;
    // string-pull: jump to the farthest waypoint still in clear line of sight
    const out: Pt[] = [raw[0]];
    let i = 0;
    while (i < raw.length - 1) {
      let j = raw.length - 1;
      while (j > i + 1 && !this.clearLine(raw[i], raw[j], clear - 0.2)) j--;
      out.push(raw[j]);
      i = j;
    }
    return out;
  }
}

/** A ribbon of the given width around a polyline: one ring, mitred at the bends (limited). */
export function ribbon(path: Pt[], width: number): Pt[] {
  const h = width / 2, L: Pt[] = [], R: Pt[] = [];
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)], b = path[i], c = path[Math.min(path.length - 1, i + 1)];
    const d1 = unit(sub(b, a)), d2 = unit(sub(c, b));
    const n1 = rot(i === 0 ? d2 : d1), n2 = rot(i === path.length - 1 ? d1 : d2);
    let m = unit([n1[0] + n2[0], n1[1] + n2[1]]);
    if (!len(m)) m = n1;
    const k = Math.min(2.2, h / Math.max(0.45, dot(m, n1)));
    L.push([b[0] + m[0] * k, b[1] + m[1] * k]);
    R.push([b[0] - m[0] * k, b[1] - m[1] * k]);
  }
  return [...L, ...R.reverse()].map((p) => roundPt(p));
}

/** Point and unit direction at arclength s along a polyline. */
export function along(path: Pt[], s: number): { p: Pt; d: Pt } {
  let rest = s;
  for (let i = 0; i + 1 < path.length; i++) {
    const l = len(sub(path[i + 1], path[i]));
    if (rest <= l || i + 2 === path.length) {
      const d = unit(sub(path[i + 1], path[i]));
      return { p: add(path[i], d, Math.min(rest, l)), d };
    }
    rest -= l;
  }
  return { p: path[0], d: [1, 0] };
}
export const pathLength = (path: Pt[]): number => path.reduce((s, p, i) => (i ? s + len(sub(p, path[i - 1])) : 0), 0);
