/* EXTENSION SLOT 2 — journeys (worker-side JS, ours).
   Concatenated into every render worker (and the main-thread fallback) immediately AFTER city.js, before foliage.js
   and painter.js. See src/engine/source.ts.

   Everything city.js defines at top level is in scope here and can be read or wrapped, notably:
     SCENE, CITY, SEASON (current season object), SEASON_ID, TRAFFIC (the street simulation), FEEDS (route feeds), VEH,
     setSeason(id), cityGround, stamp, offView, drawVehicle, makeCar, soft, mix, polygon, footprintPath, stripeAt ...
   Not yet defined: foliage.js and painter.js (renderFrame). renderFrame calls setSeason(id) on a season change.

   What this file does, from CITY.journeys (built by src/scene/journeys.ts from src/scene/vehicles.ts):
   1. Keeps the kit's pedestrians but thins them to a handful (only the feeds listed in CITY.journeys.peds, with a long
      interval) and drops the kit's cars and bikes (their Butt Lane trips would cross the roundabout's centre).
   2. Paints the mini roundabout (domed white disc, thin ring, give-way lines) as part of the ground, so cars drive over it.
   3. Draws every car itself with the kit's car models: kerb and drive cars that stay put (stamped, so cheap), and the
      journey cars, whose pose is a pure function of the frame's time t. No state is kept between frames, so every
      worker draws identical frames for the same t, and a paused page (t does not advance) holds still. */
const JD = CITY.journeys || null;

/* positionAt:begin  (a copy of positionAt in src/scene/journeys.ts; tests/journeys.test.ts runs both and compares) */
function jMod(a, n) { return ((a % n) + n) % n; }
function jWrap(a) { a = (a + Math.PI) % (2 * Math.PI); if (a < 0) a += 2 * Math.PI; return a - Math.PI; }
function jSampleLeg(leg, u, bound) {
  const t = leg.t;
  let lo = 0, hi = t.length - 1;
  while (hi - lo > 1) { const m = (hi + lo) >> 1; if (t[m] <= u) lo = m; else hi = m; }
  const dt = t[hi] - t[lo];
  const f = dt > 1e-9 ? Math.max(0, Math.min(1, (u - t[lo]) / dt)) : 0;
  const x = leg.x[lo] + (leg.x[hi] - leg.x[lo]) * f;
  const y = leg.y[lo] + (leg.y[hi] - leg.y[lo]) * f;
  const h = leg.h[lo] + jWrap(leg.h[hi] - leg.h[lo]) * f;
  const v = dt > 1e-9 ? Math.hypot(leg.x[hi] - leg.x[lo], leg.y[hi] - leg.y[lo]) / dt : 0;
  const edge = bound - Math.max(Math.abs(x), Math.abs(y));
  const alpha = Math.max(0, Math.min(1, (edge - 1.5) / 4.5));
  return { x, y, h, state: 'driving', alpha, v };
}
function jPositionAt(car, t, bound) {
  const hidden = { x: 0, y: 0, h: 0, state: 'away', alpha: 0, v: 0 };
  const u = jMod(t - car.start, car.period);
  const a = car.legs[0];
  if (u < a.dur) return jSampleLeg(a, u, bound);
  if (car.kind === 'through') return hidden;
  const b = car.legs[1];
  const w = u - a.dur - car.away;
  if (w < 0) return hidden;
  if (w < b.dur) return jSampleLeg(b, w, bound);
  const s = car.spot;
  return { x: s.x, y: s.y, h: s.h, state: 'parked', alpha: 1, v: 0 };
}
/* positionAt:end */

/* ---------- 1. pedestrians: a handful, on the kit's footway routes; no cars, no bikes ---------- */
if (JD) {
  for (let i = FEEDS.length - 1; i >= 0; i--) {
    if (FEEDS[i].kind !== 'ped' || !JD.peds.routes.includes(i)) FEEDS.splice(i, 1);
    else {
      FEEDS[i].interval = JD.peds.interval * (PHONE ? 1.4 : 1);
      if (/^Beck lane walk/.test(SCENE.routes[i].name)) for (const p of FEEDS[i].paths) p.dogWalk = true;   // section 1b: dogs
    }
  }
  setSeason(SEASON_ID || SEASON_Q || SEASONS[0].id);   // rebuild TRAFFIC from the thinned feeds (renderFrame's setSeason reuses FEEDS)
}

/* ---------- 1b. dogs on the lane north of the beck ----------
   Every walker on that lane (the two feeds named "Beck lane walk", tagged dogWalk above) has a small dog on a lead,
   trotting beside them at the same pace. Its coat, which side it is on and how it wags are fixed by the walker's
   serial number (the kit's simulation is deterministic), so every worker draws the same dog. The dog is drawn with the walker
   as one part: the kit's figure, plus the dog before or after it, whichever is further from the camera. */
