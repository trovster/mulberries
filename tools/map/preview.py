"""Render scene.json to an SVG (then PNG via rsvg-convert) for checking. Authoring aid only.
  .venv/bin/python -I tools/map/preview.py src/scene/scene.json data/map/preview.svg [--enu] [--ids] [--px 1100]
--enu draws north-up (east/north metres from the plot centre, the frame corrections.json uses)."""
import json, math, sys
a = sys.argv[1:]
src, out = a[0], a[1]
enu, ids = '--enu' in a, '--ids' in a
px = int(a[a.index('--px') + 1]) if '--px' in a else 1100
s = json.load(open(src)); m = s['meta']; H = m['half']
th = math.radians(m['rotation'])  # scene = R(+rotation... see prep.py): enu = R(-theta) scene when rotation<0
def T(p):
    x, y = p[0], p[1]
    if enu:
        c, sn = math.cos(-th), math.sin(-th)   # scene -> enu: inverse of prep.py's rotation by -rot
        kx = 111320 * math.cos(math.radians(m['lat'])); o_ = m.get('origin', {'lat': m['lat'], 'lon': m['lon']})
        x, y = x * c + y * sn - (o_['lon'] - m['lon']) * kx, -x * sn + y * c - (o_['lat'] - m['lat']) * 110574
    return x, y
ext = H * (1.45 if enu else 1.0)
k = px / (2 * ext)
X = lambda p: round((T(p)[0] + ext) * k, 1)
Y = lambda p: round((ext - T(p)[1]) * k, 1)
def poly(rings, fill, stroke='none', w=0.6, op=1):
    d = ''.join('M' + 'L'.join(f'{X(p)},{Y(p)}' for p in r) + 'Z' for r in rings)
    return f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{w}" fill-rule="evenodd" opacity="{op}"/>'
o = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{px}" height="{px}" viewBox="0 0 {px} {px}"><rect width="100%" height="100%" fill="#f5f0e3"/>']
o.append(poly([[c for c in s['corners']]], '#fbf8ee', '#2a4a3a', 1.5))
LC = {'wood': '#a8c88a', 'forest': '#a8c88a', 'grass': '#c9dfae', 'open': '#d6e6b8'}
for l in s['lawns']: o.append(poly(l['r'], LC.get(l['kind'], '#c9dfae')))
for w in s['water']: o.append(poly(w, '#7fb7d6'))
for p in s['paths']: o.append(poly(p, '#e6d9bd'))
for r in s['roads']: o.append(poly(r, '#b9b3b6'))
for w in s.get('walk', []): o.append(poly(w, '#e6d9bd'))
for b in s['buildings']:
    o.append(poly([b['ring']] + b.get('holes', []), '#d8a98d' if not b.get('cut') else '#e07070', '#6b4a3a', .6))
    if ids:
        cx, cy = b['obb']['c']; o.append(f'<text x="{X((cx,cy))}" y="{Y((cx,cy))}" font-size="5.5" text-anchor="middle" fill="#222">{b["id"][-4:]}</text>')
for t in s['trees']: o.append(f'<circle cx="{X(t)}" cy="{Y(t)}" r="{max(1.4,2.2*k/2)}" fill="#4f8a3c" opacity=".8"/>')
for r in s.get('streets', []):
    o.append(f'<polyline points="{" ".join(f"{X(p)},{Y(p)}" for p in r["p"])}" fill="none" stroke="#c0392b" stroke-width=".8" stroke-dasharray="3 2"/>')
    p = r['p'][len(r['p']) // 2]; o.append(f'<text x="{X(p)}" y="{Y(p)-3}" font-size="8" fill="#a02020">{r["name"]}</text>')
for r in s['routes']:
    if r['kind'] == 'car': o.append(f'<polyline points="{" ".join(f"{X(p)},{Y(p)}" for p in r["p"])}" fill="none" stroke="#2060c0" stroke-width=".7"/>')
for g in range(-int(ext // 20) * 20, int(ext) + 1, 20):   # 20 m grid (enu or scene frame)
    pt = (g, 0) if not enu else (g, 0)
    gx = (g + ext) * k; gy = (ext - g) * k
    o.append(f'<line x1="{gx}" y1="0" x2="{gx}" y2="{px}" stroke="#000" stroke-opacity=".08"/><line x1="0" y1="{gy}" x2="{px}" y2="{gy}" stroke="#000" stroke-opacity=".08"/>')
    o.append(f'<text x="{gx+1}" y="9" font-size="7" fill="#555">{g}</text><text x="1" y="{gy-1}" font-size="7" fill="#555">{g}</text>')
o.append('</svg>')
open(out, 'w').write(''.join(o))
