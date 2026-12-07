/* EXTENSION SLOT 1: houses (worker-side JS, ours).
   Concatenated into every render worker (and the main-thread fallback) in the position the kit calls "landmarks":
   after projection.js, models.js, streetFigures.js and the data block, and BEFORE city.js. See src/engine/source.ts.

   Globals already defined when this file runs: SCENE, CITY, HOUSES (the inventory from src/scene/houses.ts: houses,
   groups, garages, driveways), and the projection + model kit (P, Dv, mix, tone, soft, shape, edge, vis, ...).
   NOT yet defined (city.js has not run): findBuilding, block, walls, roofOver, planOrder, ccw, UPX, SEASON, snowy's
   callers... Use them only inside functions that run later (LANDMARKS[].build(), the draw callbacks, CITY_EXTRA).

   Vocabulary (docs/houses.md): frame (local s/d/z), skin (a wall with openings), win/door/surround/porch parts,
   roofSection (gable roof + barge boards), frontGable, dormer, chimney, conservatory, garage. Every dwelling and every
   garage in the scene is replaced by a landmark; drives are added to SCENE.paths so they paint on the ground. */
const LANDMARKS = [];

function CITY_EXTRA(t) {
  return typeof journeyParts === 'function' ? journeyParts(t) : [];
}

/* ---------- block-paved drives go on the ground (before city.js reads SCENE) ---------- */
for (const d of HOUSES.driveways) SCENE.paths.push([d.polygon]);

/* ---------- gardens: grass on every front and back garden, put on the ground with the greens (drives, footways and roads paint over it) ---------- */
for (const rings of HOUSES.gardens.lawns) SCENE.lawns.push({ kind: 'garden', r: rings });

/* ---------- house lights ----------
   Windows are lit (the kit's never-dimmed colours) for a deterministic third of the houses when SEASON.night is set, and for
   HOUSES.lightHouse exactly when SEASON.homeLights is set, by day or night. The page asks for that house's screen outline
   after each frame with homeLightsOutline(): the convex hull of its footprint projected at ground and ridge height, in CSS
   pixels relative to the canvas (null when it is off screen). */
let HOME_LIGHTS = null, LIT_MODEL = null;   // LIT_MODEL: the model of the group holding the lights house (sky.js re-stamps just that one on a toggle)
function homeLightsOutline() { return HOME_LIGHTS ? HOME_LIGHTS() : null; }