const DOG_COATS = [['#c9a06a', '#8a6238'], ['#2e2a2c', '#171415'], ['#e8e0cf', '#bfb59d'], ['#8a5a3c', '#5a3822']];   // golden, black, cream, brown
const hasDog = a => !!(a.path && a.path.dogWalk);
const kitPedestrian = pedestrian;
pedestrian = function (a, t) {
  const part = kitPedestrian(a, t);
  if (!hasDog(a)) return part;
  const [x, y] = a.p, d = a.d, n = [-d[1], d[0]], h = a.tall, s = a.walked || 0;
  const K = 1.3, side = rnd(a.id * 2.9 + .6) < .5 ? .72 : -.72,   // K: dogs are drawn 30% up on the sketch's size so they read at the walkers' scale
     [coat, dark] = DOG_COATS[Math.floor(rnd(a.id * 8.3 + .2) * DOG_COATS.length) % DOG_COATS.length];
  const cx = x + d[0] * .3 + n[0] * side, cy = y + d[1] * .3 + n[1] * side;
  const at = (u, v, z) => [cx + (d[0] * u + n[0] * v) * K, cy + (d[1] * u + n[1] * v) * K, z * K];
  const body = soft(coat), ear = soft(dark), bob = Math.abs(Math.cos(s * 3.4)) * .02, ph = s * 3.4;
  const items = [], limb = (p, q, r, col) => items.push({ dep: depthOf([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2]), svg: pfig([{ a: p, b: q, r: r * K, col }]) });
  for (const [u, v, k] of [[.2, .07, 0], [.2, -.07, 1], [-.2, .07, 1], [-.2, -.07, 0]])   // a trot: the diagonal pairs swing together
    limb(at(u, v, .3 + bob), at(u + Math.sin(ph + k * Math.PI) * .13, v, .02), .042, body.m);
  limb(at(-.2, 0, .34 + bob), at(.17, 0, .34 + bob), .1, body.m);                                                  // body
  limb(at(-.2, 0, .38 + bob), at(-.34, 0, .5 + Math.sin(s * 5) * .06), .028, body.m);                                // a wagging tail
  limb(at(.17, 0, .36 + bob), at(.29, 0, .5 + bob), .062, body.m);                                                  // neck
  limb(at(.33, 0, .48 + bob), at(.43, 0, .45 + bob), .04, body.d);                                                  // snout
  for (const v of [.06, -.06]) limb(at(.3, v, .56 + bob), at(.27, v * 1.5, .48 + bob), .028, ear.m);                  // ears
  const head = at(.32, 0, .5 + bob);
  items.push({ dep: depthOf(head) + .01, svg: ball(head, .085 * K, body, .4) });
  items.sort((p, q) => p.dep - q.dep);
  const hand = [x + n[0] * (side > 0 ? .26 : -.26), y + n[1] * (side > 0 ? .26 : -.26), .8 * h + bob];
  const lead = pstick(hand, at(.2, 0, .4 + bob), .01, '#a04a3c');
  const dog = items.map(i => i.svg).join('') + lead;
  const [sx, sy] = P(cx, cy, 0), rx = .27 * K * CAM_K, ry = .12 * K * CAM_K;
  PED_SH += 'M' + f(sx - rx) + ' ' + f(sy) + 'a' + f(rx) + ' ' + f(ry) + ' 0 1 0 ' + f(2 * rx) + ' 0a' + f(rx) + ' ' + f(ry) + ' 0 1 0 ' + f(-2 * rx) + ' 0';
  part.svg = depthOf([cx, cy, 0]) < depthOf([x, y, 0]) ? dog + part.svg : part.svg + dog;
  part.fp = sq((x + cx) / 2 + d[0] * .1, (y + cy) / 2 + d[1] * .1, .8);
  return part;
};

/* ---------- 2. the mini roundabout, painted into the ground layer ---------- */
function jRoundabout() {
  const R = JD.roundabout, [cx, cy] = R.c, snow = !!SEASON.snow;
  const white = snow ? mix(ROAD, '#ffffff', .4) : PAL.marking;   // under snow the paint is barely lighter than the road
  const rim = snow ? .22 : .5, m = CAM_K;
  const ring = (r, w, col, op) => '<path d="' + footprintPath(polygon(cx, cy, r, 56)) + '" fill="none" stroke="' + col + '" stroke-opacity="' + op + '" style="stroke-width:' + f(w * m) + '"/>';
  let g = surface([polygon(cx, cy, R.ring + .9, 48)], ROAD);                             // road colour over the kit's Butt Lane centre dashes, which cross the junction
  g += ring(R.disc + .75, .13, white, snow ? .35 : .85);                                  // the thin ring round the island
  g += surface([polygon(cx, cy, R.disc, 48)], white);                                     // the painted dome
  g += ring(R.disc - .05, .12, snow ? '#b9bfc6' : '#a39e92', rim);                        // its edge, a touch darker
  g += '<path d="' + footprintPath(polygon(cx - .35, cy + .3, R.disc * .55, 32)) + '" fill="' + (snow ? '#ffffff' : '#fbf8ee') + '" opacity=".7"/>';   // a highlight on the dome
  let paint = '';
  for (const a of R.arms) {   // give-way: a broken line across the arm's entering lane
    const d = 7.4, r = [a.u[1], -a.u[0]], p = [cx + a.u[0] * d, cy + a.u[1] * d];
    for (let s = .25; s < a.w - .5; s += .95) paint += stripeAt([p[0] + r[0] * (s + .3), p[1] + r[1] * (s + .3)], r, .6, .3);
  }
  return g + '<path d="' + paint + '" fill="' + white + '" opacity="' + (snow ? '.5' : '.95') + '"/>';
}
if (JD) {
  const groundBase = cityGround;
  cityGround = function () { return groundBase() + jRoundabout(); };
}

