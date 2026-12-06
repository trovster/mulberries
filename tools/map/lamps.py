#!/usr/bin/env python3
"""Authoring helper: propose the illustrative street lamps and write them to tools/map/corrections.json -> "furniture".

  .venv/bin/python -I tools/map/lamps.py            # needs src/scene/scene.json and data/map/drives.json (see docs/map.md)

Why explicit: with no mapped lamps the Pocket City kit puts one every 24 m along EVERY pedestrian route, including the
green's north track, the north footway and the walk across the green, none of which are lit. A scene with any `lamp`
furniture skips that. Lamps go on the estate streets and the Butt Lane approach only: a slim column at the back of the
footway (at the road's edge on the no_sidewalk streets), ~27 m apart, alternating sides where both have a footway, clear of drive mouths, junction corners and the
roundabout. Positions are illustrative, not surveyed. prepare.py just converts the ENU numbers this writes.
"""
import json, math, os
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CORR = os.path.join(ROOT, 'tools/map/corrections.json')
SPACING, INSET, JUNCTION, ROUNDABOUT, DRIVE_CLEAR, MIN_GAP, NUDGES = 27.0, 0.45, 9.0, 11.0, 1.6, 20.0, (0, 2, -2, 4, -4, 6, -6, 8, -8)

S = json.load(open(os.path.join(ROOT, 'src/scene/scene.json')))
drives = json.load(open(os.path.join(ROOT, 'data/map/drives.json')))
C = json.load(open(CORR))
poly = lambda rs: Polygon(rs[0], rs[1:]).buffer(0)
paths = unary_union([poly(r) for r in S['paths']])
roads = unary_union([poly(r) for r in S['roads']])
bld = unary_union([Polygon(b['ring']) for b in S['buildings']]).buffer(0.6)
bad = unary_union([bld] + [Polygon(d['polygon']).buffer(DRIVE_CLEAR) for d in drives])
streets = {}
for s in S['streets']: streets.setdefault(s['name'], []).append(LineString(s['p']))
# the mini-roundabout: where Butt Lane meets Mulberry Lane
rb = unary_union([a.intersection(b) for a in streets['Butt Lane'] for b in streets['Mulberry Lane']]).centroid


def footway(line, s, side, edge=False):
    """Point at the back of the footway on one side of `line` at arc length s (None if there is no footway there; with `edge`, a street
    without footways (no_sidewalk): the point just off the carriageway)."""
    p, q = line.interpolate(s), line.interpolate(min(s + 0.5, line.length))
    if q.distance(p) < 1e-6: q = line.interpolate(s - 0.5); p, q = q, p
    tx, ty = q.x - p.x, q.y - p.y; m = math.hypot(tx, ty); nx, ny = -ty / m * side, tx / m * side
    ts = [t / 10 for t in range(0, 90)]
    inside = [t for t in ts if paths.contains(Point(p.x + nx * t, p.y + ny * t)) and not roads.contains(Point(p.x + nx * t, p.y + ny * t))]
    if not inside and edge:
        t = next((t for t in ts if not roads.contains(Point(p.x + nx * t, p.y + ny * t))), None)
        return None if t is None or t > 6 else Point(p.x + nx * (t + INSET + 0.05), p.y + ny * (t + INSET + 0.05))
    if not inside: return None
    t0 = inside[0]
    if t0 > 6: return None   # not the footway beside this carriageway
    t = t0
    while paths.contains(Point(p.x + nx * (t + .1), p.y + ny * (t + .1))) and t < 8: t += .1
    if t - t0 < 1.0: return None   # too narrow
    return Point(p.x + nx * (t - INSET), p.y + ny * (t - INSET))


lamps, who = [], []
for name, lines in streets.items():
    for line in lines:
        others = unary_union([l for n2, ls in streets.items() if n2 != name for l in ls])
        k, s = 0, 6.0
        while s < line.length - 5:
            for nudge in NUDGES:
                done = False
                for side in ((1, -1) if k % 2 == 0 else (-1, 1)):   # alternate; fall back to the other side
                    ss = s + nudge
                    if not 3 < ss < line.length - 3: continue
                    pt = footway(line, ss, side, name in C['no_sidewalk']['streets'])
                    if (pt is None or bad.contains(pt) or pt.distance(rb) < ROUNDABOUT or pt.distance(others) < JUNCTION
                            or any(pt.distance(l) < MIN_GAP for l in lamps)): continue
                    lamps.append(pt); who.append(name); done = True; break
                if done: break
            k += 1; s += SPACING

# scene -> ENU (inverse of prepare.py's T)
m, o = S['meta'], C['origin']
kx, ky = 111320 * math.cos(math.radians(m['lat'])), 110574
dE, dN = (o['lon'] - m['lon']) * kx, (o['lat'] - m['lat']) * ky
a = math.radians(-m['rotation']); ca, sa = math.cos(-a), math.sin(-a)
enu = lambda p: [round(p.x * ca - p.y * sa - dE, 1), round(p.x * sa + p.y * ca - dN, 1)]
import re
lines = ',\n'.join(['    {"k": "lamp", "x": %s, "y": %s}' % tuple(enu(p)) for p in lamps] + ['    ' + json.dumps(f) for f in C.get('furniture', []) if 'reason' in f])   # hand-placed furniture (the bench, a lamp by the owner's brief) carries a reason and is kept
reason = ('Illustrative street lamps (tools/map/lamps.py): slim columns at the back of the footway on the five estate streets and Butt Lane '
          'only, about 27 m apart, alternating sides, clear of drive mouths, junction corners and the roundabout. Not surveyed. Any lamp in the '
          'scene stops the kit adding its own every 24 m along every pedestrian route.')
block = '  "furniture": [\n%s\n  ],\n  "furniture_reason": %s,\n\n' % (lines, json.dumps(reason))
text = open(CORR).read()
text = re.sub(r'  "furniture": \[.*?\],\n  "furniture_reason": ".*?",\n\n', '', text, flags=re.S)   # replace a previous run
text = text.replace('  "routes": [', block + '  "routes": [', 1)
json.loads(text)
open(CORR, 'w').write(text)
from collections import Counter
print(len(lamps), 'lamps', dict(Counter(who)))