(function houseComponents() {
  const WHITE = '#e8e6e0', TRIM = '#f0eee8', GLASS = '#7d919d', GLINT = '#a9bac3', SILL = '#d6cebf', HEAD = '#bfae92', TILE = '#b0634a', CAP = '#b9a690', POT = '#a8573b';
  const H = HOUSES.houses, byId = new Map(H.map(h => [h.id, h]));
  const LIGHTS = ['#ffd98a', '#ffe7a8', '#fde9b0', '#fff3c4'];
  const isLit = h => (h.id === HOUSES.lightHouse ? !!SEASON.homeLights : !!SEASON.night && ((h.plot * 0.618034) % 1) < 0.34);

  /* ---- local frame: s along the front (left to right as seen from the street), d back from the front wall, z up ---- */
  const loc = F => {
    const [ox, oy] = F.origin, [fx, fy] = F.front, [rx, ry] = F.along;
    return { W: (s, d, z = 0) => [ox + rx * s - fx * d, oy + ry * s - fy * d, z], N: (a, b) => [rx * a - fx * b, ry * a - fy * b, 0] };
  };
  const ringOf = (L, s0, s1, d0, d1) => [L.W(s0, d0), L.W(s1, d0), L.W(s1, d1), L.W(s0, d1)].map(p => [p[0], p[1]]);
  const snow = () => SEASON.snow;
  const roofCol = c => (snow() ? snowy(c, .92) : c);
  const toner = n => { const memo = new Map(); return c => { let v = memo.get(c); if (!v) memo.set(c, v = tone(n, soft(c))); return v; }; };
  const quad = (pts, col, w = 0) => shape(pts, col, w);
  const line = (a, b, c, w) => edge(a, b, c, w);

  /* ---- a wall face: where the painted elevation goes. start corner, direction along it, outward normal ---- */
  function faceOf(L, kind, Wd, D) {
    const f = { front: [L.W(0, 0), L.N(1, 0), L.N(0, -1), Wd], right: [L.W(Wd, 0), L.N(0, 1), L.N(1, 0), D], back: [L.W(Wd, D), L.N(-1, 0), L.N(0, 1), Wd], left: [L.W(0, D), L.N(0, -1), L.N(-1, 0), D] }[kind];
    const [p0, u, n, len] = f;
    return { p0, u, n, len, at: (s, z, off = 0) => [p0[0] + u[0] * s + n[0] * off, p0[1] + u[1] * s + n[1] * off, z] };
  }

  /* ---- boxes in the local frame: the visible faces, shaded; used for stacks, pilasters, slabs, posts ---- */
  function box(L, s0, s1, d0, d1, z0, z1, col, capCol, w = 0) {
    const P = (s, d, z) => L.W(s, d, z);
    const faces = [
      [[P(s0, d0, z0), P(s1, d0, z0), P(s1, d0, z1), P(s0, d0, z1)], L.N(0, -1)],
      [[P(s1, d1, z0), P(s0, d1, z0), P(s0, d1, z1), P(s1, d1, z1)], L.N(0, 1)],
      [[P(s0, d1, z0), P(s0, d0, z0), P(s0, d0, z1), P(s0, d1, z1)], L.N(-1, 0)],
      [[P(s1, d0, z0), P(s1, d1, z0), P(s1, d1, z1), P(s1, d0, z1)], L.N(1, 0)],
    ];
    let out = '';
    for (const [pts, n] of faces) if (vis(n)) out += quad(pts, tone(n, soft(col)), w);
    return out + quad([P(s0, d0, z1), P(s1, d0, z1), P(s1, d1, z1), P(s0, d1, z1)], capCol || tone([0, 0, 1], soft(col)), w);
  }

  /* ---- openings painted on a wall face ---- */
  const Z = { g0: 0.9, g1: 2.15, f0: 3.4, f1: 4.5 };
  function opening(F, T, o, z0, z1, off, house) {
    if (UPX > 0.9) return '';
    const x0 = o.s - o.w / 2, x1 = o.s + o.w / 2, P = (s, z, d = 0) => F.at(s, z, off + d);
    let out = '';
    const fine = UPX < 0.5, finer = UPX < 0.22;
    if (o.k === 'door' || o.k === 'arch') return doorLeaf(F, T, o, off, house, finer);
    if (o.k === 'french') { z0 = 0.05; z1 = 2.2; }
    if (fine) {
      out += quad([P(x0 - 0.12, z1), P(x1 + 0.12, z1), P(x1 + 0.12, z1 + 0.1), P(x0 - 0.12, z1 + 0.1)], T(HEAD));            // flat head
      out += quad([P(x0 - 0.1, z0 - 0.08, 0.06), P(x1 + 0.1, z0 - 0.08, 0.06), P(x1 + 0.1, z0, 0.06), P(x0 - 0.1, z0, 0.06)], T(SILL)); // sill
    }
    out += quad([P(x0, z0), P(x1, z0), P(x1, z1), P(x0, z1)], T(WHITE), fine && UPX < 0.34 ? 0.3 : 0);                          // uPVC frame
    const i = 0.07, g0 = z0 + i, g1 = z1 - i, lit = isLit(house);
    const panes = o.k === 'win2' ? 4 : o.k === 'bigwin' ? 3 : o.k === 'narrow' ? 1 : 2;
    const pw = (o.w - 2 * i) / panes;
    for (let k = 0; k < panes; k++) {
      const a = x0 + i + pw * k + (k ? 0.025 : 0), b = x0 + i + pw * (k + 1) - (k < panes - 1 ? 0.025 : 0);
      out += quad([P(a, g0), P(b, g0), P(b, g1), P(a, g1)], lit ? LIGHTS[(house.plot + k + Math.round(o.s * 2)) % 4] : T(GLASS));
      if (fine && !lit) out += quad([P(a, g0), P(a + (b - a) * 0.4, g0), P(a + (b - a) * 0.12, g1), P(a, g1)], T(GLINT));
      if (finer && o.k !== 'french') out += line(P(a, g0 + (g1 - g0) * 0.62), P(b, g0 + (g1 - g0) * 0.62), T(WHITE), 0.05);  // top-light bar
    }
    if (finer && o.k === 'french') out += line(P(o.s, z0 + 0.8), P(o.s, z1 - 0.07), T(WHITE), 0.06);
    return out;
  }
  function doorLeaf(F, T, o, off, house, finer) {
    const x0 = o.s - o.w / 2, x1 = o.s + o.w / 2, P = (s, z, d = 0) => F.at(s, z, off + d), top = o.k === 'arch' ? 2.4 : 2.1;
    let out = '';
    if (o.k === 'arch') {   // round-headed through-arch: a dark opening, the door inside
      const r = o.w / 2, c = o.s, pts = [P(c - r, 0), P(c + r, 0), P(c + r, top)];
      for (let a = 0; a <= 8; a++) pts.push(P(c + r * Math.cos((a * Math.PI) / 8), top + r * Math.sin((a * Math.PI) / 8) * 0.9));
      pts.push(P(c - r, top));
      out += quad([P(c - r - 0.15, 0), P(c + r + 0.15, 0), P(c + r + 0.15, top + 0.1), ...[0, 2, 4, 6, 8].map(a => P(c + (r + 0.15) * Math.cos((a * Math.PI) / 8), top + 0.1 + (r + 0.15) * Math.sin((a * Math.PI) / 8) * 0.9)), P(c - r - 0.15, top + 0.1)], T(HEAD));
      out += quad(pts, T('#3b3a40'));
      const dx = 0.55;
      out += quad([P(c - dx, 0, -0.5), P(c + dx, 0, -0.5), P(c + dx, 2.0, -0.5), P(c - dx, 2.0, -0.5)], T(house.door.colour));
      return out;
    }
    out += quad([P(x0 - 0.07, 0), P(x1 + 0.07, 0), P(x1 + 0.07, top + 0.07), P(x0 - 0.07, top + 0.07)], T(WHITE), finer ? 0.3 : 0);
    out += quad([P(x0, 0), P(x1, 0), P(x1, top), P(x0, top)], T(house.door.colour));
    if (UPX < 0.5) out += quad([P(x0 + 0.17, 1.2), P(x1 - 0.17, 1.2), P(x1 - 0.17, 1.95), P(x0 + 0.17, 1.95)], T('#aebcc5'));
    if (finer) out += line(P(x1 - 0.14, 1.0), P(x1 - 0.14, 1.12), T('#cfcfc8'), 0.06);
    return out;
  }
  // white flat-headed door surround (Walnut): pilasters and an entablature standing proud of the wall
  function surround(F, T, o, off) {
    const x0 = o.s - o.w / 2 - 0.3, x1 = o.s + o.w / 2 + 0.3, P = (s, z, d) => F.at(s, z, off + d);
    let out = '';
    const slab = (s0, s1, z0, z1, d) => quad([P(s0, z0, d), P(s1, z0, d), P(s1, z1, d), P(s0, z1, d)], T(WHITE), UPX < 0.3 ? 0.3 : 0);
    out += slab(x0, x0 + 0.26, 0, 2.3, 0.08) + slab(x1 - 0.26, x1, 0, 2.3, 0.08);
    out += slab(x0 - 0.14, x1 + 0.14, 2.3, 2.7, 0.18);
    out += slab(x0 + 0.26, x1 - 0.26, 2.12, 2.3, 0.05);
    return out;
  }

  /* ---- porches: separate parts, ordered against the body by planOrder ---- */
  function porchPart(L, G, h, ug) {   // ug: unit start along the group
    const kind = h.porch, o = h.windows.front.ground.find(x => x.k === 'door' || x.k === 'arch');
    if (!o || h.door.side === 'side') return null;
    const s = ug + o.s, dd = -gableShift(G, s, o.w);
    const hw = kind === 'hood-posts' ? 1.2 : kind === 'pitched-hood' ? 0.95 : 0.9;
    if (!['hood-posts', 'pitched-hood', 'flat-canopy'].includes(kind)) return null;
    const proj = kind === 'hood-posts' ? 1.3 : 0.9, a = s - hw, b = s + hw, d1 = dd + 0.02, d0 = dd - proj;
    const fp = ringOf(L, a, b, d0, d1);
    const zt = 2.55;
    return {
      fp, z0: 0, z1: kind === 'hood-posts' ? 3.9 : 3.2, draw: () => {
        const col = h.materials.brick;
        let out = '';
        const P = (ss, d, z) => L.W(ss, d, z);
        if (kind === 'flat-canopy') {
          out += box(L, a, b, d0, d1, zt, zt + 0.14, WHITE, null, UPX < 0.3 ? 0.3 : 0);
          if (UPX < 0.5) for (const ss of [a + 0.1, b - 0.1]) out += quad([P(ss - 0.04, dd, zt), P(ss + 0.04, dd, zt), P(ss + 0.04, d0 + 0.1, zt), P(ss - 0.04, d0 + 0.1, zt)], WHITE);
          return out;
        }
        // small pitched hood: ridge runs front to back (gable faces the street)
        const rise = hw * 0.62, zr = zt + 0.35 + rise, zb = zt + 0.35, rc = roofCol(TILE);
        const sl = [[P(a - 0.1, d0 - 0.1, zb), P(s, d0 - 0.1, zr), P(s, d1, zr), P(a - 0.1, d1, zb - 0.0)], [P(s, d0 - 0.1, zr), P(b + 0.1, d0 - 0.1, zb), P(b + 0.1, d1, zb), P(s, d1, zr)]];
        if (kind === 'hood-posts') for (const ss of [a + 0.12, b - 0.12]) out += box(L, ss - 0.07, ss + 0.07, d0 + 0.05, d0 + 0.19, 0, zb, WHITE, null, 0);
        else for (const ss of [a + 0.1, b - 0.1]) out += box(L, ss - 0.05, ss + 0.05, dd - 0.5, dd, zt - 0.1, zt + 0.35, WHITE, null, 0);
        // gable face (pediment), front
        out += quad([P(a - 0.1, d0 - 0.1, zb), P(b + 0.1, d0 - 0.1, zb), P(s, d0 - 0.1, zr)], tone(L.N(0, -1), soft(WHITE)), UPX < 0.3 ? 0.3 : 0);
        for (const q of sl) {
          const n = vNewell(q);
          const pts = n[2] < 0 ? q.slice().reverse() : q;
          out += shape(pts, tone(n[2] < 0 ? n.map(v => -v) : n, soft(rc)), 0.4);
        }
        return out;
      },
    };
  }
  const gableShift = (G, s, w) => {   // how far a front opening stands forward of the main wall when it sits in a projecting gable
    for (const g of G.frontGables) if (s - w / 2 > g.s - g.w / 2 + 0.05 && s + w / 2 < g.s + g.w / 2 - 0.05) return g.project;
    return 0;
  };

  /* ---- roofs ---- */
  function tilesOn(p, col, n) {
    let s = shape(p, tone(n, soft(roofCol(col))), 0.55);
    if (!snow()) { const u = norm(sub(p[1], p[0])), v = norm(sub(p[0], p[3])); s += sheetInk(p, 'pantile', u, v.map(x => -x)); }
    return s;
  }
  const orient = (pts, up) => { const n = vNewell(pts); return n[2] * up < 0 ? pts.slice().reverse() : pts; };

  /* ---- chimney: a stack on a gable wall or the ridge ---- */
  function chimney(L, c, D, rd, ridge, tanT, brick) {
    const s0 = c.on === 'left' ? c.s - 0.02 : c.on === 'right' ? c.s - 0.53 : c.s - 0.3, s1 = s0 + 0.55;
    const d0 = c.d - 0.42, d1 = c.d + 0.42, top = ridge + 1.15;
    const zs = d => ridge - Math.abs(d - D / 2) * tanT;
    const P = (s, d, z) => L.W(s, d, z);
    const base = [[d0, zs(d0)], ...(d0 < D / 2 && d1 > D / 2 ? [[D / 2, ridge]] : []), [d1, zs(d1)]];
    const colour = mix(brick, '#5b3326', 0.12);
    let out = '';
    const face = (n, pts) => { if (vis(n)) out += quad(pts, tone(n, soft(colour)), 0.5); };
    face(L.N(0, -1), [P(s0, d0, zs(d0)), P(s1, d0, zs(d0)), P(s1, d0, top), P(s0, d0, top)]);
    face(L.N(0, 1), [P(s1, d1, zs(d1)), P(s0, d1, zs(d1)), P(s0, d1, top), P(s1, d1, top)]);
    face(L.N(-1, 0), [...base.map(([d, z]) => P(s0, d, z)), P(s0, d1, top), P(s0, d0, top)]);
    face(L.N(1, 0), [...base.map(([d, z]) => P(s1, d, z)), P(s1, d1, top), P(s1, d0, top)]);
    out += quad([P(s0 - 0.07, d0 - 0.07, top), P(s1 + 0.07, d0 - 0.07, top), P(s1 + 0.07, d1 + 0.07, top), P(s0 - 0.07, d1 + 0.07, top)], snow() ? snowy(CAP, 0.7) : tone([0, 0, 1], soft(CAP)), 0.4);
    if (UPX < 0.45) for (const dd of [c.d - 0.18, c.d + 0.18]) out += stick(P((s0 + s1) / 2, dd, top), P((s0 + s1) / 2, dd, top + 0.34), 0.09, POT);
    return out;
  }

  /* ---- the body of a group: walls with openings, roofs, gables, dormers, chimneys ---- */
  function buildGroup(G, members) {
    const F = G.frame, L = loc(F), Wd = F.width, D = F.depth;
    const fvN = L.N(0, -1);
    const unitG = new Map(members.map(h => [h.id, h.unit.s0]));
    const brick = members[0].materials.brick;
    const parts = [];
    const fp = ringOf(L, 0, Wd, 0, D);
    const zTop = Math.max(...G.roofs.map(r => r.ridge)) + 1.4;
    const tanOf = r => Math.tan((r.pitch * Math.PI) / 180);
    const roofAt = s => G.roofs.find(r => s >= r.s0 - 0.01 && s <= r.s1 + 0.01) || G.roofs[0];

    function skins() {
      let out = '';
      for (const kind of ['front', 'right', 'back', 'left']) {
        const Fc = faceOf(L, kind, Wd, D);
        if (!vis(Fc.n)) continue;
        const T = toner(Fc.n);
        const zWall = Math.max(...G.roofs.map(r => r.eaves));
        // wall quad: stepped top where roof sections differ (wall tops at each section's eaves)
        const segs = [];
        for (const r of G.roofs) {
          const [a, b] = kind === 'front' || kind === 'back' ? [r.s0, r.s1] : [0, Fc.len];
          segs.push({ a, b, z: r.eaves });
        }
        if (kind === 'front' || kind === 'back') for (const sg of segs) {
          const [a, b] = kind === 'front' ? [sg.a, sg.b] : [Wd - sg.b, Wd - sg.a];
          out += quad([Fc.at(a, 0), Fc.at(b, 0), Fc.at(b, sg.z), Fc.at(a, sg.z)], T(brick), 0.6);
        } else {
          const r = G.roofs[kind === 'left' ? 0 : G.roofs.length - 1], z = r.eaves;
          out += quad([Fc.at(0, 0), Fc.at(Fc.len, 0), Fc.at(Fc.len, z), Fc.at(0, z)], T(brick), 0.6);
          // gable triangle
          out += quad([Fc.at(0, z), Fc.at(Fc.len, z), Fc.at(Fc.len / 2, r.ridge)], T(brick), 0.6);
        }
        // coursing
        if (UPX < 0.2) {
          let d = '';
          for (let z = 0.45; z < zWall; z += 0.45) d += pd([Fc.at(0, z, 0.005), Fc.at(Fc.len, z, 0.005)], false);
          out += '<path d="' + d + '" fill="none" stroke="' + T(mix(brick, '#3a2218', 0.35)) + '" style="stroke-width:0.03"/>';
        }
        // openings
        for (const h of members) {
          const u0 = unitG.get(h.id);
          const sets = kind === 'front' ? h.windows.front : kind === 'back' ? h.windows.rear : kind === 'left' ? (u0 === 0 ? h.windows.left : null) : (h.unit.s1 >= Wd - 0.05 ? h.windows.right : null);
          if (!sets) continue;
          for (const [level, list] of [['ground', sets.ground], ['first', sets.first]]) for (const o of list) {
            let s;
            if (kind === 'front') s = u0 + o.s;
            else if (kind === 'back') s = Wd - (u0 + o.s);
            else if (kind === 'left') s = D - o.s;
            else s = o.s;
            const oo = { ...o, s };
            const off = kind === 'front' ? gableShift(G, s, o.w) : 0.0;
            const z0 = level === 'ground' ? Z.g0 : Z.f0, z1 = level === 'ground' ? Z.g1 : Z.f1;
            if (kind === 'front' && off) continue;   // drawn on the gable's own front wall
            out += opening(Fc, T, oo, z0, z1, 0.02, h);
            if (kind === 'front' && level === 'ground' && (o.k === 'door') && h.porch === 'white-surround') out += surround(Fc, T, oo, 0.02);
          }
        }
      }
      return out;
    }

    function roofs() {
      let out = '';
      const frontSlopeVis = [];
      for (const r of G.roofs) {
        const tn = tanOf(r), e = 0.3, v = 0.12, zE = r.eaves - e * tn, zR = r.ridge;
        const a = r.s0 === 0 ? r.s0 - v : r.s0 - 0.02, b = r.s1 === Wd ? r.s1 + v : r.s1 + 0.02;
        const P = (s, d, z) => L.W(s, d, z);
        const nFr = [fvN[0] * Math.sin((r.pitch * Math.PI) / 180), fvN[1] * Math.sin((r.pitch * Math.PI) / 180), Math.cos((r.pitch * Math.PI) / 180)];
        const nBk = [-nFr[0], -nFr[1], nFr[2]];
        const planes = [
          { n: nFr, p: [P(a, -e, zE), P(b, -e, zE), P(b, D / 2, zR), P(a, D / 2, zR)] },
          { n: nBk, p: [P(b, D + e, zE), P(a, D + e, zE), P(a, D / 2, zR), P(b, D / 2, zR)] },
        ];
        // gable ends are walls (drawn with the skins); slopes after
        for (const q of planes) if (vis(q.n)) out += tilesOn(q.p, TILE, q.n);
        frontSlopeVis.push(vis(nFr));
        if (UPX < 0.6) out += line(P(a, D / 2, zR + 0.03), P(b, D / 2, zR + 0.03), mix(roofCol(TILE), '#3a3742', 0.4), 0.16);
        if (UPX < 0.4) {   // white fascia along the eaves and barge boards up the verges
          if (vis(nFr)) out += line(P(a, -e, zE), P(b, -e, zE), TRIM, 0.1);
          if (vis(nBk)) out += line(P(a, D + e, zE), P(b, D + e, zE), TRIM, 0.1);
          // each rake belongs to its own slope: drawn only when that slope faces the viewer (else it shows through the roof)
          if (r.s0 === 0) { if (vis(nFr)) out += line(P(a, -e, zE), P(a, D / 2, zR), TRIM, 0.1); if (vis(nBk)) out += line(P(a, D + e, zE), P(a, D / 2, zR), TRIM, 0.1); }
          if (r.s1 === Wd) { if (vis(nFr)) out += line(P(b, -e, zE), P(b, D / 2, zR), TRIM, 0.1); if (vis(nBk)) out += line(P(b, D + e, zE), P(b, D / 2, zR), TRIM, 0.1); }
        }
      }
      return { svg: out, frontVis: frontSlopeVis[0] };
    }

    function gables(r, g, wallsOnly) {   // cross-gable over the front: flush when project is small, a projecting bay when larger
      const tn = tanOf(r), P = (s, d, z) => L.W(s, d, z), pr = g.project, gw = g.w / 2, sc = g.s, zE = r.eaves, zA = zE + gw * tn;
      let out = '';
      const brickC = brick;
      const Tf = toner(fvN);
      if (pr > 0.01) {   // box under the gable: front wall, and the two cheeks when seen from that side
        for (const [sx, n] of [[sc - gw, L.N(-1, 0)], [sc + gw, L.N(1, 0)]]) if (vis(n)) {
          out += quad(sx < sc ? [P(sx, 0, 0), P(sx, -pr, 0), P(sx, -pr, zE), P(sx, 0, zE)] : [P(sx, -pr, 0), P(sx, 0, 0), P(sx, 0, zE), P(sx, -pr, zE)], tone(n, soft(brickC)), 0.5);
        }
      }
      // front wall of the gable: rectangle + gable triangle, with the openings of the units that sit under it
      if (vis(fvN)) {
        out += quad([P(sc - gw, -pr, 0), P(sc + gw, -pr, 0), P(sc + gw, -pr, zE), P(sc - gw, -pr, zE)], Tf(brickC), 0.5);
        out += quad([P(sc - gw, -pr, zE), P(sc + gw, -pr, zE), P(sc, -pr, zA)], Tf(mix(brickC, '#ffffff', 0.04)), 0.5);
        const Fc = { at: (s, z, off = 0) => P(s, -pr - off, z) };
        for (const h of members) {
          const u0 = unitG.get(h.id);
          for (const [level, list] of [['ground', h.windows.front.ground], ['first', h.windows.front.first]]) for (const o of list) {
            const s = u0 + o.s;
            if (!(s - o.w / 2 > sc - gw + 0.05 && s + o.w / 2 < sc + gw - 0.05)) continue;
            out += opening(Fc, Tf, { ...o, s }, level === 'ground' ? Z.g0 : Z.f0, level === 'ground' ? Z.g1 : Z.f1, 0.02, h);
          }
        }
      }
      if (wallsOnly) return out;
      out = '';
      // roof planes: z depends on s only; they meet the main slope along the valleys
      const ov = pr > 0.01 ? 0.12 : 0.0;
      const rc = roofCol(TILE);
      const planeL = [P(sc - gw - ov, -pr - ov, zE - ov * tn), P(sc, -pr - ov, zA + 0.0), P(sc, gw, zA), P(sc - gw - ov, pr > 0.01 ? 0 : 0, zE - ov * tn)];
      const planeR = [P(sc, -pr - ov, zA), P(sc + gw + ov, -pr - ov, zE - ov * tn), P(sc + gw + ov, 0, zE - ov * tn), P(sc, gw, zA)];
      for (const pts of [planeL, planeR]) {
        const q = orient(pts.filter((p, i, arr) => i === 0 || p.join() !== arr[i - 1].join()), 1), n = vNewell(q);
        out += tilesOn(q, TILE, n);
      }
      if (UPX < 0.45) out += line(P(sc, -pr - ov, zA + 0.03), P(sc, gw, zA + 0.03), mix(rc, '#3a3742', 0.4), 0.14) + line(P(sc - gw - ov, -pr - ov, zE - ov * tn), P(sc, -pr - ov, zA), TRIM, 0.09) + line(P(sc + gw + ov, -pr - ov, zE - ov * tn), P(sc, -pr - ov, zA), TRIM, 0.09);
      return out;
    }

    function dormer(h, r, sc) {
      const tn = tanOf(r), P = (s, d, z) => L.W(s, d, z), dw = 1.8 / 2, df = 0.9, ze = r.eaves + df * tn + 1.3, zr = ze + dw * tn;
      const zs = d => r.eaves + d * tn, de = (ze - r.eaves) / tn, dr = (zr - r.eaves) / tn;
      const Tf = toner(fvN);
      let out = '';
      for (const [sx, n] of [[sc - dw, L.N(-1, 0)], [sc + dw, L.N(1, 0)]]) if (vis(n)) out += quad(sx < sc ? [P(sx, df, zs(df)), P(sx, de, ze), P(sx, df, ze)] : [P(sx, df, zs(df)), P(sx, df, ze), P(sx, de, ze)], tone(n, soft(TILE)), 0.4);
      if (vis(fvN)) {
        out += quad([P(sc - dw, df, zs(df)), P(sc + dw, df, zs(df)), P(sc + dw, df, ze), P(sc, df, zr), P(sc - dw, df, ze)], Tf(WHITE), 0.45);
        const Fc = { at: (s, z, off = 0) => P(s, df - off, z) };
        out += opening(Fc, Tf, { k: 'win', s: sc, w: 1.0 }, zs(df) + 0.25, ze - 0.2, 0.0, h);
      }
      for (const q of [[P(sc - dw, df, ze), P(sc, df, zr), P(sc, dr, zr), P(sc - dw, de, ze)], [P(sc, df, zr), P(sc + dw, df, ze), P(sc + dw, de, ze), P(sc, dr, zr)]]) {
        const pts = orient(q, 1), n = vNewell(pts);
        out += tilesOn(pts, TILE, n);
      }
      return out;
    }

    function body() {
      const rf = roofs();
      const gw = () => G.frontGables.map(g => gables(roofAt(g.s), g, true)).join('');
      const gr = () => G.frontGables.map(g => gables(roofAt(g.s), g, false)).join('');
      const dm = () => members.flatMap(h => h.roof.dormers.map(s => ({ h, s: unitG.get(h.id) + s }))).map(({ h, s }) => dormer(h, roofAt(s), s)).join('');
      const ch = () => G.chimneys.map(c => { const r = roofAt(c.on === 'left' ? 0 : c.on === 'right' ? Wd : c.s); return chimney(L, c, D, c.d, r.ridge, tanOf(r), brick); }).join('');
      // projecting bays stand in front of the front wall: after it when the street side is seen, before it when not
      const front = vis(fvN);
      let out = front ? skins() + rf.svg + gw() : gw() + skins() + rf.svg;
      if (rf.frontVis) out += gr();
      // dormers stand on the street slope: leave them out when that slope is seen only at a grazing angle (they would poke over the ridge as stray pentagons)
      const grazing = (() => { const t = Math.sin((G.roofs[0].pitch * Math.PI) / 180), r = rotV([fvN[0] * t, fvN[1] * t, Math.cos((G.roofs[0].pitch * Math.PI) / 180)]); return r[0] + r[1] + r[2] < 0.3; })();
      if (rf.frontVis && !grazing) out += dm();
      return out + ch();
    }
    parts.push({ fp, z0: 0, z1: zTop, draw: body });

    for (const h of members) {
      const p = porchPart(L, G, h, unitG.get(h.id));
      if (p) parts.push(p);
    }
    // rear extensions
    for (const h of members) for (const ex of h.extensions) {
      if (ex === 'ramp') continue;
      const u0 = unitG.get(h.id), uw = h.unit.s1 - h.unit.s0;
      const w = ex === 'conservatory' ? Math.min(4.2, uw * 0.45) : 2.8, dp = ex === 'conservatory' ? 3.0 : 3.3, s0 = ex === 'conservatory' ? u0 + (uw - w) / 2 : u0 + 0.0;
      const efp = ringOf(L, s0, s0 + w, D, D + dp);
      const hz = ex === 'conservatory' ? 2.5 : 2.7;
      parts.push({
        fp: efp, z0: 0, z1: hz + 1, draw: () => {
          const P = (s, d, z) => L.W(s, d, z);
          const glassy = ex === 'conservatory', hi = hz + 0.9, dwarf = 0.8, fine = UPX < 0.5;
          let out = '';
          /* one wall face from A to B (s,d pairs); the top follows the roof (zA at A, zB at B).
             A conservatory is a low brick dwarf wall under white-framed glazing with a white glazing bar at every pane edge. */
          const face = (n, [as, ad], [bs, bd], zA, zB) => {
            if (!vis(n)) return '';
            const T = toner(n), frame = T(WHITE);
            if (!glassy) return quad([P(as, ad, 0), P(bs, bd, 0), P(bs, bd, zB), P(as, ad, zA)], T(brick), 0.5);
            const len = Math.hypot(bs - as, bd - ad), panes = Math.max(2, Math.round(len / 1.15));
            const at = (f, z) => P(as + (bs - as) * f, ad + (bd - ad) * f, z);
            const top = f => zA + (zB - zA) * f - 0.12;
            let g = quad([P(as, ad, 0), P(bs, bd, 0), P(bs, bd, dwarf), P(as, ad, dwarf)], T(brick), 0.5);                       // dwarf wall
            g += quad([at(0, dwarf), at(1, dwarf), at(1, top(1)), at(0, top(0))], T(mix('#bfdbe4', '#ffffff', 0.12)), 0.3);       // glass: light, not a slab of blue
            g += quad([at(0, top(0)), at(1, top(1)), at(1, top(1) + 0.12), at(0, top(0) + 0.12)], frame, UPX < 0.3 ? 0.3 : 0);     // eaves frame
            if (UPX < 0.6) g += line(at(0, dwarf), at(1, dwarf), frame, 0.1);                                                      // sill rail
            if (fine) for (let k = 0; k <= panes; k++) g += line(at(k / panes, dwarf), at(k / panes, top(k / panes) + 0.1), frame, k % panes ? 0.06 : 0.1);
            return g;
          };
          out += face(L.N(0, 1), [s0 + w, D + dp], [s0, D + dp], hz, hz);
          out += face(L.N(-1, 0), [s0, D + dp], [s0, D], hz, hi);
          out += face(L.N(1, 0), [s0 + w, D], [s0 + w, D + dp], hi, hz);
          // lean-to roof, high at the house wall, falling away from it (the glass roof is pale, with white glazing bars down the slope)
          const rc = glassy ? mix('#dfe9ed', '#ffffff', snow() ? 0.7 : 0.15) : roofCol(TILE);
          const q = orient([P(s0 - 0.08, D, hi), P(s0 + w + 0.08, D, hi), P(s0 + w + 0.08, D + dp + 0.08, hz), P(s0 - 0.08, D + dp + 0.08, hz)], 1), nq = vNewell(q);
          out += shape(q, tone(nq, soft(rc)), 0.5);
          if (glassy) {
            if (fine) { const bars = Math.max(2, Math.round(w / 0.95)); for (let k = 0; k <= bars; k++) { const ss = s0 - 0.08 + ((w + 0.16) * k) / bars; out += line(P(ss, D, hi), P(ss, D + dp + 0.08, hz), TRIM, k % bars ? 0.05 : 0.09); } }
            if (UPX < 0.6) out += line(P(s0 - 0.08, D + dp + 0.08, hz), P(s0 + w + 0.08, D + dp + 0.08, hz), TRIM, 0.11);       // white fascia
          }
          return out;
        },
      });
    }
    return obj(fp, zTop, () => {
      return planOrder(parts.map(p => ({ fp: p.fp, z0: p.z0, z1: p.z1, svg: p.draw() })));
    });
  }

  /* ---- garages: Type 2 (gable to the front) single bay, up-and-over door ---- */
  function buildGarage(g) {
    const F = g.frame, L = loc(F), Wd = F.width, D = F.depth, wallZ = 2.35, ridge = wallZ + (Wd / 2) * Math.tan(0.52) + 0.1;
    const fp = ringOf(L, 0, Wd, 0, D);
    const brick = '#8a4f38';
    const P = (s, d, z) => L.W(s, d, z);
    return obj(fp, ridge + 0.3, () => {
      let out = '';
      for (const kind of ['front', 'right', 'back', 'left']) {
        const Fc = faceOf(L, kind, Wd, D);
        if (!vis(Fc.n)) continue;
        const T = toner(Fc.n);
        out += quad([Fc.at(0, 0), Fc.at(Fc.len, 0), Fc.at(Fc.len, wallZ), Fc.at(0, wallZ)], T(brick), 0.6);
        if (kind === 'front' || kind === 'back') {
          out += quad([Fc.at(0, wallZ), Fc.at(Fc.len, wallZ), Fc.at(Fc.len / 2, ridge)], T(brick), 0.6);
          if (kind === 'front' && UPX < 0.9) {   // up-and-over door
            const m = 0.2, a = m, b = Wd - m;
            out += quad([Fc.at(a - 0.06, 0, 0.02), Fc.at(b + 0.06, 0, 0.02), Fc.at(b + 0.06, 2.0, 0.02), Fc.at(a - 0.06, 2.0, 0.02)], T(WHITE));
            out += quad([Fc.at(a, 0, 0.03), Fc.at(b, 0, 0.03), Fc.at(b, 1.95, 0.03), Fc.at(a, 1.95, 0.03)], T('#9aa4aa'));
            if (UPX < 0.3) for (let z = 0.5; z < 1.9; z += 0.5) out += line(Fc.at(a, z, 0.04), Fc.at(b, z, 0.04), T('#7f898f'), 0.04);
          }
        }
      }
      const tn = Math.tan(0.52), e = 0.25, zE = wallZ - e * tn;   // ridge along the depth: slopes left and right
      for (const pts0 of [[P(-e, -0.1, zE), P(Wd / 2, -0.1, ridge), P(Wd / 2, D + 0.1, ridge), P(-e, D + 0.1, zE)], [P(Wd / 2, -0.1, ridge), P(Wd + e, -0.1, zE), P(Wd + e, D + 0.1, zE), P(Wd / 2, D + 0.1, ridge)]]) {
        const pts = orient(pts0, 1), n = vNewell(pts);
        if (vis(n)) out += tilesOn(pts, TILE, n);
      }
      return out;
    });
  }

  /* ---- close-board fences: stamped runs of up to 3 end-to-end panels (panels 1.8 m, posts 1.95 m); panel joints and posts only when close (stamping and sorting a part each costs more than drawing it) ---- */
  function buildFences() {
    const BOARD = '#8e6c49', POST = '#6f5037', H = 1.8, t = 0.06, runs = [];
    for (const f of HOUSES.gardens.fences) {
      const r = runs[runs.length - 1], g = r && r[r.length - 1];
      if (g && r.length < 8 && Math.hypot(f[0][0] - g[1][0], f[0][1] - g[1][1]) < 1e-6 && Math.abs((g[1][0] - g[0][0]) * (f[1][1] - f[0][1]) - (g[1][1] - g[0][1]) * (f[1][0] - f[0][0])) < 0.01) r.push(f);
      else runs.push([f]);
    }
    return runs.map(r => {
      const a0 = r[0][0], b0 = r[r.length - 1][1], dx = b0[0] - a0[0], dy = b0[1] - a0[1], l = Math.hypot(dx, dy), n = [dy / l, -dx / l];
      const off = (p, k, z = 0) => [p[0] + n[0] * k, p[1] + n[1] * k, z];
      return obj([off(a0, t), off(b0, t), off(b0, -t), off(a0, -t)].map(p => [p[0], p[1]]), H + 0.2, () => {
        const pieces = UPX < 0.3 ? r : [[a0, b0]];
        let out = '';
        for (const s of [1, -1]) {
          const nn = [n[0] * s, n[1] * s, 0];
          if (!vis(nn)) continue;
          let grain = '';
          for (const [a, b] of pieces) {
            out += quad([off(a, t * s), off(b, t * s), off(b, t * s, H), off(a, t * s, H)], tone(nn, soft(BOARD)), UPX < 0.45 ? 0.3 : 0.15);
            if (UPX < 0.22) { const pl = Math.hypot(b[0] - a[0], b[1] - a[1]), c = Math.round(pl / 0.3); for (let k = 1; k < c; k++) { const f = k / c, x = a[0] + (b[0] - a[0]) * f + n[0] * t * s, y = a[1] + (b[1] - a[1]) * f + n[1] * t * s; grain += pd([[x, y, 0.08], [x, y, H - 0.05]], false); } }
          }
          if (grain) out += '<path d="' + grain + '" fill="none" stroke="' + tone(nn, soft(POST)) + '" style="stroke-width:0.03"/>';   // every board line of the face as one path
        }
        for (const [a, b] of pieces) out += quad([off(a, t, H), off(b, t, H), off(b, -t, H), off(a, -t, H)], snow() ? snowy('#e8e4da', 0.8) : tone([0, 0, 1], soft(BOARD)), 0.15);
        if (UPX < 0.45) out += '<path d="' + r.map(([a]) => pd([[a[0], a[1], 0], [a[0], a[1], H + 0.15]], false)).join('') + '" fill="none" stroke="' + POST + '" style="stroke-width:' + (0.14 * CAM_K).toFixed(2) + '" stroke-linecap="round"/>';   // the posts as one path
        return out;
      });
    });
  }

  /* ---- the lights house's outline on screen (see the top of this file) ---- */
  HOME_LIGHTS = () => {
    const h = byId.get(HOUSES.lightHouse), G = h && HOUSES.groups.find(g => g.id === h.group);
    if (!h || !VIEW_BOX) return null;
    const L = loc(G.frame), fp = ringOf(L, h.unit.s0, h.unit.s1, 0, G.frame.depth);
    if (offView(fp, 0, h.ridge, 0)) return null;
    const kx = FIG_W / VIEW_BOX[0], ky = FIG_H / VIEW_BOX[1];
    return hull(fp.flatMap(p => [P(p[0], p[1], 0), P(p[0], p[1], h.ridge)])).map(([x, y]) => [Math.round(x * kx * 10) / 10, Math.round(y * ky * 10) / 10]);
  };

  /* ---- register every group and garage as a landmark ---- */
  for (const G of HOUSES.groups) {
    const members = G.members.map(id => byId.get(id));
    LANDMARKS.push({ name: G.id, ids: members.map(h => h.building), build: () => {
      const m = buildGroup(G, members);
      if (members.some(h => h.id === HOUSES.lightHouse)) LIT_MODEL = m;
      return m;
    } });
  }
  for (const g of HOUSES.garages) LANDMARKS.push({ name: g.id, ids: [g.id], build: () => buildGarage(g) });
  LANDMARKS.push({ name: 'fences', ids: [], build: buildFences });
})();