/* ---------- 2b. block-paved streets: herringbone block paving ----------
   docs/research.md section 5: Walnut Lane is grey herringbone block paving with a red-brown edge course and a grey kerb
   (Street View, trees.png); Maple Walk and Apple Tree Lane are specified the same way (the design and access statement calls the
   spur roads block paving). Mulberry Lane, Butt Lane and Aspen Lane stay tarmac (Aspen Lane's starts just round the Maple Walk bend). The kit paints every carriageway as tarmac in one
   polygon, so this wraps the kit's ground ink (paintGroundInk, drawn after the road fill and before markings, shadows and
   cars) and repaints just SCENE.pave: the road polygons minus the tarmac streets' carriageways, cut by
   tools/map/prepare.py, so a side road is paved from Mulberry Lane's kerb line and a dead end to its last metre. A flat
   block-grey tint at any zoom, the herringbone and the joints of the edge course only when the camera is close (UPX < .3). */
const PAVED = SCENE.pave && SCENE.pave.length ? SCENE.pave : null;
const PV_BLOCK = '#9a958a', PV_JOINT = '#837f76', PV_COURSE = '#a2634c', PV_KERB = '#898c8c';   // research section 4 samples: #9a958a herringbone, red-brown course, grey kerb
const PV_TILES = new Map();
/* one seamless 8 x 8 cell tile of 90-degree herringbone: blocks of 2 x 1 cells, c px a cell */
function pvTile(c, snow) {
  const night = !!SEASON.night, key = c + (snow ? 's' : '') + (night ? 'n' : ''), hit = PV_TILES.get(key); if (hit) return hit;
  const N = 8, S = N * c, cv = new OffscreenCanvas(S, S), g = cv.getContext('2d');
  const sn = x => snow ? mix(x, '#f6f8fb', .3) : x, base = sn(PV_BLOCK);
  const dusk = x => night ? nightCol(x) : x;   // the tile has its own canvas, which the kit's night wrapper on the ground canvas does not reach
  const tones = [mix(base, '#ffffff', .1), base, mix(base, '#6b675e', .13), mix(base, '#c9a98a', .1)];
  g.fillStyle = dusk(sn(PV_JOINT)); g.fillRect(0, 0, S, S);
  const j = Math.max(.7, c * .12);
  let k = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = (((x - y) % 4) + 4) % 4; if (d !== 0 && d !== 3) continue;
    const w = d === 0 ? 2 : 1, h = d === 0 ? 1 : 2;
    g.fillStyle = dusk(tones[Math.floor(rnd(k++ * 2.37 + .3) * 4) % 4]);
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) g.fillRect(x * c + ox + j / 2, y * c + oy + j / 2, w * c - j, h * c - j);
  }
  PV_TILES.set(key, cv); return cv;
}
function pavedStreets(ctx) {
  const snow = !!SEASON.snow, sn = (x, k = .3) => snow ? mix(x, '#f6f8fb', k) : x;
  const X = Dv(1, 0, 0), Y = Dv(0, 1, 0), o = P(0, 0, 0), fine = UPX < .3;
  ctx.save(); ctx.transform(...X, ...Y, ...o);
  ctx.beginPath(); for (const rings of PAVED) for (const r of rings) { ctx.moveTo(...r[0]); for (let i = 1; i < r.length; i++) ctx.lineTo(...r[i]); ctx.closePath(); }
  ctx.clip('evenodd');
  ctx.fillStyle = sn(PV_BLOCK); const R = HALF + 4; ctx.fillRect(-R, -R, 2 * R, 2 * R);
  if (fine) {   // the herringbone: a cell is .26 m, drawn rotated 45 degrees so the chevrons run along the lane
    const cell = .26, c = Math.max(4, Math.min(24, Math.ceil(cell * 1.6 / UPX)));
    ctx.save(); ctx.rotate(Math.PI / 4); ctx.scale(cell / c, cell / c);
    ctx.fillStyle = ctx.createPattern(pvTile(c, snow), 'repeat'); const Q = R * 1.5 * c / cell; ctx.fillRect(-Q, -Q, 2 * Q, 2 * Q); ctx.restore();
  }
  // the edge course (inside the kerb line) and the grey kerb, along both edges of the carriageway
  const edge = () => { for (const rings of SCENE.roads) for (const r of rings) { ctx.beginPath(); ctx.moveTo(...r[0]); for (const q of r.slice(1)) ctx.lineTo(...q); ctx.closePath(); ctx.stroke(); } };
  ctx.lineJoin = 'round';
  ctx.strokeStyle = sn(PV_COURSE); ctx.lineWidth = .9; edge();   // clipped to the road, so about .45 m shows
  if (fine) { ctx.strokeStyle = sn(mix(PV_COURSE, '#4a2b22', .35)); ctx.lineWidth = .9; ctx.setLineDash([.025, .175]); edge(); ctx.setLineDash([]); }
  ctx.strokeStyle = sn(PV_KERB, .45); ctx.lineWidth = .24; edge();
  ctx.restore();
}
if (PAVED) {
  const groundInkBase = paintGroundInk;
  paintGroundInk = function (ctx) { groundInkBase(ctx); pavedStreets(ctx); };
}

/* ---------- 2c. the large bench ----------
   The kit's `bench` furniture is a fixed 1.6 x .6 m slab that always faces south, so it cannot be scaled or turned. A
   scene.furniture item {k:'bench-large', x, y, a} (a: the direction it faces, degrees in the scene frame) is drawn here
   instead, about 1.8 times the kit's size: pushed into the kit's streetFurniture (so it sorts and is stamped like every other
   street object) and given a cast shadow in the ground layer like the houses and trees have. */
