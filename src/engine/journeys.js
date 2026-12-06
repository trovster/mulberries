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
    else FEEDS[i].interval = JD.peds.interval * (PHONE ? 1.4 : 1);
  }
  setSeason(SEASON_ID || SEASON_Q || SEASONS[0].id);   // rebuild TRAFFIC from the thinned feeds (renderFrame's setSeason reuses FEEDS)
}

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
  const key = c + (snow ? 's' : ''), hit = PV_TILES.get(key); if (hit) return hit;
  const N = 8, S = N * c, cv = new OffscreenCanvas(S, S), g = cv.getContext('2d');
  const sn = x => snow ? mix(x, '#f6f8fb', .3) : x, base = sn(PV_BLOCK);
  const tones = [mix(base, '#ffffff', .1), base, mix(base, '#6b675e', .13), mix(base, '#c9a98a', .1)];
  g.fillStyle = sn(PV_JOINT); g.fillRect(0, 0, S, S);
  const j = Math.max(.7, c * .12);
  let k = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const d = (((x - y) % 4) + 4) % 4; if (d !== 0 && d !== 3) continue;
    const w = d === 0 ? 2 : 1, h = d === 0 ? 1 : 2;
    g.fillStyle = tones[Math.floor(rnd(k++ * 2.37 + .3) * 4) % 4];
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

/* ---------- 3. cars ---------- */
const J_MODELS = new Map();
function jModel(kind) {
  if (!J_MODELS.has(kind)) J_MODELS.set(kind, makeCar(kind, { plate: VEH.plate || '#f2f2ee', frontPlate: VEH.frontPlate || VEH.plate || '#f2f2ee' }));
  return J_MODELS.get(kind);
}
function jBox(M, x, y, d) {
  const n = [-d[1], d[0]], hl = M.L / 2, hw = M.W / 2;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + d[0] * hl * a + n[0] * hw * b, y + d[1] * hl * a + n[1] * hw * b]);
}
const jSvg = (M, colour, x, y, d, v) => drawVehicle(M, { c: [x, y], d, z: 0, mats: { paint: soft(colour), tail: v < 1.2 ? V_BRAKE : V_TAIL }, w: .5 });   // brake lights while slow or stopped
/* a car that stays put: painted once per camera (stamp) */
function jStill(key, model, colour, x, y, h) {
  const M = jModel(model), d = [Math.cos(h), Math.sin(h)], fp = jBox(M, x, y, d);
  if (offView(fp, 0, M.H)) return null;
  return { fp, h: M.H, svg: stamp(key, () => jSvg(M, colour, x, y, d, 5), fp, 0, M.H + .3) };
}
function jMoving(model, colour, p) {
  const M = jModel(model), d = [Math.cos(p.h), Math.sin(p.h)], fp = jBox(M, p.x, p.y, d);
  if (offView(fp, 0, M.H)) return null;
  const a = p.alpha;
  return { fp, h: M.H, draw: () => { const s = jSvg(M, colour, p.x, p.y, d, p.v); return a < 1 ? '<g opacity="' + a.toFixed(2) + '">' + s + '</g>' : s; } };
}
function journeyParts(t) {
  if (!JD) return [];
  const parts = [];
  for (const k of JD.parked) parts.push(jStill('jp' + k.id, k.model, k.colour, k.x, k.y, k.h));
  for (const c of JD.cars) {
    const p = jPositionAt(c, t, JD.bound);
    if (p.state === 'away' || p.alpha < .03) continue;
    parts.push(p.state === 'parked' ? jStill('jr' + c.id, c.model, c.colour, p.x, p.y, p.h) : jMoving(c.model, c.colour, p));
  }
  return parts.filter(Boolean);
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
