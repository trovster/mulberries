#!/usr/bin/env python3
"""Authoring step: OSM -> plot -> prep -> corrections -> src/scene/scene.json.

  uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python shapely
  .venv/bin/python -I tools/map/prepare.py [--fetch]

Everything local lives in tools/map/corrections.json. Raw files go to data/map/ (ignored).
Ordinary builds only read the committed src/scene/scene.json; this is never run in CI.
"""
import argparse, json, math, os, random, subprocess, sys
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import substring, unary_union

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
V = os.path.join(ROOT, 'vendor/pocket-city/scripts')
D = os.path.join(ROOT, 'data/map')
OUT = os.path.join(ROOT, 'src/scene/scene.json')
STREETS = ['Mulberry Lane', 'Maple Walk', 'Aspen Lane', 'Apple Tree Lane', 'Walnut Lane', 'Butt Lane']
r2 = lambda v: round(v, 2)


def run(script, *args):
    cmd = [sys.executable, '-I', os.path.join(V, script), *map(str, args)]
    print('+', ' '.join(os.path.relpath(c, ROOT) if os.path.isabs(c) else c for c in cmd))
    subprocess.run(cmd, check=True, cwd=ROOT)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--fetch', action='store_true', help='re-download OSM (otherwise data/map/osm.json is reused)')
    a = ap.parse_args()
    C = json.load(open(os.path.join(ROOT, 'tools/map/corrections.json')))
    os.makedirs(D, exist_ok=True)
    osm, plot_json = f'{D}/osm.json', f'{D}/plot.json'

    # 1. fetch, 2. plot
    if a.fetch or not os.path.exists(osm):
        f = C['fetch']; run('fetch_osm.py', '--lat', f['lat'], '--lon', f['lon'], '--size', f['size'], '--out', osm)
    p = C['plot']
    run('plot.py', '--osm', osm, '--lat', p['lat'], '--lon', p['lon'], '--size', p['size'], '--rotate', p['rotate'], '--out', plot_json)

    # 3. patch OSM tags (data/map/osm-patched.json), 4. prep
    data = json.load(open(osm))
    for o in C['osm_overrides']:
        typ, id_ = o['ref'].split('/')
        hit = [e for e in data['elements'] if e['type'] == typ and e['id'] == int(id_)]
        assert hit, f"osm override target missing: {o['ref']}"
        hit[0].setdefault('tags', {}).update(o['set'])
    for o in C.get('osm_removals', []):   # ways dropped from the OSM copy (footpaths, a drain) before prep draws them
        typ, id_ = o['ref'].split('/'); n = len(data['elements'])
        data['elements'] = [e for e in data['elements'] if not (e['type'] == typ and e['id'] == int(id_))]
        assert len(data['elements']) < n, f"osm removal target missing: {o['ref']}"
    ns = C['no_sidewalk']   # named streets that get no footway (prep.py draws none for sidewalk=no, and walkers keep to the lane's edges)
    for e in data['elements']:
        if e['type'] == 'way' and e.get('tags', {}).get('highway') and e['tags'].get('name') in ns['streets']: e['tags']['sidewalk'] = 'no'
    for o in C.get('osm_trims', []):   # a way cut short: its first `drop` metres are removed (geometry runs first node -> last node)
        hit = [e for e in data['elements'] if e['type'] == 'way' and e['id'] == int(o['ref'].split('/')[1])]
        assert hit, f"osm trim target missing: {o['ref']}"
        g = hit[0]['geometry']; kx0 = 111320 * math.cos(math.radians(g[0]['lat'])); left = o['drop']
        for i, (a, b) in enumerate(zip(g, g[1:])):
            seg = math.hypot((b['lon'] - a['lon']) * kx0, (b['lat'] - a['lat']) * 110574)
            if seg >= left:
                f = left / seg; hit[0]['geometry'] = [{'lat': a['lat'] + (b['lat'] - a['lat']) * f, 'lon': a['lon'] + (b['lon'] - a['lon']) * f}] + g[i + 1:]; break
            left -= seg
    for o in C.get('osm_node_shifts', []):   # nodes of one way moved by (dx, dy) scene metres (+x east-ish, +y north-ish; scene = ENU turned by -rotation)
        hit = [e for e in data['elements'] if e['type'] == 'way' and e['id'] == int(o['ref'].split('/')[1])]
        assert hit, f"osm shift target missing: {o['ref']}"
        a = math.radians(C['plot']['rotate']); dE = o['dx'] * math.cos(a) - o['dy'] * math.sin(a); dN = o['dx'] * math.sin(a) + o['dy'] * math.cos(a)   # ENU = R(rotate) scene
        n = 0
        for node, g in zip(hit[0]['nodes'], hit[0]['geometry']):
            if node in o['nodes']:
                g['lat'] += dN / 110574; g['lon'] += dE / (111320 * math.cos(math.radians(g['lat']))); n += 1
        assert n == len(o['nodes']), f"osm shift: nodes missing in {o['ref']}"
    patched = f'{D}/osm-patched.json'; json.dump(data, open(patched, 'w'))
    raw = f'{D}/scene.raw.json'
    run('prep.py', '--osm', patched, '--plot', plot_json, '--drive', C['prep']['drive'], '--out', raw)
    S = json.load(open(raw)); plot = json.load(open(plot_json)); m = S['meta']
    half = m['half']; SQ = box(-half, -half, half, half)

    # ENU (origin in corrections) -> scene frame, same maths as prep.py
    kx, ky = 111320 * math.cos(math.radians(plot['lat'])), 110574
    dE = (C['origin']['lon'] - plot['lon']) * kx; dN = (C['origin']['lat'] - plot['lat']) * ky
    cr, sr = math.cos(math.radians(-m['rotation'])), math.sin(math.radians(-m['rotation']))
    def T(p):
        e, n = p[0] + dE, p[1] + dN
        return (e * cr - n * sr, e * sr + n * cr)
    def Ts(pts): return [T(p) for p in pts]
    def P(lat, lon):   # lat/lon -> scene
        return T(((lon - C['origin']['lon']) * kx, (lat - C['origin']['lat']) * ky))
    def rings(g):
        out = []
        for q in (g.geoms if g.geom_type != 'Polygon' else [g]):
            if q.geom_type != 'Polygon' or q.area < 1: continue
            out.append([[[r2(x), r2(y)] for x, y in list(q.exterior.coords)[:-1]]] +
                       [[[r2(x), r2(y)] for x, y in list(i.coords)[:-1]] for i in q.interiors])
        return out
    def poly_of(rs): return Polygon(rs[0], rs[1:]).buffer(0)

    report = {'removed': [], 'kept': [], 'added': []}

    # 5. buildings: remove non-estate + explicit, attach street/dwelling data from the OSM tags
    osm_ways = {f"w{e['id']}": e for e in data['elements'] if e['type'] == 'way'}
    zone = Polygon(Ts(C['estate_zone']['ring']))
    explicit = {r['ref'].replace('way/', 'w'): r['reason'] for r in C['remove_buildings']}
    named = {n: [] for n in STREETS}
    for e in data['elements']:
        t = e.get('tags', {})
        if e['type'] == 'way' and t.get('highway') and t.get('name') in named and e.get('geometry'):
            named[t['name']].append(LineString([P(g['lat'], g['lon']) for g in e['geometry']]))
    kept = []
    for b in S['buildings']:
        base = b['id'].split('.')[0]
        t = osm_ways.get(base, {}).get('tags', {})
        c = Point(b['obb']['c'])
        why = explicit.get(base) or (None if zone.contains(c) else 'outside the estate zone (not part of The Mulberries)')
        if why:
            report['removed'].append({'id': b['id'], 'osm': base, 'type': b.get('type'), 'name': t.get('name', ''), 'addr': (t.get('addr:housenumber', '') + ' ' + t.get('addr:street', '')).strip(),
                                      'area': r2(Polygon(b['ring']).area), 'centre_scene': b['obb']['c'], 'reason': why})
            continue
        street = t.get('addr:street', '').replace('Mullberry', 'Mulberry') or min(named, key=lambda n: min([l.distance(c) for l in named[n]] or [1e9]))
        b['street'] = street
        # addr:housenumber (and any other addr:*/name tag) is deliberately NOT copied into the shipped scene; only the street name is.
        if t.get('house'): b['house'] = t['house']
        b['dw'] = 1   # every OSM house footprint here is one dwelling (semis/terraces are mapped one polygon per home)
        b['estate'] = True
        kept.append(b)
        report['kept'].append({'id': b['id'], 'osm': base, 'tags': {k: v for k, v in t.items() if k in ('building', 'house', 'addr:housenumber', 'addr:street')},
                               'street': street, 'area': r2(Polygon(b['ring']).area), 'dw': 1})
    roads_u = unary_union([poly_of(r) for r in S['roads']])
    # road narrowings: the carriageway's north edge pulled south by delta(x) m (smoothstep between the stations [east, north, delta]), before
    # anything is placed against the roads (the garage that needs the room is checked against the narrowed kerb)
    narrows = []
    for rn in C.get('road_narrowings', []):
        pts = next(list(g.coords) for g in named[rn['street']] if g.coords[0][0] < g.coords[-1][0])
        st_ = [(x, d) for (x, y), d in zip(Ts([(e, n) for e, n, _ in rn['stations']]), [d for _, _, d in rn['stations']])]
        def delta(x, st_=st_):
            for (xa, da), (xb, db) in zip(st_, st_[1:]):
                if xa <= x <= xb: t = (x - xa) / (xb - xa); return da + (db - da) * t * t * (3 - 2 * t)
            return 0.0
        def cy(x, pts=pts):
            for (xa, ya), (xb, yb) in zip(pts, pts[1:]):
                if xa <= x <= xb: return ya + (yb - ya) * (x - xa) / (xb - xa)
        xs = [st_[0][0] + 0.5 * k for k in range(int((st_[-1][0] - st_[0][0]) / 0.5) + 1)] + [st_[-1][0]]
        top, low = [], []
        for x in xs:
            c = cy(x); hit = LineString([(x, c), (x, c + 8)]).intersection(roads_u)
            hit = min(hit.geoms if hasattr(hit, 'geoms') else [hit], key=lambda g: g.distance(Point(x, c)))
            yt = max(p[1] for p in hit.coords); top.append((x, yt + 0.5)); low.append((x, yt - delta(x)))
        S['roads'] = rings(roads_u.difference(Polygon(top + low[::-1]).buffer(0)))
        roads_u = unary_union([poly_of(r) for r in S['roads']])
        narrows.append((rn, delta, cy, xs))
    for ab in C['add_buildings']:   # footprints from a centre, size and angle (degrees, ENU); walls that only touch are fine (joined double garages share one)
        cx, cy = ab['centre']; L, W = ab['size']; ang = math.radians(ab['angle']); ux, uy = math.cos(ang), math.sin(ang)
        ring = Ts([(cx + ux * a - uy * b, cy + uy * a + ux * b) for a, b in ((-L / 2, -W / 2), (L / 2, -W / 2), (L / 2, W / 2), (-L / 2, W / 2))])
        pg = Polygon(ring)
        if not pg.is_valid or not SQ.contains(pg) or any(pg.intersection(Polygon(k['ring'])).area > 0.05 for k in kept) or pg.intersects(roads_u):
            print('  dropped added building (overlaps / outside):', ab['id']); report.setdefault('dropped', []).append(ab['id']); continue
        c = pg.centroid; street = min(named, key=lambda n: min([l.distance(c) for l in named[n]] or [1e9]))
        ax = T((ux, uy)); ax = (ax[0] - T((0, 0))[0], ax[1] - T((0, 0))[1])
        rec = {'id': ab['id'], 'ring': [[r2(x), r2(y)] for x, y in ring], 'kind': 'building', 'type': ab['type'], 'min': 0, 'lv': 1,
               'obb': {'c': [r2(c.x), r2(c.y)], 'ax': [round(ax[0], 4), round(ax[1], 4)], 'L': L, 'W': W, 'fill': 1.0},
               'street': street, 'dw': 0, 'estate': True, 'added': True, 'estimated': True}
        kept.append(rec); report['added'].append({'id': ab['id'], 'type': ab['type'], 'street': street, 'area': r2(pg.area), 'reason': ab['reason']})
    S['buildings'] = kept
    bld_u = unary_union([Polygon(b['ring']) for b in kept])

    # 5b. road joins: two ways that meet at a bend end in flat caps, which leaves a notch on the outside of the corner (and no
    # footway round it). A disc of the carriageway's half-width on the shared node is the round join a single way would have had
    # (the spur streets have no footway, so there is none to round).
    S['corrections'] = []
    joins = C.get('road_joins', [])
    if joins:
        road_g, path_g = unary_union([poly_of(r) for r in S['roads']]), unary_union([poly_of(r) for r in S['paths']])
        for j in joins:
            hit = [(e, i) for e in data['elements'] if e['type'] == 'way' and e.get('geometry') for i, n in enumerate(e['nodes']) if n == j['node']]
            assert hit, f"road join node missing: {j['node']}"
            g = hit[0][0]['geometry'][hit[0][1]]; c = Point(P(g['lat'], g['lon']))
            road_g = unary_union([road_g, c.buffer(j['road_r'], 16)])
            S['corrections'].append({'kind': 'road_join', 'id': j['id'], 'estimated': j['estimated']})
        S['roads'] = rings(road_g); S['paths'] = rings(path_g.difference(road_g).difference(bld_u))
    # 6. water (beck, drain): added, then cut out of lawns and pavements; quays/shores cleared
    species = S['species']
    def sp(name):
        if name not in species: species.append(name)
        return species.index(name)
    water = unary_union([poly_of(w) for w in S['water']]) if S['water'] else Polygon()
    for w in C['water']:
        g = LineString(Ts(w['p'])).buffer(w['width'] / 2, cap_style=2, join_style=1).intersection(SQ)
        water = unary_union([water, g]); S['corrections'].append({'kind': 'water', 'id': w['id'], 'estimated': w['estimated']})
    S['water'] = rings(water)
    S['quay'], S['quayShade'], S['shore'] = [], [], []   # clear_quay
    def cut(key, kindkey=None):
        out = []
        for item in S[key]:
            rs = item['r'] if kindkey else item
            g = poly_of(rs).difference(water)
            for r in rings(g): out.append({'kind': item['kind'], 'r': r} if kindkey else r)
        S[key] = out
    cut('paths'); cut('lawns', True)
    # lawn patches (after cutting water so they don't re-fill it)
    for l in C['lawns']:
        g = Polygon(Ts(l['ring'])).intersection(SQ).difference(water).difference(bld_u)
        S['lawns'] += [{'kind': l['kind'], 'r': r} for r in rings(g)]; S['corrections'].append({'kind': 'lawn', 'id': l['id'], 'estimated': l['estimated']})
    # the footways that went (no_sidewalk) become grass verge: the ground out to 9 m from each spur carriageway's edge, so no bare ground shows where a footway was.
    # Gardens, drives and fences are drawn over it, so it shows only where no plot reaches the road.
    stub = [LineString([P(g['lat'], g['lon']) for g in e['geometry']]) for e in data['elements'] if e['type'] == 'way' and f"way/{e['id']}" in ns['ways']]
    verge = unary_union([g.buffer(3.5 + 9.0) for g in [*stub, *(g for n in ns['streets'] for g in named[n])]]).intersection(SQ)
    verge = verge.difference(unary_union([poly_of(r) for r in S['roads']])).difference(bld_u).difference(water)
    S['lawns'] += [{'kind': 'verge', 'r': r} for r in rings(verge)]; S['corrections'].append({'kind': 'lawn', 'id': 'no-sidewalk-verge', 'estimated': True})
    # 7. trees. Drop prep's scattered 'Woodland' trees that fall in the new water; then add ours.
    S['trees'] = [t for t in S['trees'] if not water.buffer(1).contains(Point(t[0], t[1]))]
    have = [Point(t[0], t[1]) for t in S['trees']]
    blocked = unary_union([bld_u.buffer(1.5), water.buffer(.6)] + [poly_of(r) for r in S['roads']] + [poly_of(r) for r in S['paths']])
    blocked_lane = unary_union([bld_u.buffer(1.5), water.buffer(.6)] + [poly_of(r) for r in S['roads']])   # hedges/scrub may sit right beside paths
    def add_tree(x, y, name, h, paths_ok=False):
        pt = Point(x, y)
        if not SQ.buffer(-1).contains(pt) or (blocked_lane if paths_ok else blocked).contains(pt): return False
        S['trees'].append([r2(x), r2(y), sp(name), str(round(h, 1))]); return True
    for t in C['trees']:
        x, y = T((t['x'], t['y'])); add_tree(x, y, t['species'], t['h'])
        S['corrections'].append({'kind': 'tree', 'species': t['species'], 'estimated': t['estimated']})
    for cl in C['tree_clusters']:
        rng = random.Random(cl['seed']); cx, cy = T(cl['centre']); n = 0; tries = 0; pts = []
        while n < cl['count'] and tries < 500:
            tries += 1; ang, rad = rng.uniform(0, 2 * math.pi), cl['radius'] * math.sqrt(rng.random())
            x, y = cx + math.cos(ang) * rad, cy + math.sin(ang) * rad
            if any(math.hypot(x - q[0], y - q[1]) < 2.0 for q in pts): continue
            if add_tree(x, y, cl['species'], rng.uniform(*cl['height'])): pts.append((x, y)); n += 1
        S['corrections'].append({'kind': 'tree_cluster', 'id': cl['id'], 'count': n, 'estimated': cl['estimated']})
    def along(pts, spacing, jit, rng):
        L = LineString(Ts(pts)); d = spacing / 2
        while d < L.length:
            q = L.interpolate(d); q2 = L.interpolate(min(L.length, d + .5)); tx, ty = q2.x - q.x, q2.y - q.y; mm = math.hypot(tx, ty) or 1
            o = rng.uniform(-jit, jit); yield q.x - ty / mm * o, q.y + tx / mm * o
            d += spacing * rng.uniform(.8, 1.2)
    for h in C['hedges']:
        rng = random.Random(3)
        n = sum(add_tree(x, y, 'Hedge', h['height'] * rng.uniform(.8, 1.2), True) for x, y in along(h['p'], h['spacing'], h.get('jitter', .6), rng))
        S['corrections'].append({'kind': 'hedge', 'id': h['id'], 'trees': n, 'estimated': h['estimated']})
    S['hedges'] = [{'id': h['id'], 'name': h['name'], 'height': h['height'], 'width': 1.6, **({'border': True} if h.get('border') else {}), 'p': [[r2(x), r2(y)] for x, y in Ts(h['p'])]} for h in C['hedges']]
    for b in C['beck_trees']:
        rng = random.Random(b['seed']); n = sum(add_tree(x, y, b['species'], rng.uniform(*b['height']), True) for x, y in along(b['p'], b['spacing'], 2.5, rng))
        S['corrections'].append({'kind': 'beck_trees', 'id': b['id'], 'trees': n, 'estimated': b['estimated']})

    for r in C['routes']:   # extra walking routes (both directions)
        pts = [[r2(x), r2(y)] for x, y in Ts(r['p'])]
        S['routes'] += [{'kind': r['kind'], 'name': r['name'], 'p': pts}, {'kind': r['kind'], 'name': r['name'], 'p': pts[::-1]}]
        S['corrections'].append({'kind': 'route', 'id': r['id'], 'estimated': r['estimated']})

    # explicit illustrative street lamps (tools/map/lamps.py wrote them into corrections.json). With any lamp present the
    # kit skips its own 24 m auto-lamps along every pedestrian route (green, north track).
    paths_u = unary_union([poly_of(r) for r in S['paths']]); roads_u = unary_union([poly_of(r) for r in S['roads']])   # lamps stand on a footway or, where there is none, at the road's edge
    S['furniture'] = []
    for f in C.get('furniture', []):
        x, y = T((f['x'], f['y']))
        if not SQ.contains(Point(x, y)): continue   # outside the plot (it can be moved)
        assert not bld_u.contains(Point(x, y)) and (f['k'] != 'lamp' or (not roads_u.contains(Point(x, y)) and paths_u.union(roads_u).buffer(1.5).contains(Point(x, y)))), f'furniture in the road, off the footway or inside a building: {f}'
        S['furniture'].append({'k': f['k'], 'x': r2(x), 'y': r2(y), **({'a': r2(f['face'] - C['plot']['rotate'])} if 'face' in f else {})})   # a: facing, scene degrees
    if S['furniture']: S['corrections'].append({'kind': 'furniture', 'count': len(S['furniture']), 'estimated': True})

    # 8. named street centrelines (Butt Lane and the estate streets) for later routing/modelling
    S['streets'] = []
    for n in STREETS:
        merged = unary_union(named[n]).intersection(SQ)
        for g in (merged.geoms if hasattr(merged, 'geoms') else [merged]):
            if g.geom_type == 'LineString' and g.length > 3:
                S['streets'].append({'name': n, 'p': [[r2(x), r2(y)] for x, y in g.coords]})
    # the street centrelines follow their narrowed roads, by half the narrowing (capped at 0.95 m: the south kerb stays put, so the lanes
    # need the rest of the width) and smoothed over +-3 m, so cars (which turn no tighter than 3 m) can follow it
    for rn, delta, cy, xs in narrows:
        st = next(s for s in S['streets'] if s['name'] == rn['street'] and s['p'][0][0] < s['p'][-1][0])
        px = [xs[0] - 0.5 * (6 - k) for k in range(6)] + xs + [xs[-1] + 0.5 * (k + 1) for k in range(6)]
        raw = [0.0] * 6 + [min(0.95, delta(x) / 2) for x in xs] + [0.0] * 6
        sm = [sum(raw[max(0, i - 6):i + 7]) / 13 for i in range(len(raw))]
        mid = [[r2(x), r2(cy(x) - v)] for x, v in list(zip(px, sm))[::2] if x <= xs[-1]]   # none past the end: the paved bend starts 3.5 m before its node   # sampled before the old points go
        st['p'] = [p for p in st['p'] if not px[0] <= p[0] <= px[-1]]
        k = next(i for i, p in enumerate(st['p']) if p[0] > px[-1])
        st['p'][k:k] = mid
        S['corrections'].append({'kind': 'road_narrowing', 'id': rn['id'], 'estimated': rn['estimated']})
    # block-paved carriageways: Maple Walk, Walnut Lane and Apple Tree Lane (journeys.js draws the herringbone over these rings).
    # Everything else is tarmac: Mulberry Lane, Butt Lane and Aspen Lane. Cut with the same buffers prep used (7 m residential,
    # 9.5 m tertiary), so each side road is paved from Mulberry Lane's kerb line. Aspen Lane's tarmac starts TURN m before the
    # Maple Walk bend node (the road_joins disc, radius 3.5 m, stays paved round the corner), with a flat cut across the road.
    TURN = 3.5
    aspen = [substring(g, 0, g.length - TURN) for g in named['Aspen Lane']]
    tarmac = unary_union([LineString(g.coords).buffer(w / 2, cap_style=2, join_style=1) for n, w in (('Mulberry Lane', 7), ('Butt Lane', 9.5)) for g in named[n]] +
                         [g.buffer(3.5, cap_style=2, join_style=1) for g in aspen])
    S['pave'] = rings(unary_union([poly_of(r) for r in S['roads']]).difference(tarmac.buffer(.01)).buffer(.01).intersection(SQ))
    S['pave'] = [r for r in S['pave'] if Polygon(r[0]).area > 4]   # slivers at the roundabout corners
    # Aspen Lane has no centre line (owner's request): only Butt Lane keeps the kit's dashed one
    S['meta']['origin'] = C['origin']
    S['meta']['enu'] = 'corrections use [east,north] m from meta.origin; scene = rotate(-meta.rotation) of ENU relative to plot centre'
    S['meta']['corrections'] = 'tools/map/corrections.json'

    # 9. checks
    txt = json.dumps(S, ensure_ascii=False)
    assert 'Mullberry' not in txt, 'old spelling survived'
    assert 'grit' not in txt and 'Cloverdale' not in txt
    assert '"num"' not in txt and 'addr:' not in txt and 'housenumber' not in txt, 'address data must not ship in scene.json'
    assert not any(set(b) - {'id', 'ring', 'holes', 'kind', 'type', 'lv', 'min', 'obb', 'street', 'house', 'dw', 'estate', 'added', 'estimated'} for b in S['buildings']), 'unexpected building field'
    for b in S['buildings']:
        pg = Polygon(b['ring']); assert SQ.contains(pg), f"{b['id']} is cut by the plot edge"
        assert zone.contains(Point(b['obb']['c'])), b['id']
    removed_ids = {r['osm'] for r in report['removed']}
    assert not removed_ids & {b['id'].split('.')[0] for b in S['buildings']}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(S, open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
    json.dump(report, open(f'{D}/report.json', 'w'), indent=1)
    from collections import Counter
    dw = Counter()
    for b in S['buildings']: dw[b['street']] += b['dw']
    print(f"scene.json: {len(S['buildings'])} buildings kept, {len(report['removed'])} removed, {len(report['added'])} added, "
          f"{len(S['trees'])} trees, dwellings {dict(dw)} total {sum(dw.values())}")


if __name__ == '__main__':
    main()