const BENCH = { L: 2.9, D: .85, seat: .8, thick: .1, back: 1.55, wood: '#b08a5e', iron: '#4d5457' };
function benchParts(c, a) {
  const r = a * Math.PI / 180, fx = [Math.cos(r), Math.sin(r)], ux = [fx[1], -fx[0]];   // fx: faces this way; ux: along the seat
  const W = (u, v, z) => [c[0] + ux[0] * u + fx[0] * v, c[1] + ux[1] * u + fx[1] * v, z];
  const box = (u0, u1, v0, v1, z0, z1, mat) => {
    const Q = (k, s) => k === 0 ? [W(s, v0, z0), W(s, v1, z0), W(s, v1, z1), W(s, v0, z1)] : [W(u0, s, z0), W(u1, s, z0), W(u1, s, z1), W(u0, s, z1)];
    const U = [ux[0], ux[1], 0], F = [fx[0], fx[1], 0], neg = n => n.map(x => -x);
    return [[Q(0, u1), U], [Q(0, u0), neg(U)], [Q(1, v1), F], [Q(1, v0), neg(F)], [[W(u0, v0, z1), W(u1, v0, z1), W(u1, v1, z1), W(u0, v1, z1)], [0, 0, 1]]]
      .filter(([, n]) => vis(n)).map(([q, n]) => shape(q, toneI(n, mat), .6)).join('');
  };
  const groove = (u0, u1, v, z, col) => '<path d="' + pd([W(u0, v, z), W(u1, v, z)], false) + '" fill="none" stroke="' + col + '" stroke-opacity=".7" stroke-linecap="round" style="stroke-width:' + (.035 * CAM_K).toFixed(2) + '"/>';
  const h = BENCH.L / 2, d = BENCH.D / 2, wood = soft(BENCH.wood), iron = soft(BENCH.iron), dark = mix(BENCH.wood, '#2b2118', .45);
  const vb = -d + .09, at = (u, v, z) => W(u, v, z);
  const back = { at: at(0, -d + .04, (BENCH.seat + BENCH.back) / 2), svg: box(-h, h, -d, vb, BENCH.seat - .1, BENCH.back, wood) + (vis([-fx[0], -fx[1], 0]) ? groove(-h + .1, h - .1, -d - .002, BENCH.back - .28, dark) + groove(-h + .1, h - .1, -d - .002, BENCH.back - .6, dark) : '') + (vis([fx[0], fx[1], 0]) ? groove(-h + .1, h - .1, vb + .002, BENCH.back - .28, dark) + groove(-h + .1, h - .1, vb + .002, BENCH.back - .6, dark) : '') };
  const seat = { at: at(0, 0, BENCH.seat - .05), svg: box(-h, h, -d, d, BENCH.seat - BENCH.thick, BENCH.seat, wood) + groove(-h + .06, h - .06, -d / 3, BENCH.seat + .002, dark) + groove(-h + .06, h - .06, d / 3, BENCH.seat + .002, dark) };
  const legs = [-1, 1].map(s => ({ at: at(s * (h - .14), 0, BENCH.seat / 2), svg: box(s * (h - .14) - .07, s * (h - .14) + .07, -d + .05, d - .05, 0, BENCH.seat - BENCH.thick, iron) }));
  return { svg: byDepth([back, seat, ...legs]), shadow: [[-h, -d], [h, -d], [h, d], [-h, d]].map(([u, v]) => W(u, v, 0)).concat([[-h, d], [h, d], [-h, -d], [h, -d]].map(([u, v]) => W(u, v, BENCH.seat))),
           rear: [[-h, -d], [h, -d]].flatMap(([u, v]) => [W(u, v, 0), W(u, v, BENCH.back)]), fp: [[-h, -d], [h, -d], [h, d], [-h, d]].map(([u, v]) => W(u, v, 0).slice(0, 2)) };
}
const BENCHES = (SCENE.furniture || []).filter(fu => fu.k === 'bench-large');
if (BENCHES.length) {
  const benches = BENCHES.map(fu => {
    const probe = benchParts([fu.x, fu.y], fu.a || 0), fp = probe.fp.map(q => [q[0] + (q[0] - fu.x) * .06, q[1] + (q[1] - fu.y) * .06]);
    return { fp, h: BENCH.back, draw: () => benchParts([fu.x, fu.y], fu.a || 0).svg, at: [fu.x, fu.y], a: fu.a || 0 };
  });
  for (const b of benches) streetFurniture.push(obj(b.fp, b.h, b.draw));
  const groundBench = cityGround;
  cityGround = function () {   // the shadow in the same wash as the houses' and trees' (kit's cityGround), clipped to the plate
    let sh = '';
    for (const b of benches) { const p = benchParts(b.at, b.a); sh += castShadow(p.shadow) + castShadow(p.rear); }
    return groundBench() + clipTo(atZ(BASE_CORNERS, 0), '<g opacity="' + (SEASON.wet ? '.18' : SEASON.haze ? '.14' : SEASON.snow ? '.3' : '.45') + '">' + sh + '</g>');
  };
}

/* ---------- 2d. the mini-roundabout sign ----------
   scene.furniture item {k:'sign-roundabout', x, y, a} (a: the way its face looks, scene degrees): the blue round "roundabout" sign on a
   slim pole, as on the approach to the roundabout (the kit has no road signs). Three small white dots stand for its three arrows. */
