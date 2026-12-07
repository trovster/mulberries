#!/usr/bin/env python3
"""Puts the garages of the 2016 site plan (docs/site-plan-rev-o.png) into the scene.

    python3 tools/map/plan.py && npm run map

Reads tools/map/plan.json (every garage bay read off the plan, in image pixels, with its owner plot and which end is the door) and
writes (1) the garage entries of `add_buildings` in tools/map/corrections.json (ENU metres, 5.6 x 2.9 m, the plan's Type 1 bay) and
(2) src/scene/houses/plan.json (garage owners and door direction per garage, read by plots.ts). Plain Python, no dependencies.

Registration: the plan is a raster at about 8.5 px/m. A similarity (scale, rotation, shift) was fitted to the Ash and Walnut pairs,
whose coloured footprints can be found automatically; their residuals against the OpenStreetMap footprints (the plan and the built
houses differ by 1 to 2 m) are blended back near each bay by inverse-distance weighting, so a garage keeps its place beside its house.
"""
import json, math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PLAN = json.loads((ROOT / 'tools/map/plan.json').read_text())
SCENE = json.loads((ROOT / 'src/scene/scene.json').read_text())
CORR = ROOT / 'tools/map/corrections.json'
LEN, WID = 5.6, 2.9   # Type 1 garage bay (planning drawing 982171)
R = PLAN['registration']
s, th, tx, ty = 1 / R['scale_px_per_m'], R['rot_rad'], R['tx'], R['ty']
c_, s_ = math.cos(th), math.sin(th)


def to_scene(px):
    x, y = px[0], -px[1]
    p = (s * (x * c_ - y * s_) + tx, s * (x * s_ + y * c_) + ty)
    w = [(1 / (math.hypot(p[0] - k['scene'][0], p[1] - k['scene'][1]) ** 2 + 1e-6), k) for k in R['control']]
    t = sum(a for a, _ in w)
    return (p[0] + 0.8 * sum(a * k['dx'] for a, k in w) / t, p[1] + 0.8 * sum(a * k['dy'] for a, k in w) / t)


m = SCENE['meta']
rot = math.radians(-m['rotation'])
kx, ky = 111320 * math.cos(math.radians(m['lat'])), 110574
dE, dN = (m['origin']['lon'] - m['lon']) * kx, (m['origin']['lat'] - m['lat']) * ky


def to_enu(p):   # the inverse of tools/map/prepare.py's scene transform (the same transform)
    return (p[0] * math.cos(-rot) - p[1] * math.sin(-rot) - dE, p[0] * math.sin(-rot) + p[1] * math.cos(-rot) - dN)


# each bay: centre and unit long axis in scene metres
bay = {}
for g in PLAN['garages']:
    a = math.radians(g['axis'])
    sh = g.get('shift', (0, 0))   # scene metres: a nudge where the plan's bay would stand on a built house
    c = to_scene(g['px']); c = (c[0] + sh[0], c[1] + sh[1])
    q = to_scene((g['px'][0] + 10 * math.cos(a), g['px'][1] + 10 * math.sin(a))); q = (q[0] + sh[0], q[1] + sh[1])
    n = math.hypot(q[0] - c[0], q[1] - c[1])
    bay[g['id']] = [c, ((q[0] - c[0]) / n, (q[1] - c[1]) / n)]
# a double garage is two bays under one roof line: square the pair up (shared axis, centres exactly one bay apart, side by side)
ids, paired = list(bay), set()
for i, a in enumerate(ids):
    for b in ids[i + 1:]:
        (ca, va), (cb, vb) = bay[a], bay[b]
        d = (cb[0] - ca[0], cb[1] - ca[1])
        if math.hypot(*d) > 3.5 or abs(va[0] * vb[1] - va[1] * vb[0]) > 0.2:
            continue
        v = (va[0] + vb[0] * (1 if va[0] * vb[0] + va[1] * vb[1] > 0 else -1), va[1] + vb[1] * (1 if va[0] * vb[0] + va[1] * vb[1] > 0 else -1))
        k = math.hypot(*v); v = (v[0] / k, v[1] / k)
        mid = ((ca[0] + cb[0]) / 2, (ca[1] + cb[1]) / 2)
        w = (-v[1], v[0]); sgn = 1 if d[0] * w[0] + d[1] * w[1] > 0 else -1
        h = (WID + 0.01) / 2
        paired |= {a, b}
        bay[a] = [(mid[0] - sgn * w[0] * h, mid[1] - sgn * w[1] * h), v]
        bay[b] = [(mid[0] + sgn * w[0] * h, mid[1] + sgn * w[1] * h), v]

