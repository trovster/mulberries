#!/usr/bin/env node
/* The plan and the built houses differ by 1 to 2 m, so a garage read off the plan can stand on a house wall or leave no room for a car at
   its door. This tries small shifts, smallest first, for every garage whose drive cannot be found (derive.ts says 'no drive for garage')
   and adds the shift that works to that garage and its joined mate in tools/map/plan.json (`shift`, scene metres). Run after `plan.py` and
   `npm run map`, then `plan.py` and `npm run map` again:

     python3 tools/map/plan.py && npm run map && node tools/map/plan-nudge.mjs && python3 tools/map/plan.py && npm run map */
import fs from 'node:fs';
import scene from '../../src/scene/scene.json' with { type: 'json' };
import { buildInventory } from '../../src/scene/houses/derive.ts';
import { GARAGE_DOORS, SOUTH_CUT } from '../../src/scene/houses/plots.ts';

const FILE = new URL('./plan.json', import.meta.url);
const plan = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const S = structuredClone(scene);
const ids = S.buildings.filter((b) => !b.dw).map((b) => b.id);
const garage = (id) => S.buildings.find((b) => b.id === id);
const shiftOf = new Map(ids.map((id) => [id, [0, 0]]));
const move = (id, [dx, dy]) => {
  const b = garage(id), s = shiftOf.get(id);
  b.ring = b.ring.map(([x, y]) => [x + dx, y + dy]);
  b.obb.c = [b.obb.c[0] + dx, b.obb.c[1] + dy];
  s[0] += dx; s[1] += dy;
};
const segDist = (p, a, b) => { const ab = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2 || 1))); return Math.hypot(a[0] + t * ab[0] - p[0], a[1] + t * ab[1] - p[1]); };
const ringDist = (r, q) => Math.min(...r.map((p) => Math.min(...q.map((_, i) => segDist(p, q[i], q[(i + 1) % q.length])))), ...q.map((p) => Math.min(...r.map((_, i) => segDist(p, r[i], r[(i + 1) % r.length])))));
const roadRings = S.roads.flatMap((r) => (Array.isArray(r[0][0]) ? r : [r]));
const inRing = (p, r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
const onRoad = (id) => roadRings.some((r) => garage(id).ring.some((p) => inRing(p, r)) || ringDist(garage(id).ring, r) < 0.06);
const mates = (id) => ids.filter((o) => o !== id && ringDist(garage(id).ring, garage(o).ring) < 0.05);
const touch = (a, b) => a.some((p) => inRing(p, b)) || b.some((p) => inRing(p, a)) || ringDist(a, b) < 0.06;
const beyondSouth = (id) => garage(id).ring.some((p) => inRing(p, SOUTH_CUT));   // a bay stands inside the south boundary fence, not across it
const overlaps = (id) => S.buildings.some((o) => o.id !== id && !mates(id).includes(o.id) && touch(garage(id).ring, o.ring)) || onRoad(id) || beyondSouth(id);
const failing = () => { const south = ids.find(beyondSouth); if (south) return south; try { buildInventory(S); return null; } catch (e) { const m = /no drive for garage (\S+)/.exec(e.message); if (m) return m[1]; throw e; } };

const flipped = new Set();
const locked = new Set(plan.garages.filter((g) => g.lock).map((g) => g.id));   // `lock` in plan.json: the door end is decided (it opens to the street), only a shift may make room
for (let guard = 0; guard < 120; guard++) {
  const id = failing();
  if (!id) break;
  const group = [id, ...mates(id)];
  let done = false;
  // a double garage may face the other way (the plan does not draw the doors), then a small shift of the whole double
  for (let r = 0; r <= 2.5 && !done; r += 0.25) {
    for (let k = 0; k < (r ? 16 : 1) && !done; k++) {
      const d = [r * Math.cos((k * Math.PI) / 8), r * Math.sin((k * Math.PI) / 8)];
      for (let f = 0; f < (GARAGE_DOORS[id] && !group.some((g) => locked.has(g)) ? 2 : 1) && !done; f++) {
        for (const g of group) move(g, d);
        if (f) for (const g of group) if (GARAGE_DOORS[g]) GARAGE_DOORS[g] = [-GARAGE_DOORS[g][0], -GARAGE_DOORS[g][1]];
        if (!group.some(overlaps) && !group.includes(failing())) { done = true; if (f) for (const g of group) flipped.add(g); }
        else {
          if (f) for (const g of group) if (GARAGE_DOORS[g]) GARAGE_DOORS[g] = [-GARAGE_DOORS[g][0], -GARAGE_DOORS[g][1]];
          for (const g of group) move(g, [-d[0], -d[1]]);
        }
      }
    }
  }
  if (!done) { console.error('no way found for', id); process.exit(1); }
  console.log('fixed', group.join('+'), group.map((g) => shiftOf.get(g).map((v) => v.toFixed(2)).join(',')).join(' | '), group.some((g) => flipped.has(g)) ? 'door turned' : '');
}
for (const g of plan.garages) {
  const s = shiftOf.get(g.id);
  if (flipped.has(g.id)) g.door = -g.door;
  if (s && (s[0] || s[1])) g.shift = [+((g.shift?.[0] ?? 0) + s[0]).toFixed(2), +((g.shift?.[1] ?? 0) + s[1]).toFixed(2)];
}
fs.writeFileSync(FILE, JSON.stringify(plan, null, 1) + '\n');
console.log('plan.json updated');