for (const fu of (SCENE.furniture || []).filter(f => f.k === 'sign-roundabout')) {
  const r = (fu.a || 0) * Math.PI / 180, f = [Math.cos(r), Math.sin(r)], u = [-f[1], f[0]], R = .42, z0 = 2.15;
  const disc = (rad, off, cu = 0, cz = 0) => Array.from({ length: 14 }, (_, i) => { const t = i * Math.PI / 7; return [fu.x + f[0] * off + u[0] * (cu + Math.cos(t) * rad), fu.y + f[1] * off + u[1] * (cu + Math.cos(t) * rad), z0 + cz + Math.sin(t) * rad]; });
  const draw = () => {
    let g = stick([fu.x, fu.y, 0], [fu.x, fu.y, z0 - R + .02], .045, '#5d6265');
    if (vis([f[0], f[1], 0])) {
      g += shape(disc(R, .04), '#f2f2ee', .5) + shape(disc(R - .05, .045), '#2b63b3', .5);
      for (let k = 0; k < 3; k++) { const t = Math.PI / 2 + k * 2 * Math.PI / 3; g += shape(disc(.06, .05, Math.cos(t) * .17, Math.sin(t) * .17), '#f2f2ee', .5); }
    } else g += shape(disc(R, -.04), '#8c9094', .5);
    return g;
  };
  streetFurniture.push(obj([[fu.x - .15, fu.y - .15], [fu.x + .15, fu.y - .15], [fu.x + .15, fu.y + .15], [fu.x - .15, fu.y + .15]], z0 + R, draw));
}

/* ---------- 3. cars ----------
   At night a moving car shows two white headlights at the front and two red tail lights at the back (the kit's light
   faces, recoloured with colours in LIT so the dusk wash leaves them bright, plus a small bright dot on each), throws a
   soft beam on the road ahead and a red glow behind; those are part of the car's own drawing, so they move with it.
   Parked cars have no lights at all. Front is the heading, so a reversing car shows its headlights on the side it is facing. */
const J_MODELS = new Map(), J_HEAD = '#fff3c4', J_TAIL = '#ff5a44';
const J_HEAD_MAT = { l: J_HEAD, m: J_HEAD, d: J_HEAD }, J_TAIL_MAT = { l: J_TAIL, m: J_TAIL, d: J_TAIL };
LIT.add(J_TAIL);   // J_HEAD is already in the kit's LIT set
function jModel(kind) {
  if (!J_MODELS.has(kind)) J_MODELS.set(kind, makeCar(kind, { plate: VEH.plate || '#f2f2ee', frontPlate: VEH.frontPlate || VEH.plate || '#f2f2ee' }));
  return J_MODELS.get(kind);
}
/* the car's ground footprint */
function jBox(M, x, y, d) {
  const n = [-d[1], d[0]], hl = M.L / 2, hw = M.W / 2;
  return [[-hl, -1], [hl, -1], [hl, 1], [-hl, 1]].map(([a, b]) => [x + d[0] * a + n[0] * hw * b, y + d[1] * a + n[1] * hw * b]);
}
/* lamp dots on the lit faces (moving cars only); halo: a soft ring round each */
function jLamps(kind, M, x, y, d, halo) {
  const T = CAR_TYPES[kind], hw = M.W / 2, W = (u, v, z) => P(x + d[0] * u - d[1] * v, y + d[1] * u + d[0] * v, z);
  const dot = (at, col) => { const [X, Y] = at; return (halo ? '<circle cx="' + f(X) + '" cy="' + f(Y) + '" r="' + f(.34 * CAM_K) + '" fill="' + col + '" opacity=".3"/>' : '') + '<circle cx="' + f(X) + '" cy="' + f(Y) + '" r="' + f(.1 * CAM_K) + '" fill="' + col + '"/>'; };
  let g = '';
  if (vis([d[0], d[1], 0])) for (const s of [1, -1]) g += dot(W(M.L / 2 + .01, s * (hw - .29), T.nose - .2), J_HEAD);
  if (vis([-d[0], -d[1], 0])) for (const s of [1, -1]) g += dot(W(-M.L / 2 - .01, s * (hw - .24), T.tail - .28), J_TAIL);
  return g;
}
/* the beam: a few stacked ellipses reaching `len` m in front of the nose, brightest next to the car */
function jBeam(M, x, y, d, len = 7.5) {
  const hl = M.L / 2, n = 7, a = .5;
  let s = '';
  for (let k = n; k >= 1; k--) {
    const Lk = len * k / n, w = .8 + 1.5 * k / n, c = hl + Lk / 2;
    const ring = Array.from({ length: 20 }, (_, i) => { const th = i * Math.PI / 10, u = c + Math.cos(th) * Lk / 2, v = Math.sin(th) * w; return [x + d[0] * u - d[1] * v, y + d[1] * u + d[0] * v]; });
    s += '<g opacity="' + (a / n * 1.4).toFixed(3) + '">' + shape(atZ(ring, .03 + .001 * (n - k)), J_HEAD, 0) + '</g>';
  }
  return s;
}
const jGlow = (M, x, y, d) => lightPool(x - d[0] * (M.L / 2 + .5), y - d[1] * (M.L / 2 + .5), 1.5, J_TAIL, .4);   // the red glow behind
function jSvg(kind, colour, x, y, d, v, lamps) {
  const M = jModel(kind), night = !!SEASON.night, mats = { paint: soft(colour), tail: night && lamps ? J_TAIL_MAT : v < 1.2 ? V_BRAKE : V_TAIL };   // brake lights while slow or stopped
  if (night && lamps) mats.head = J_HEAD_MAT;
  return drawVehicle(M, { c: [x, y], d, z: 0, mats, w: .5 }) + (night && lamps ? jLamps(kind, M, x, y, d, lamps > 1) : '');
}
/* a car that stays put: painted once per camera (stamp) */
function jStill(key, model, colour, x, y, h) {
  const M = jModel(model), d = [Math.cos(h), Math.sin(h)], fp = jBox(M, x, y, d);
  if (offView(fp, 0, M.H)) return null;
  return { fp, h: M.H, svg: stamp(key, () => jSvg(model, colour, x, y, d, 5, 0), fp, 0, M.H + .3) };
}
/* a moving car: the car, and at night its beam and tail glow as two flat parts of their own, so they sort with the road, not with the car */
function jMoving(model, colour, p) {
  const M = jModel(model), d = [Math.cos(p.h), Math.sin(p.h)], night = !!SEASON.night, fp = jBox(M, p.x, p.y, d);
  const a = p.alpha, fade = s => a < 1 ? '<g opacity="' + a.toFixed(2) + '">' + s + '</g>' : s;
  const out = [];
  if (night) {
    const hl = M.L / 2, ahead = [[hl, -2.4], [hl + 8, -2.4], [hl + 8, 2.4], [hl, 2.4]], behind = [[-hl - 2.3, -1.9], [-hl, -1.9], [-hl, 1.9], [-hl - 2.3, 1.9]];
    const at = r => r.map(([u, v]) => [p.x + d[0] * u - d[1] * v, p.y + d[1] * u + d[0] * v]);
    const bf = at(ahead), gf = at(behind);
    if (!offView(bf, 0, .1)) out.push({ fp: bf, h: .1, draw: () => fade(jBeam(M, p.x, p.y, d)) });
    if (!offView(gf, 0, .1)) out.push({ fp: gf, h: .1, draw: () => fade(jGlow(M, p.x, p.y, d)) });
  }
  if (!offView(fp, 0, M.H)) out.push({ fp, h: M.H, draw: () => fade(jSvg(model, colour, p.x, p.y, d, p.v, 2)) });
  return out;
}
/* The owner's car (JD.owner) sits on its drive until the page says when it was clicked: the render message carries that
   simulation time (`depart`, see source.ts), and the car's timetable starts then. With no click `start` stays at JD's
   "never" value, so jPositionAt returns the parked pose. Same message, same pose, whichever worker draws the frame. */