entries, meta = [], {}
for g in PLAN['garages']:
    c, v = bay[g['id']]
    q = (c[0] + v[0] * 10, c[1] + v[1] * 10)
    e0, e1 = to_enu(c), to_enu(q)
    ang = math.degrees(math.atan2(e1[1] - e0[1], e1[0] - e0[0]))
    entries.append({'id': g['id'], 'type': 'garage', 'centre': [round(e0[0], 2), round(e0[1], 2)], 'size': [LEN, WID], 'angle': round(ang, 2), 'estimated': True,
                    'reason': f"Garage bay read off the 2016 site plan ({g['kind']} outline, plot {g['owner']}); position from the plan registration, about +/-1 m."})
    meta[g['id']] = {'owners': [g['owner']]}
    if g['id'] in paired or g.get('lock'):   # both bays of a double garage face the same way; a single takes the end with the shorter drive (derive.ts)
        meta[g['id']]['door'] = [round(v[0] * g['door'], 4), round(v[1] * g['door'], 4)]

for x in PLAN.get('extra', []):   # garages kept from before the plan (not read off it)
    entries.append(x['building'])
    meta[x['building']['id']] = {'owners': x['owners']}
text = CORR.read_text()   # splice the array in place: the rest of the file keeps its hand formatting
i, j = text.index('  "add_buildings": ['), text.index('  "clear_quay"')
text = text[:i] + '  "add_buildings": ' + json.dumps(entries, indent=2).replace('\n', '\n  ') + ',\n' + text[j:]
json.loads(text)
CORR.write_text(text)
# the red parcel outlines of the plan (plots stop at them) and the south boundary, which every plot stops at: a polygon of everything south of the line
parcels = [[[round(v, 2) for v in q] for q in (P['scene'] if 'scene' in P else [to_scene(q) for q in P['px']])] for P in PLAN['parcels']]   # `scene`: an outline already in scene metres (edited to follow garage walls)
south = [tuple(q) for q in PLAN['south']['scene']] if 'scene' in PLAN['south'] else [to_scene(q) for q in PLAN['south']['px']]   # `scene`: the line in scene metres, where the plan's trace was bent straight behind the garages


def detour(line):
    """A bay whose rear corner would stand beyond the south line is fenced round: the line bends out round it (0.5 m clear), so the garage is inside the boundary."""
    out = list(line)
    for gid, (c, v) in bay.items():
        w = (-v[1], v[0])
        pts = [(c[0] + v[0] * a + w[0] * b, c[1] + v[1] * a + w[1] * b) for a in (-LEN / 2, LEN / 2) for b in (-WID / 2, WID / 2)]
        for i in range(len(out) - 1):
            a0, a1 = out[i], out[i + 1]
            d = (a1[0] - a0[0], a1[1] - a0[1]); L = math.hypot(*d); d = (d[0] / L, d[1] / L); n = (d[1], -d[0])   # n: south
            t = lambda p: (p[0] - a0[0]) * d[0] + (p[1] - a0[1]) * d[1]
            off = lambda p: (p[0] - a0[0]) * n[0] + (p[1] - a0[1]) * n[1]
            if not (0 < t(c) < L) or max(off(q) for q in pts) < -0.05 or min(off(q) for q in pts) > 3:
                continue
            ext = [(q[0] + (q[0] - c[0]) * 0.0, q[1]) for q in pts]
            m = 0.5
            box = [(c[0] + v[0] * a + w[0] * b, c[1] + v[1] * a + w[1] * b) for a, b in ((-LEN / 2 - m, -WID / 2 - m), (LEN / 2 + m, -WID / 2 - m), (LEN / 2 + m, WID / 2 + m), (-LEN / 2 - m, WID / 2 + m))]
            beyond = sorted([q for q in box if off(q) > -0.2], key=t)
            if not beyond:
                continue
            e1, e2 = beyond[0], beyond[-1]
            proj = lambda q: (a0[0] + d[0] * t(q), a0[1] + d[1] * t(q))
            out[i + 1:i + 1] = [proj(e1)] + beyond + [proj(e2)]
            break
    return out


south = detour(south)
cut = [[round(v, 2) for v in q] for q in south + [(south[-1][0] - 40, south[-1][1] - 60), (south[0][0] - 40, south[0][1] - 60)]]
(ROOT / 'src/scene/houses/plan.json').write_text(json.dumps({'garages': meta, 'parcels': parcels, 'south': [[round(v, 2) for v in q] for q in south], 'cut': cut, 'fenceAdd': PLAN['fences']['add'], 'fenceCut': PLAN['fences']['cut']}, indent=1) + '\n')
print(len(entries), 'garage bays written')
