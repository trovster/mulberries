/* Builds the house inventory from the scene and the plot table: fronts, party walls, groups, openings, garages and
   drives. Pure and deterministic; no Vite imports (tests run it in Node). */
import type { Chimney, Confidence, Driveway, Frame, FrontGable, Garage, Group, House, HouseData, HouseForm, Opening, OpeningKind, ParkingSpot, Pt, WallOpenings } from './types.ts';
import { SPECS, type TypeSpec } from './specs.ts';
import { DRIVE_KEEP_OFF, FENCE_ADD, FENCE_CUT, FIRST_FLOOR, GARAGES, GARAGE_DOORS, LIGHT_HOUSE, PARCELS, PLOTS, SOUTH_CUT, SOUTH_LINE, TURNS } from './plots.ts';
import { buildGardens } from './gardens.ts';
import { Grid, add, along, angle, ccw, centroid, dot, inRings, len, nearestOnRings, distToRing, pathLength, ribbon, rot, round, roundPt, sub, unit, ringDistance } from './geometry.ts';

interface SceneBuilding { id: string; ring: Pt[]; dw?: number; obb: { c: Pt; ax: Pt; L: number; W: number }; street?: string }
export interface SceneInput {
  meta: { half: number };
  buildings: SceneBuilding[];
  roads: Pt[][][];
  paths: Pt[][][];
  water?: Pt[][][];
  lawns: { kind: string; r: Pt[][] | Pt[] }[];
  hedges?: { p: Pt[]; width: number; border?: boolean }[];
}

const hash = (s: string): number => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) >>> 0;
const BRICK = ['#8a4f38', '#8e5240', '#935743'];
// doors vary; the photo shows grey-blue and grey most (docs/research.md section 4)
const DOORS = ['#6f7f8c', '#6f7f8c', '#7c8791', '#7c8791', '#5d6a74', '#3f5348', '#8b3a34', '#2b3b52', '#4b4f55'];
const WIDTH: Record<OpeningKind, number> = { win: 1.25, win2: 2.25, bigwin: 1.75, narrow: 0.45, door: 1.0, french: 1.8, arch: 2.7 };
const BIG: string[] = ['Maple', 'Aspen', 'Sycamore', 'Walnut', 'Willow', 'Mulberry', 'Apple', 'Conifer'];

const cleanRing = (r: Pt[]): Pt[] => ccw(r.length > 3 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r.slice(0, -1) : r);

/** Left to right positions for openings along a wall of width `w`; the door's edge gap is tight when it sits at a party wall. */
function spread(w: number, kinds: OpeningKind[], tightDoor: 'left' | 'right' | null): Opening[] {
  const widths = kinds.map((k) => WIDTH[k]);
  let total = widths.reduce((a, b) => a + b, 0);
  let scale = 1;
  if (total > w - 0.5 * (kinds.length + 1)) scale = Math.max(0.6, (w - 0.4 * (kinds.length + 1)) / total);
  total *= scale;
  const n = kinds.length, gaps = new Array(n + 1).fill(0);
  const tight = 0.5;
  const fixed = (tightDoor === 'left' ? 1 : 0) + (tightDoor === 'right' ? 1 : 0);
  const free = Math.max(0, w - total - fixed * tight) / (n + 1 - fixed);
  for (let i = 0; i <= n; i++) gaps[i] = free;
  if (tightDoor === 'left') gaps[0] = tight;
  if (tightDoor === 'right') gaps[n] = tight;
  const out: Opening[] = [];
  let x = 0;
  kinds.forEach((k, i) => {
    x += gaps[i];
    const ww = widths[i] * scale;
    out.push({ k, s: round(x + ww / 2), w: round(ww) });
    x += ww;
  });
  return out;
}
const evenly = (w: number, n: number, ww: number, margin = 0.95): Opening[] =>
  Array.from({ length: n }, (_, i) => ({ k: 'win' as OpeningKind, s: round(n === 1 ? w / 2 : margin + ((w - 2 * margin) * i) / (n - 1)), w: ww }));