let J_DEPART = null, J_OWNER = null;
function setOwnerDeparture(t) { J_DEPART = typeof t === 'number' && isFinite(t) ? t : null; }
function journeyParts(t) {
  const parts = flagParts(t);
  if (!JD) return parts.filter(Boolean);
  for (const k of JD.parked) parts.push(jStill('jp' + k.id, k.model, k.colour, k.x, k.y, k.h));
  const add = (c, p) => {
    if (p.state === 'away' || p.alpha < .03) return;
    if (p.state === 'parked') parts.push(jStill('jr' + c.id, c.model, c.colour, p.x, p.y, p.h));
    else parts.push(...jMoving(c.model, c.colour, p));
  };
  for (const c of JD.cars) add(c, jPositionAt(c, t, JD.bound));
  J_OWNER = null;
  if (JD.owner) {
    const c = JD.owner;
    J_OWNER = jPositionAt(J_DEPART === null ? c : { ...c, start: J_DEPART }, t, JD.bound);
    add(c, J_OWNER);
  }
  return parts.filter(Boolean);
}

/* The click target: the outline of the owner's car on screen (canvas CSS pixels, like the lit house's), while it is parked
   and in view; otherwise null. src/engine/source.ts adds it to the frame as `car`. */
function jHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = list => { const h = []; for (const q of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } return h.slice(0, -1); };
  return half(p).concat(half(p.slice().reverse()));
}
function ownerCarOutline() {
  if (!JD || !JD.owner || !J_OWNER || J_OWNER.state !== 'parked' || !VIEW_BOX) return null;
  const M = jModel(JD.owner.model), p = J_OWNER, fp = jBox(M, p.x, p.y, [Math.cos(p.h), Math.sin(p.h)]);
  if (offView(fp, 0, M.H)) return null;
  const kx = FIG_W / VIEW_BOX[0], ky = FIG_H / VIEW_BOX[1];
  return jHull(fp.flatMap(q => [P(q[0], q[1], 0), P(q[0], q[1], M.H)])).map(([x, y]) => [Math.round(x * kx * 10) / 10, Math.round(y * ky * 10) / 10]);
}

/* ---------- 2d. the flag beside the bench (summer only) ----------
   Each bench-large has a 5.2 m pole standing 1 m south-west (true compass, from meta.north) of its centre, flying a Union flag
   1.8 x 0.9 m that stirs in the wind. It is drawn every frame from t (EXTRA parts are not cached), so it moves; a paused page holds still. */
const FLAG = { H: 5.2, L: 1.8, D: .9 };
const NORTH_V = SCENE.meta.north, EAST_V = [NORTH_V[1], -NORTH_V[0]];
const SW_V = (() => { const s = [-NORTH_V[0] - EAST_V[0], -NORTH_V[1] - EAST_V[1]], k = Math.hypot(s[0], s[1]); return [s[0] / k, s[1] / k]; })();
const POLE_V = [SW_V[0] - NORTH_V[0] - 2 * EAST_V[0], SW_V[1] - NORTH_V[1] - 2 * EAST_V[1]];   // from the bench: 1 m south-west, then 1 m further south and 2 m west
const WEST_V = [-EAST_V[0], -EAST_V[1]];   // the flag flies west
const JACK = { blue: '#1d2f78', white: '#f4f1e8', red: '#c8402f' };
// the flag in its own units, 2 wide and 1 high (X along the fly, Y down from the hoist); clipped to that rectangle
const flagCut = (a, b, k, v) => { const t = (v - a[k]) / (b[k] - a[k]); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
function flagClip(pts) {
  for (const [k, v, keep] of [[0, 0, 1], [0, 2, -1], [1, 0, 1], [1, 1, -1]]) {
    const inside = q => (q[k] - v) * keep >= 0, out = [];
    pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length], ia = inside(a), ib = inside(b); if (ia) out.push(a); if (ia !== ib) out.push(flagCut(a, b, k, v)); });
    pts = out;
  }
  return pts;
}
const flagBand = (c, s, a) => [[-1, c - s + a], [3, c + 3 * s + a], [3, c + 3 * s - a], [-1, c - s - a]];   // a diagonal stripe of half-width a (vertical), clipped later
const flagBox = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const JACK_PARTS = [
  [JACK.blue, flagBox(0, 0, 2, 1)],
  [JACK.white, flagClip(flagBand(0, .5, .085))], [JACK.white, flagClip(flagBand(1, -.5, .085))],
  [JACK.white, flagBox(.8, 0, 1.2, 1)], [JACK.white, flagBox(0, .3, 2, .7)],
  [JACK.red, flagClip(flagBand(0, .5, .035))], [JACK.red, flagClip(flagBand(1, -.5, .035))],
  [JACK.red, flagBox(.9, 0, 1.1, 1)], [JACK.red, flagBox(0, .4, 2, .6)],
];
function flagSvg(x, y, t, cloth) {
  const at = (X, Y) => {   // the cloth point: out along the wind, and a slight stir (sideways and up and down) growing toward the fly
    const u = X / 2, w = Math.sin(t * 5.5 - u * 6.5) * .08 * u, lift = Math.sin(t * 3.7 - u * 4) * .035 * u;
    return [x + WEST_V[0] * u * FLAG.L - WEST_V[1] * w, y + WEST_V[1] * u * FLAG.L + WEST_V[0] * w, FLAG.H - .12 - Y * FLAG.D - .05 * u * u + lift];
  };
  const edges = (pts, n = 6) => pts.flatMap((a, i) => { const b = pts[(i + 1) % pts.length]; return Array.from({ length: n }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); });
  let out = stick([x, y, 0], [x, y, FLAG.H], .05, '#d8d2c0') + ball([x, y, FLAG.H + .08], .09, soft('#b9a46a'), .4);   // ball takes a soft() material, stick and shape a colour string
  if (cloth) for (const [col, poly] of JACK_PARTS) out += shape(edges(poly).map(([X, Y]) => at(X, Y)), col, .15);
  return out;
}
function flagParts(t) {   // the pole stands all year; the Union flag is up in spring and summer
  const cloth = SEASON.id === 'summer' || SEASON.id === 'spring';
  return (SCENE.furniture || []).filter(fu => fu.k === 'bench-large').map(fu => {
    const x = fu.x + POLE_V[0], y = fu.y + POLE_V[1];
    return { fp: rect(x, y, .6, .6), h: FLAG.H + .3, draw: tt => flagSvg(x, y, tt, cloth) };
  });
}

/* ---------- labels: road names and plot numbers, returned as text positions ----------
   The kit paints with Path2D and has no text, so the page draws these itself, over the picture. The page sends m.labels = {road, plot, type};
   each label is {text, x, y, a} in canvas CSS pixels, with a the angle in degrees (roads follow their line; plots are level).
   Road names sit mid-street, plus one more for every 60 m; a plot number sits on its dwelling's roof, over the middle of the footprint. */