/** Parking places on different (or the same) drives are never nearer than this, centre to centre (metres); a second car on one drive stands a car-length behind the first. */
export const MIN_SPOT_GAP = 2.6;
const SECOND_SPOT_GAP = 4.8;

export function buildInventory(scene: SceneInput): HouseData {
  const roadRings = scene.roads.flat();
  const streetPolys = [...scene.roads, ...scene.paths];
  const byId = new Map(scene.buildings.map((b) => [b.id, b]));
  const dwellings = scene.buildings.filter((b) => b.dw);
  const plotOf = new Map<string, { plot: number; type: keyof typeof SPECS; note?: string }>();
  for (const [id, plot, type, note] of PLOTS) plotOf.set(id, { plot, type, note });
  for (const b of dwellings) if (!plotOf.has(b.id)) throw new Error('no plot for ' + b.id);

  /* --- fronts: the free edge whose outward normal meets a road or pavement soonest --- */
  const rings = new Map(dwellings.map((b) => [b.id, cleanRing(b.ring)]));
  const touching = (a: string, b: string): boolean => a !== b && ringDistance(rings.get(a)!, rings.get(b)!) < 0.15;
  const partnersOf = new Map(dwellings.map((b) => [b.id, dwellings.filter((o) => touching(b.id, o.id)).map((o) => o.id)]));
  const reach = (p: Pt, n: Pt, polys: Pt[][][]): number => {
    for (let d = 0.4; d <= 16; d += 0.4) if (polys.some((r) => inRings([p[0] + n[0] * d, p[1] + n[1] * d], r))) return d;
    return 40;
  };
  const frontOf = new Map<string, Pt>();
  for (const b of dwellings) {
    const r = rings.get(b.id)!;
    const others = dwellings.filter((o) => o.id !== b.id);
    let best: { n: Pt; score: number } | null = null;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], c = r[(i + 1) % r.length], u = unit(sub(c, a)), n: Pt = [u[1], -u[0]];
      const m: Pt = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
      if (others.some((o) => ringDistance([m], rings.get(o.id)!) < 0.3)) continue; // party wall
      const dRoad = reach(m, n, scene.roads), dAny = reach(m, n, streetPolys);
      // a wide-fronted type on a footprint much deeper than wide faces its long side
      const nom = SPECS[plotOf.get(b.id)!.type].nominal, el = len(sub(c, a)), next = len(sub(r[(i + 2) % r.length], c));
      const turn = !partnersOf.get(b.id)!.length && nom[0] >= nom[1] && el < 0.72 * next ? 60 : 0;
      const score = dAny + dRoad * 0.15 + turn;
      if (!best || score < best.score) best = { n, score };
    }
    frontOf.set(b.id, best!.n);
  }
  for (const [id, like] of TURNS) {   // fronts the rule above gets wrong (docs/houses.md): the quarter turn that faces like the neighbour
    let n = frontOf.get(id)!, best = n;
    for (let k = 0; k < 4; k++, n = rot(n)) if (dot(n, frontOf.get(like)!) > dot(best, frontOf.get(like)!)) best = n;
    frontOf.set(id, best);
  }

  /* --- groups: runs of attached footprints share one frame and one roof --- */
  const seen = new Set<string>();
  const groups: Group[] = [];
  const houses: House[] = [];
  const groupOf = new Map<string, string>();
  const unitFrame = new Map<string, { s0: number; s1: number }>();
  const partnerRecord = new Map<string, string[]>();
  let gi = 0;
  const idOf = (bid: string): string => 'plot-' + String(plotOf.get(bid)!.plot).padStart(2, '0');
  const ordered = [...dwellings].sort((a, b) => plotOf.get(a.id)!.plot - plotOf.get(b.id)!.plot);

  for (const start of ordered) {
    if (seen.has(start.id)) continue;
    const comp: string[] = [];
    const stack = [start.id];
    while (stack.length) {
      const k = stack.pop()!;
      if (seen.has(k)) continue;
      seen.add(k);
      comp.push(k);
      stack.push(...partnersOf.get(k)!);
    }
    // frame
    let fv = unit(comp.reduce<Pt>((s, k) => add(s, frontOf.get(k)!), [0, 0]));
    if (comp.length > 1) {
      // a party wall runs front to back, so the front axis is its direction; the members' votes pick the sign
      let pd: Pt | null = null;
      for (const a of comp) for (const o of comp) {
        if (a === o || pd) continue;
        const r = rings.get(a)!, ro = rings.get(o)!;
        for (let i = 0; i < r.length; i++) if (distToRing(r[i], ro) < 0.3 && distToRing(r[(i + 1) % r.length], ro) < 0.3) pd = unit(sub(r[(i + 1) % r.length], r[i]));
      }
      if (pd) fv = comp.reduce((s, k) => s + dot(frontOf.get(k)!, pd!), 0) >= 0 ? pd : [-pd[0], -pd[1]];
    }
    const rv = rot(fv);
    const c0 = centroid(comp.flatMap((k) => rings.get(k)!));
    const ext = comp.map((k) => {
      const pr = rings.get(k)!.map((p) => [dot(sub(p, c0), rv), dot(sub(p, c0), fv)] as Pt);
      return { k, s0: Math.min(...pr.map((p) => p[0])), s1: Math.max(...pr.map((p) => p[0])), f: Math.max(...pr.map((p) => p[1])), b: Math.min(...pr.map((p) => p[1])) };
    }).sort((a, b) => a.s0 - b.s0);
    const sMin = ext[0].s0, sMax = Math.max(...ext.map((e) => e.s1));
    const front = ext.reduce((s, e) => s + e.f, 0) / ext.length, back = ext.reduce((s, e) => s + e.b, 0) / ext.length;
    const origin = roundPt(add(add(c0, rv, sMin), fv, front));
    const W = round(sMax - sMin), D = round(front - back);
    const bounds = ext.map((e, i) => (i === ext.length - 1 ? sMax : (e.s1 + ext[i + 1].s0) / 2) - sMin);
    const units = ext.map((e, i) => ({ k: e.k, s0: round(i ? bounds[i - 1] : 0), s1: round(bounds[i]) }));
    let maxShift = 0;
    for (const u of units) {
      const corners: Pt[] = [[u.s0, 0], [u.s1, 0], [u.s1, D], [u.s0, D]].map(([s, d]) => add(add(origin, rv, s), fv, -d));
      for (const p of rings.get(u.k)!) maxShift = Math.max(maxShift, Math.min(...corners.map((q) => len(sub(p, q)))));
    }
    const gid = 'group-' + String(++gi).padStart(2, '0');
    const frame: Frame = { origin, front: roundPt(fv, 4), along: roundPt(rv, 4), width: W, depth: D };
    const specs = units.map((u) => SPECS[plotOf.get(u.k)!.type]);

    // roofs: one per run of equal eaves/pitch
    const roofs: Group['roofs'] = [];
    units.forEach((u, i) => {
      const sp = specs[i], last = roofs[roofs.length - 1];
      if (last && last.eaves === sp.eaves && last.pitch === sp.pitch) last.s1 = u.s1;
      else {
        const pitch = Math.min(sp.pitch, (Math.atan((9.0 - sp.eaves) / (D / 2)) * 180) / Math.PI);
        roofs.push({ s0: u.s0, s1: u.s1, eaves: sp.eaves, ridge: round(sp.eaves + (D / 2) * Math.tan((pitch * Math.PI) / 180)), pitch: round(pitch, 1) });
      }
    });

    // front gables
    const frontGables: FrontGable[] = [];
    units.forEach((u, i) => {
      const sp = specs[i];
      if (sp.gable === 'pair-centre' && i === 0 && units.length === 2) frontGables.push({ s: u.s1, w: 3.6, project: 0.3 });
      if (sp.gable === 'ash-pair' && i === 0 && units.length === 2) frontGables.push({ s: u.s1, w: 4.4, project: 0.7 });
      if (sp.gable === 'terrace') {
        if (i === 0 || i === 3) frontGables.push({ s: units[i + 1]?.s0 ?? u.s1, w: 4.6, project: 0.5 });
      }
      if (sp.gable === 'wing') {
        const left = hash(u.k) % 2 === 0, w = Math.min(5.2, (u.s1 - u.s0) * 0.42);
        frontGables.push({ s: left ? u.s0 + w / 2 : u.s1 - w / 2, w: round(w), project: 1.0 });
      }
    });

    // chimneys
    const chimneys: Chimney[] = [];
    const rd = round(D / 2);
    roofs.forEach((rf) => {
      const sp = specs[units.findIndex((u) => u.s0 === rf.s0)];
      const leftEnd = rf.s0 === 0, rightEnd = rf.s1 === W;
      if (sp.chimneys === 'ends' || sp.chimneys === 'terrace') {
        if (leftEnd) chimneys.push({ on: 'left', s: 0, d: rd });
        if (rightEnd) chimneys.push({ on: 'right', s: W, d: rd });
        if (!leftEnd && !rightEnd) chimneys.push({ on: 'ridge', s: round((rf.s0 + rf.s1) / 2), d: rd });
        if (sp.chimneys === 'terrace' && units.length >= 3) chimneys.push({ on: 'ridge', s: round((units[2].s0 + units[2].s1) / 2), d: rd });
      } else if (sp.chimneys === 'single') chimneys.push(hash(units[0].k) % 2 ? { on: 'right', s: W, d: rd } : { on: 'left', s: 0, d: rd });
      else if (sp.chimneys === 'rear') chimneys.push({ on: 'left', s: 0, d: round(D * 0.7) });
    });

    groups.push({ id: gid, members: units.map((u) => idOf(u.k)), frame, roofs, frontGables, chimneys, maxShift: round(maxShift) });

    units.forEach((u, i) => {
      const meta = plotOf.get(u.k)!, sp = specs[i], b = byId.get(u.k)!;
      groupOf.set(u.k, gid);
      unitFrame.set(u.k, { s0: u.s0, s1: u.s1 });
      const form: HouseForm = units.length === 1 ? 'detached' : units.length === 2 ? (i === 0 ? 'semi-left' : 'semi-right') : i === 0 || i === units.length - 1 ? 'terrace-end' : 'terrace-mid';
      const uw = round(u.s1 - u.s0);
      const doorAt: 'left' | 'right' | 'centre' | 'side' =
        sp.doorSide === 'side' ? 'side' : sp.doorSide === 'centre' ? 'centre' : sp.doorSide === 'left' ? 'left' : sp.doorSide === 'right' ? 'right'
          : form === 'semi-left' ? 'right' : form === 'semi-right' ? 'left' : units.length >= 3 ? (i === 0 || i === 3 ? 'right' : 'left') : 'right';
      const arch = sp.gable === 'terrace' && units.length >= 5 && i === 2;
      let kinds = sp.ground.slice();
      if (arch) kinds = ['arch'];
      else if (doorAt === 'side') kinds = kinds.filter((k) => k !== 'door');
      else if (doorAt === 'left' && sp.doorSide === 'edge') kinds = kinds.slice().reverse();
      const frontGround = spread(uw, kinds, doorAt === 'side' || arch ? null : doorAt === 'centre' ? null : doorAt);
      const doorOp = frontGround.find((o) => o.k === 'door' || o.k === 'arch');
      const dm: Opening = doorOp ?? { k: 'door', s: 0, w: 1 };
      const ff = FIRST_FLOOR[idOf(u.k)];
      // an Ash house (photographed on plots 14 and 15): one first-floor window over the big ground-floor window, one in the shared gable beside the party wall
      const bigWin = sp.gable === 'ash-pair' ? frontGround.find((o) => o.k === 'bigwin') : undefined;
      const frontFirst = ff?.front ? evenly(uw, ff.front, 1.25)
        : bigWin ? [bigWin.s, form === 'semi-right' ? 0.95 : round(uw - 0.95)].sort((a, b) => a - b).map((s) => ({ k: 'win' as OpeningKind, s, w: 1.25 }))
        : sp.first ? evenly(uw, sp.first, 1.25) : [];
      // first-floor windows sit over the ground-floor rhythm when there are three
      const rearGround = spread(uw, uw > 5.5 ? ['win', 'french', 'win'] : ['win', 'french'], null);
      const rearFirst = ff?.rear ? evenly(uw, ff.rear, 1.25, 1.2) : sp.storeys >= 2 ? evenly(uw, uw > 5.5 ? 3 : 2, 1.25) : [];
      const side = (end: boolean): WallOpenings => {
        const wins = (z: number): Opening[] => (end ? [{ k: 'win', s: round(D * z), w: 1.0 }] : []);
        const g = wins(0.55);
        if (end && sp.doorSide === 'side') g.unshift({ k: 'door', s: 2.0, w: 1.0 });
        return { ground: g, first: sp.storeys >= 2 ? wins(0.55) : [] };
      };
      const leftEnd = i === 0, rightEnd = i === units.length - 1;
      const door = { s: dm.s, w: dm.w, colour: DOORS[hash(u.k) % DOORS.length], side: doorAt };
      const r = rings.get(u.k)!;
      const nominal = sp.nominal[0] * sp.nominal[1], fit = Math.abs(Math.log((uw * D) / nominal));
      const note = meta.note ?? '';
      let confidence: Confidence = fit < 0.18 ? 'high' : fit < 0.4 ? 'medium' : 'low';
      if (note.startsWith('footprint') && confidence === 'high') confidence = 'medium';
      if (/^(attached|mapped)/.test(note)) confidence = 'low';
      const inferred = [...sp.inferred, 'plot number and type matched to the footprint by position, pairing and size, not confirmed on site'];
      if (maxShift > 0.05) inferred.push(`footprint squared to its ${units.length > 1 ? 'row' : 'own'} frame (largest shift ${round(maxShift)} m)`);
      if (note) inferred.push(note);
      houses.push({
        id: idOf(u.k), plot: meta.plot, houseType: meta.type, street: b.street ?? '', building: u.k, form,
        partners: [], group: gid, footprint: r.map((p) => roundPt(p)), unit: { s0: u.s0, s1: u.s1 },
        front: { vector: roundPt(fv, 4), angle: angle(fv) },
        storeys: sp.storeys, eaves: sp.eaves, ridge: roofs.find((rf) => u.s0 >= rf.s0 - 0.01 && u.s1 <= rf.s1 + 0.01)!.ridge,
        roof: { kind: 'gable', ridgeDirection: 'parallel-front', pitch: roofs.find((rf) => u.s0 >= rf.s0 - 0.01)!.pitch, dormers: sp.dormers ? Array.from({ length: sp.dormers }, (_, j) => round((uw * (j + 0.5)) / sp.dormers)) : [], chimneys: chimneys.filter((c) => (c.on === 'left' ? leftEnd : c.on === 'right' ? rightEnd : c.s >= u.s0 && c.s <= u.s1)) },
        porch: arch ? 'arch' : sp.porch, door,
        windows: { front: { ground: frontGround, first: frontFirst }, rear: { ground: rearGround, first: rearFirst }, left: side(leftEnd), right: side(rightEnd) },
        extensions: sp.extension ? [sp.extension] : sp.doorSide === 'side' && sp.porch === 'side-ramp' ? ['ramp'] : [],
        materials: { brick: BRICK[hash(gid) % BRICK.length] },
        garage: null, driveway: '', confidence,
        sources: [...sp.sources, 'S6:osm.org/way/' + u.k.slice(1), 'S13:1245009', 'S16:mulberries.png'], inferred,
      });
      partnerRecord.set(u.k, partnersOf.get(u.k)!);
    });
  }
  for (const h of houses) h.partners = partnerRecord.get(h.building)!.map(idOf).sort();
  houses.sort((a, b) => a.plot - b.plot);

  /* --- clearance grid --- */
  const grid = new Grid(scene.meta.half);
  grid.fill(grid.road, scene.roads);
  grid.fill(grid.mask, scene.buildings.map((b) => [cleanRing(b.ring)]));
  grid.fill(grid.mask, scene.water ?? []);
  const hedges = (scene.hedges ?? []).map((h) => [ribbon(h.p, h.width)]);
  grid.fill(grid.mask, hedges);   // no drive cuts through a hedge
  grid.fill(grid.mask, scene.lawns.filter((l) => /grass|wood|recreation|basin/.test(l.kind)).map((l) => (Array.isArray(l.r[0][0]) ? (l.r as Pt[][]) : [l.r as Pt[]])));
  grid.transform();

  /* --- garages: owner = nearest dwellings, door at the end with the shorter route to the road --- */
  const houseOf = new Map(houses.map((h) => [h.building, h]));
  const garages: Garage[] = [];
  const driveways: Driveway[] = [];
  /** A parking place is clear of every other drive's places, and (for a second car) a car-length behind its own first one. */
  const spotClear = (c: Pt, first?: Pt): boolean => (!first || len(sub(c, first)) >= SECOND_SPOT_GAP) && driveways.every((d) => d.spots.every((sp) => len(sub([sp.x, sp.y], c)) >= MIN_SPOT_GAP));
  const driveFor = (spotC: Pt, heading: Pt, extra: { houseId: string; garageId: string | null; big: boolean }): { drive: Driveway; len: number } | null => {
    const nose = add(spotC, heading, 2.5);
    let tail = add(spotC, heading, -2.5);
    let route: Pt[] | null = null;
    // the pad's tail may land in the road or a neighbour's clearance: shorten it until the route can start there
    for (let back = 2.5; back >= 1.3 && !route; back -= 0.3) {
      tail = add(spotC, heading, -back);
      for (const clear of [1.5, 1.2, 0.9, 0.6]) {
        route = grid.route(tail, clear);
        if (route) break;
      }
    }
    if (!route) return null;
    let straight = false;
    if (route.length >= 2) {   // a short last leg that bends hard (the first road cell was a diagonal step away): run on straight to the road instead, so a car does not turn tighter than it can
      const [p, a, b] = route.length >= 3 ? route.slice(-3) : [nose, ...route], d0 = unit(sub(a, p));
      if (len(sub(b, a)) < 1.2 && dot(d0, unit(sub(b, a))) < 0.9) {
        for (let t = 0.1; t <= 3; t += 0.1) {
          const q = add(a, d0, t), k = grid.at(q[0], q[1]);
          if (k < 0 || grid.dist[k] < 0.3) break;
          if (grid.road[k]) { route = [...route.slice(0, -1), q]; straight = true; break; }
        }
      }
    }
    const entry = straight ? roundPt(route[route.length - 1]) : roundPt(nearestOnRings(route[route.length - 1], roadRings).q);
    let path: Pt[] = [nose, tail, ...route.slice(1), ...(straight ? [] : [entry])].map((p) => roundPt(p));
    if (path.length > 3 && len(sub(path[2], path[1])) < 0.8 && dot(sub(path[1], path[0]), sub(path[2], path[1])) < 0) path.splice(2, 1);   // a first route cell a step back towards the pad would fold the drive's ribbon over the parking place
    const spots: ParkingSpot[] = [{ x: round(spotC[0]), y: round(spotC[1]), heading: angle(heading) }];
    if (extra.big && pathLength(path) > 11) {
      // a second car stands in line behind the first: the first place along the drive a car-length clear of it (and of every other drive's spots)
      for (let s = 7.4; s < pathLength(path) - 3; s += 0.5) {
        const a = along(path, s);
        if (!spotClear(a.p, spotC)) continue;
        spots.push({ x: round(a.p[0]), y: round(a.p[1]), heading: angle([-a.d[0], -a.d[1]]) });
        break;
      }
    }
    // a route that sets off from the pad's tail back towards the garage doubles the car back past its own door: dearer than any honest route
    const turnsBack = route.length >= 2 && dot(unit(sub(route[1], route[0])), heading) > 0.3;
    return { drive: { id: '', houseId: extra.houseId, garageId: extra.garageId, polygon: ribbon(path, 2.8), spots, entry, path }, len: pathLength(path) + (turnsBack ? 40 : 0) };
  };
  /** A 4.6 x 1.86 m car with a little margin fits at `c` along `hd`: no building, water, green or carriageway under it. */
  const carClear = (c: Pt, hd: Pt): boolean => {
    for (let i = -2; i <= 2.01; i += 0.5) for (let j = -1.2; j <= 1.21; j += 0.4) if (!grid.free(c[0] + hd[0] * i - hd[1] * j, c[1] + hd[1] * i + hd[0] * j, 0.05)) return false;
    return true;
  };
  const garageBuildings = scene.buildings.filter((b) => !b.dw);
  const ownersOf = new Map<string, string[]>();
  const idOfPlot = (n: number): string => 'plot-' + String(n).padStart(2, '0');
  for (const g of garageBuildings) {
    const planned = GARAGES[g.id];
    if (planned) ownersOf.set(g.id, planned.map(idOfPlot));
    else ownersOf.set(g.id, [houses.map((h) => ({ h, d: ringDistance([g.obb.c], rings.get(h.building)!) })).sort((a, b) => a.d - b.d)[0].h.id]);
  }
  const primary = new Map<string, string>(); // house -> garage it drives to (first garage wins)
  for (const g of garageBuildings) {
    const own = ownersOf.get(g.id)!;
    if (!primary.has(own[0])) primary.set(own[0], g.id);
  }
  for (const g of garageBuildings) {
    const ax = unit(g.obb.ax), L = g.obb.L, Wd = g.obb.W;
    const owners = ownersOf.get(g.id)!;
    const owner = houseOf.get(houses.find((h) => h.id === owners[0])!.building)!;
    let best: { n: Pt; drive: Driveway; len: number } | null = null;
    const keep = DRIVE_KEEP_OFF[g.id];
    if (keep) {   // a strip in the owner's group frame that the drive may not run to the road across: it leaves by the other street (docs/houses.md)
      const F = groups.find((x) => x.id === owner.group)!.frame, at = (s: number, d: number): Pt => add(add(F.origin, F.along, s), F.front, -d);
      grid.fill(grid.mask, [[[at(keep[0], keep[2]), at(keep[1], keep[2]), at(keep[1], keep[3]), at(keep[0], keep[3])]]]);
      grid.transform();
    }
    for (const n of [ax, [-ax[0], -ax[1]] as Pt]) {
      if (GARAGE_DOORS[g.id] && dot(n, GARAGE_DOORS[g.id]) < 0) continue;   // a joined double garage keeps its doors on one side
      const heading: Pt = [-n[0], -n[1]];
      const spotC = add(g.obb.c, n, L / 2 + 2.45);
      if (!carClear(spotC, n)) continue;   // the car at the door must not stand on a wall or another garage
      const r = driveFor(spotC, heading, { houseId: owner.id, garageId: g.id, big: BIG.includes(owner.houseType) });
      if (r && (!best || r.len < best.len)) best = { n, ...r };
    }
    if (!best) throw new Error('no drive for garage ' + g.id);
    const alongV = rot(best.n);
    const frame: Frame = { origin: roundPt(add(add(g.obb.c, best.n, L / 2), alongV, -Wd / 2)), front: roundPt(best.n, 4), along: roundPt(alongV, 4), width: round(Wd), depth: round(L) };
    garages.push({
      id: g.id, owners, type: 2, bays: 1, frame, estimated: true,
      sources: ['S8:982172', 'S8:982171', 'S16:mulberries.png'],
      inferred: ['garage position, size and angle read from a tilted aerial (+/-3 m)', 'Type 1 or Type 2 not visible; gable-front (Type 2) chosen from the roof shape', 'door end chosen as the one with the shorter drive to the road'],
    });
    if (primary.get(owner.id) === g.id) {
      best.drive.id = 'drive-' + owner.id.slice(5);
      driveways.push(best.drive);
      owner.garage = g.id;
      owner.driveway = best.drive.id;
    }
    for (const id of owners.slice(1)) houses.find((h) => h.id === id)!.garage = g.id;
  }

  /* --- in-curtilage parking for houses without their own garage drive: in front when the garden is deep enough, else beside the house --- */
  const axisFree = (c: Pt, hd: Pt): boolean => [-2.1, -1, 0, 1, 2.1].every((k) => grid.free(c[0] + hd[0] * k, c[1] + hd[1] * k, 0.5));
  for (const h of houses) {
    if (h.driveway) continue;
    const grp = groups.find((x) => x.id === h.group)!, f = grp.frame, fv = f.front, rv = f.along;
    const uw = h.unit.s1 - h.unit.s0;
    const sp = SPECS[h.houseType];
    const s = h.door.side === 'left' ? h.unit.s1 - 1.6 : h.door.side === 'right' || h.door.side === 'side' ? h.unit.s0 + (uw > 5 ? 1.7 : uw / 2) : h.unit.s1 - 1.7;
    const wall = add(add(f.origin, rv, s), fv, 0);
    const setback = (() => {
      for (let d = 0.4; d < 14; d += 0.4) {
        if (hedges.some((r) => inRings(add(wall, fv, d), r))) return 0;   // a hedge closes the front garden off from the road: park beside the house
        if ([...scene.roads, ...scene.paths].some((r) => inRings(add(wall, fv, d), r))) return d;
      }
      return 6;
    })();
    const off = Math.max(2.7, Math.min(3.6, setback - 2.2));
    const back: Pt = [-fv[0], -fv[1]];
    const cands: { c: Pt; hd: Pt }[] = [];
    if (setback >= 4.4) cands.push({ c: add(wall, fv, off), hd: back });
    const first = grp.members[0] === h.id, last = grp.members[grp.members.length - 1] === h.id;
    for (const [ok, sS] of [[first, -1.9], [last, f.width + 1.9]] as const) if (ok) for (const d of [3.5, 5.5, 7.5]) cands.push({ c: add(add(f.origin, rv, sS), fv, -d), hd: back });
    cands.push({ c: add(wall, fv, off), hd: back });
    // last resorts: slide the front hardstanding along the wall, clear of a neighbour's forecourt
    if (setback >= 4.4) for (const k of [1.2, -1.2, 2.4, -2.4, 3.6, -3.6]) cands.push({ c: add(add(wall, rv, k), fv, off), hd: back });
    let r: ReturnType<typeof driveFor> = null;
    for (const c of cands) {
      if (!axisFree(c.c, c.hd) || !spotClear(c.c)) continue;
      r = driveFor(c.c, c.hd, { houseId: h.id, garageId: null, big: BIG.includes(h.houseType) && sp.storeys >= 2 });
      if (r) break;
    }
    if (!r) throw new Error('no drive for ' + h.id);
    r.drive.id = 'drive-' + h.id.slice(5);
    driveways.push(r.drive);
    h.driveway = r.drive.id;
  }
  for (const h of houses) if (h.garage && !h.driveway) throw new Error(h.id);
  for (const d of driveways) {   // a second car whose place a later drive's own first place came within reach of is dropped
    if (d.spots.length > 1 && driveways.some((o) => o !== d && o.spots.some((sp) => len(sub([sp.x, sp.y], [d.spots[1].x, d.spots[1].y])) < MIN_SPOT_GAP))) d.spots.length = 1;
  }
  driveways.sort((a, b) => a.id.localeCompare(b.id));
  const gardens = buildGardens({ half: scene.meta.half, roads: scene.roads, paths: scene.paths, water: scene.water, lawns: scene.lawns, hedges: (scene.hedges ?? []).filter((h) => h.border).map((h) => [ribbon(h.p, h.width)]), parcels: PARCELS, cut: [SOUTH_CUT], south: SOUTH_LINE, fenceAdd: FENCE_ADD, fenceCut: FENCE_CUT }, houses, groups, garages, driveways);
  return { houses, groups, garages, driveways, gardens, lightHouse: LIGHT_HOUSE };
}