function alongLine(p, s) {   // the point s metres along a polyline, and its unit direction
  for (let i = 1; i < p.length; i++) {
    const dx = p[i][0] - p[i - 1][0], dy = p[i][1] - p[i - 1][1], d = Math.hypot(dx, dy) || 1;
    if (s <= d || i === p.length - 1) { const u = Math.min(1, s / d); return [p[i - 1][0] + dx * u, p[i - 1][1] + dy * u, dx / d, dy / d]; }
    s -= d;
  }
  return null;
}
function labelsOut(flags) {
  if (!flags || !VIEW_BOX || !(flags.road || flags.plot || flags.type)) return [];
  const kx = FIG_W / VIEW_BOX[0], ky = FIG_H / VIEW_BOX[1], out = [];
  const screen = (x, y, z) => { const q = P(x, y, z); return [q[0] * kx, q[1] * ky]; };
  const on = ([x, y]) => x >= 0 && y >= 0 && x <= FIG_W && y <= FIG_H;
  const add = (kind, text, [x, y], a) => { if (on([x, y])) out.push({ kind, text, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, a: Math.round(a) }); };
  // ponytail: a road name is dropped when a sample along it falls inside a house's screen outline (so houses in front hide it, and houses behind drop it too). Upgrade: depth-test each house.
  const hulls = flags.road ? HOUSES.houses.filter(h => h.footprint && h.ridge != null).map(h => jHull(h.footprint.flatMap(q => [screen(q[0], q[1], 0), screen(q[0], q[1], h.ridge)]))) : [];
  const inHull = (p, hull) => { let side = 0; for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length], c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); if (c) { if (side && Math.sign(c) !== side) return false; side = Math.sign(c); } } return side !== 0; };
  const hidden = (A, a, text) => { const w = text.length * 6.5, r = a * Math.PI / 180; for (let d = -w / 2; d <= w / 2; d += 5) { const p = [A[0] + Math.cos(r) * d, A[1] + Math.sin(r) * d]; if (hulls.some(hu => inHull(p, hu))) return true; } return false; };
  if (flags.road) for (const st of SCENE.streets || []) {
    let L = 0;
    for (let i = 1; i < st.p.length; i++) L += Math.hypot(st.p[i][0] - st.p[i - 1][0], st.p[i][1] - st.p[i - 1][1]);
    const n = Math.max(1, Math.round(L / 60));
    for (let k = 0; k < n; k++) {
      let s = L * (k + .5) / n, q = alongLine(st.p, s), A = screen(q[0], q[1], 0), B = screen(q[0] + q[2] * 2, q[1] + q[3] * 2, 0);
      if (JD) {   // a name never runs over the mini roundabout: if its text would reach the ring, slide it along the street to just clear of it, on the longer side
        const C = JD.roundabout.c, clear = JD.roundabout.ring + 1.5 + (st.name.length * 6.5 / 2) / ((Math.hypot(B[0] - A[0], B[1] - A[1]) / 2) || 1);
        let sc = 0, best = Infinity;
        for (let m = 0; m <= L; m += 1) { const r = alongLine(st.p, m); const d = Math.hypot(r[0] - C[0], r[1] - C[1]); if (d < best) { best = d; sc = m; } }
        if (best < clear && Math.abs(s - sc) < clear) {
          s = sc + (L - sc > sc ? clear : -clear);
          if (s < 0 || s > L) continue;
          q = alongLine(st.p, s); A = screen(q[0], q[1], 0); B = screen(q[0] + q[2] * 2, q[1] + q[3] * 2, 0);
        }
      }
      let a = Math.atan2(B[1] - A[1], B[0] - A[0]) * 180 / Math.PI;
      if (a > 90) a -= 180; else if (a < -90) a += 180;   // read left to right
      if (!hidden(A, a, st.name)) add('road', st.name, A, a);
    }
  }
  const spots = new Map();   // a type label is drawn once per run of one type in a group (a semi pair gets one), at the run's middle
  if (flags.plot || flags.type) for (const h of HOUSES.houses) {
    if (h.plot == null || !h.footprint || h.ridge == null) continue;
    const n = h.footprint.length, c = h.footprint.reduce((s, q) => [s[0] + q[0] / n, s[1] + q[1] / n], [0, 0]);
    if (!flags.type) { add('plot', 'Plot ' + h.plot, screen(c[0], c[1], h.ridge + .4), 0); continue; }
    const k = h.group + '|' + h.houseType, t = spots.get(k) || spots.set(k, { n: 0, x: 0, y: 0, z: h.ridge, text: h.houseType }).get(k);
    t.n++; t.x += c[0]; t.y += c[1];
  }
  for (const t of spots.values()) add('plot', t.text, screen(t.x / t.n, t.y / t.n, t.z + .4), 0);
  return out;
}

/* ---------- 4. hawthorn blossom: white, not lilac ----------
   The kit shades every tree palette towards violet (soft()), which turns a near-white blossom pink. A rule with
   "cream": true gets a warm white palette whose shadows lean green-grey instead. */
const jTreeLook = treeLook;
treeLook = function (tr) {
  const o = jTreeLook(tr);
  if (tr.rule.cream && tr.rule.blossom && SEASON.leaves === 'blossom' && !SEASON.night && !o.cream) {
    const b = tr.rule.blossom, pal = (c, g) => ({ l: c, m: mix(c, g, .3), d: mix(c, g, .55) });
    o.m = pal(b, '#b7c49a');
    o.m2 = pal(mix(b, '#d6ecae', .5), '#a0b87a');
    o.cream = true;
  }
  return o;
};

/* The kit's falling petals are always pink. Hawthorn sheds white ones: draw the kit's pass once for the other blossom
   (cherry) and once for the cream rules, recolouring that second pass. */
const jPetals = petals;
petals = function (t) {
  const rules = [...new Set(TREES.map(tr => tr.rule).filter(r => r.blossom))], cream = rules.filter(r => r.cream);
  if (!cream.length) return jPetals(t);
  const only = keep => { for (const r of rules) r.blossom = keep.includes(r) ? r._b : undefined; };
  for (const r of rules) r._b = r.blossom;
  let out;
  try {
    only(rules.filter(r => !r.cream)); out = jPetals(t);
    only(cream); out += jPetals(t).replaceAll('#c98a9c', '#c4c2a6').replaceAll('#ffe6ec', '#fffdf2').replaceAll('#fbd3dd', '#f4f0d6');
  } finally { only(rules); }
  return out;
};
