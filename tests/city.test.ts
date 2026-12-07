import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
import scene from '../src/scene/scene.json' with { type: 'json' };
import { city } from '../src/scene/city.ts';
import { validateCity } from '../src/scene/validate.ts';
import { cameras, northYaw, streetViews as streetViewsData } from '../src/scene/cameras.ts';
import { LEGEND_ICONS } from '../src/scene/legendIcons.ts';
import { composeSeason } from '../src/scene/seasonKey.ts';
import { inAny, type Pt } from '../src/scene/journeys.ts';
import type { City, SceneData } from '../src/scene/types.ts';

const real = scene as unknown as SceneData;
const stub = { meta: { lat: 0, lon: 0, size: 100, rotation: 0 }, buildings: [{ id: 'w1' }] } as SceneData;
const clone = (): City => structuredClone(city);

test('the shipped city config validates against the shipped scene', () => {
  const { problems } = validateCity(city, real);
  assert.deepEqual(problems, []);
});

test('rain (autumn) and snow (winter) are sub-seasons and never in the months table', () => {
  const subs = city.seasons.filter((s) => s.sub);
  assert.deepEqual(subs.map((s) => [s.id, s.sub]), [['rain', 'autumn'], ['snow', 'winter']]);
  for (const s of subs) assert.ok(!city.months.includes(s.id));
  const rain = subs[0];
  assert.equal(rain.wet && rain.umbrellas && rain.wx === 'rain', true);
  assert.equal(city.timezone, 'Europe/London');
});

test('UK plates: white front, yellow rear', () => {
  assert.equal(city.vehicles?.frontPlate, '#f2f2ee');
  assert.match(city.vehicles?.plate ?? '', /^#f[0-9a-f]c/i);
});

test('a view or legend row without a camera fails', () => {
  const c = clone();
  c.views = [{ id: 'x', label: 'X' } as never];
  c.legend = [{ name: 'Y' } as never];
  const p = validateCity(c, stub).problems.join('\n');
  assert.match(p, /view "X" needs a camera/);
  assert.match(p, /legend "Y" needs a camera/);
});

test('months must be 12 known ids and may not name a sub-season', () => {
  const c = clone();
  c.months = c.months.slice(0, 11);
  assert.match(validateCity(c, stub).problems.join('\n'), /12 season ids/);
  const d = clone();
  d.months[0] = 'snow';
  assert.match(validateCity(d, stub).problems.join('\n'), /sub-season/);
});

test('duplicate season ids fail', () => {
  const c = clone();
  c.seasons.push({ ...c.seasons[0] });
  assert.match(validateCity(c, stub).problems.join('\n'), /duplicate season id spring/);
});

const streetViews = ['mulberry', 'maple', 'aspen', 'apple', 'walnut'];

test('views: five street views then Green space, unique ids, none built in', () => {
  const ids = city.views!.map((v) => v.id);
  assert.deepEqual(ids, [...streetViews, 'green']);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(
    city.views!.map((v) => v.label),
    ['Mulberry Lane', 'Maple Walk', 'Aspen Lane', 'Apple Tree Lane', 'Walnut Lane', 'Green space'],
  );
});

test('each street view looks along its centreline in scene.json', () => {
  const streets = (real as unknown as { streets: { name: string; p: [number, number][] }[] }).streets;
  for (const v of streetViews.map((id) => streetViewsData.find((s) => s.id === id)!)) {
    const line = streets.find((s) => s.name === v.street)!.p;
    let best = Infinity;
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1];
      const [bx, by] = line[i];
      const t = Math.max(0, Math.min(1, ((v.camera.x! - ax) * (bx - ax) + (v.camera.y! - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      best = Math.min(best, Math.hypot(ax + t * (bx - ax) - v.camera.x!, ay + t * (by - ay) - v.camera.y!));
    }
    assert.ok(best < 4, `${v.id}: look-at point is ${best.toFixed(1)} m from ${v.street}`);
  }
});

test('legend: four rows with cameras; homes and streets counts match the scene (Green Space and Little Beck have none)', () => {
  const rows = city.legend!;
  assert.deepEqual(rows.map((r) => r.name), ['Homes', 'Streets', 'Green Space', 'Little Beck']);
  assert.ok(rows.every((r) => r.camera && r.icon));
  const sc = real as unknown as { buildings: { dw?: number }[]; streets: unknown[]; trees: unknown[] };
  assert.equal(Number(rows[0].count), sc.buildings.reduce((a, b) => a + (b.dw ?? 0), 0));
  assert.equal(Number(rows[1].count), sc.streets.length);
  assert.ok(!rows[2].count && !rows[3].count);
});

test('the Notes dialog has a source link for every credit', () => {
  assert.ok(city.credits!.length > 0 && city.credits!.every((c) => /^https:\/\//.test(c.url)));
});

test('Cinematic is a symmetric diamond, Bird’s-eye is square-on with north nearly up', () => {
  // Cinematic: 45 degrees to the plot's edges (45 + a multiple of 90), on the side opposite the old yaw of -35.
  assert.equal(((cameras.iso.yaw - 45) % 90 + 90) % 90, 0);
  assert.equal(cameras.iso.yaw, 135);
  // Bird's-eye: a multiple of 90 (plot edges parallel to the screen), the needle painter.js draws within 10 degrees of vertical.
  assert.equal(Math.abs(cameras.bird.yaw) % 90, 0);
  assert.ok(cameras.bird.pitch >= 72 && cameras.bird.pitch <= 74);
  const north = (real.meta.north as number[]) ?? [0, 1, 0];
  const needle = (yaw: number, pitch: number) => {
    // painter.js: the needle is atan2 of the screen-space north (Dv: right and down), plus 90 degrees.
    const t = (yaw * Math.PI) / 180, p = (pitch * Math.PI) / 180;
    const right = -Math.sin(t) * north[0] + Math.cos(t) * north[1];
    const down = Math.sin(p) * (Math.cos(t) * north[0] + Math.sin(t) * north[1]);
    return (Math.atan2(down, right) * 180) / Math.PI + 90;
  };
  assert.ok(Math.abs(needle(cameras.bird.yaw, cameras.bird.pitch)) < 10);
  const y = northYaw(north);
  assert.ok(Math.abs(needle(y, 33)) < 1e-9 && Math.abs(needle(y, 73)) < 1e-9, `north yaw ${y}`);
});

test('the season string the page sends is the one the worker splits, and the home lights stay out of it', () => {
  assert.equal(composeSeason('autumn', false), 'autumn');
  assert.equal(composeSeason('rain', true), 'rain+night');
  // Run src/engine/sky.js against a stand-in kit: it must hand the kit the plain id and set the dusk flags.
  const kit: string[] = [];
  const ctx = vm.createContext({ kit });
  vm.runInContext("let SEASON={},SEASON_ID=null,LIT_MODEL='lit',models=['a','lit'];const stamps=new Map([['block0',1],['block1',1]]);function setSeason(id){kit.push(id);SEASON={id};SEASON_ID=id}", ctx);
  vm.runInContext(fs.readFileSync(new URL('../src/engine/sky.js', import.meta.url), 'utf8'), ctx);
  const run = (key: string) => JSON.parse(vm.runInContext(`setSeason(${JSON.stringify(key)});JSON.stringify([SEASON.night??null,SEASON.litShare??null,SEASON.homeLights,SEASON_ID])`, ctx)) as unknown[];
  const night = run('rain+night');
  assert.deepEqual([...kit], ['rain']);
  assert.ok((night[0] as number) >= 0.8 && (night[0] as number) <= 1 && typeof night[1] === 'number');
  assert.deepEqual([night[2], night[3]], [false, 'rain+night']);
  assert.deepEqual(run('autumn'), [null, null, false, 'autumn']);
  // a toggle changes the flag and drops only the lit group's stamp; the season (and so the cache key) is untouched
  const lights = (on: boolean) => JSON.parse(vm.runInContext(`setHomeLights(${on});JSON.stringify([SEASON.homeLights,SEASON_ID,[...stamps.keys()]])`, ctx)) as unknown[];
  assert.deepEqual(lights(true), [true, 'autumn', ['block0']]);
  assert.equal(run('winter')[2], true, 'a season change keeps the lights');
  assert.deepEqual(lights(false)[0], false);
});

test('the hedge is hawthorn: blossom, autumn and winter colours; the scene has a rule for every species', () => {
  const hedge = city.trees!.rules!.find((r) => new RegExp(r.match, 'i').test('Hedge'))!;
  assert.ok(hedge.blossom && hedge.autumn && hedge.winter);
  for (const sp of real.species ?? []) assert.ok(city.trees!.rules!.some((r) => new RegExp(r.match, 'i').test(sp)), `no tree rule for ${sp}`);
  assert.equal(validateCity(city, real).warnings.filter((w) => /tree rule|same on screen/.test(w)).length, 0);
});

test('block paving: Walnut, Maple and Apple Tree Lane from their ends to Mulberry Lane\'s kerb; Mulberry, Butt and Aspen Lane stay tarmac', () => {
  const sc = real as unknown as { pave: Pt[][][]; streets: { name: string; p: Pt[] }[] };
  const lines = (name: string): Pt[][] => sc.streets.filter((s) => s.name === name).map((s) => s.p);
  for (const name of ['Walnut Lane', 'Maple Walk', 'Apple Tree Lane']) {
    for (const p of lines(name)) {
      for (const [a, b] of [[p[0], p[1]], [p[p.length - 1], p[p.length - 2]]]) {   // 6 m in from each end, along the street
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        assert.ok(inAny([a[0] + ((b[0] - a[0]) / d) * 6, a[1] + ((b[1] - a[1]) / d) * 6], sc.pave), `${name}: no paving 6 m in from an end`);
      }
      const mid = p[Math.floor(p.length / 2)];
      assert.ok(inAny(mid, sc.pave), `${name}: its middle is not block paving`);
    }
  }
  for (const name of ['Mulberry Lane', 'Butt Lane', 'Aspen Lane']) for (const p of lines(name)) for (const q of p.slice(0, name === 'Aspen Lane' ? -1 : p.length)) assert.ok(!inAny(q, sc.pave), `${name} must stay tarmac at ${q}`);   // Aspen's last node is the Maple Walk bend, which stays paved
  const [aspen] = lines('Aspen Lane'), bend = aspen[aspen.length - 1];
  assert.ok(inAny(bend, sc.pave), 'Maple Walk keeps its paving round the bend');
});

test('footways only along Mulberry Lane and Butt Lane (both sides); the four spur streets have none, and Mulberry Lane\'s runs on past each junction mouth', () => {
  const sc = real as unknown as { paths: Pt[][][]; streets: { name: string; p: Pt[] }[] };
  const side = (p: Pt[], i: number, o: number): Pt => {   // a point o m to the left of segment i's midpoint (negative: right), mid-footway at 4.4 (Mulberry Lane) or 6 (Butt Lane)
    const [a, b] = [p[i], p[i + 1]], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(a[0] + b[0]) / 2 - ((b[1] - a[1]) / d) * o, (a[1] + b[1]) / 2 + ((b[0] - a[0]) / d) * o];
  };
  const segs = (names: string[]): [Pt[], number][] => sc.streets.filter((s) => names.includes(s.name)).flatMap((s) => s.p.slice(0, -1).map((_, i) => [s.p, i] as [Pt[], number]));
  const main = segs(['Mulberry Lane', 'Butt Lane']).map(([p, i]) => side(p, i, 0));
  for (const [name, w] of [['Mulberry Lane', 4.4], ['Butt Lane', 6]] as const) for (const [p, i] of segs([name])) {
    if (Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) < 20) continue;   // short bends and the roundabout stub
    for (const o of [w, -w]) assert.ok(inAny(side(p, i, o), sc.paths), `no ${name} footway ${o} m off ${p[i]}`);
  }
  for (const [p, i] of segs(['Maple Walk', 'Aspen Lane', 'Apple Tree Lane', 'Walnut Lane'])) {
    if (main.some((m) => Math.hypot(m[0] - p[i][0], m[1] - p[i][1]) < 12)) continue;   // the junction mouth is Mulberry Lane's
    for (const o of [4.4, -4.4]) assert.ok(!inAny(side(p, i, o), sc.paths), `a footway beside a spur street at ${p[i]}`);
  }
});

test('Aspen Lane has no road markings (Butt Lane keeps its centre line); the western hedge is one unbroken run clear of every road', () => {
  const sc = real as unknown as { centerlines: { name: string; p: Pt[] }[]; streets: { name: string; p: Pt[] }[]; hedges: { id: string; p: Pt[] }[]; trees: [number, number, number, string][]; species: string[]; roads: Pt[][][] };
  assert.ok(!sc.centerlines.some((l) => l.name === 'Aspen Lane'), 'Aspen Lane has no centre line');
  assert.ok(sc.centerlines.some((l) => l.name === 'Butt Lane'), 'Butt Lane keeps its centre line');
  const hedge = sc.trees.filter((t) => sc.species[t[2]] === 'Hedge' && t[0] < -75);
  const ys = hedge.map((t) => t[1]).sort((a, b) => a - b);
  assert.ok(ys[0] < -110 && ys[ys.length - 1] > -30, 'the hedge runs from the roundabout green to the south edge');
  const gaps = ys.map((y, i) => (i ? y - ys[i - 1] : 0)).filter((g) => g > 2.6);
  assert.deepEqual(gaps, [], 'the western hedge has no gaps');
  assert.ok(hedge.every((t) => !inAny([t[0], t[1]], sc.roads)), 'a hedge tree stands in the road');
});

test('the plot hugs the estate: every house whole with a margin, the roundabout with a short stub of Butt Lane', () => {
  const sc = real as unknown as { meta: { half: number }; buildings: { ring: Pt[] }[]; streets: { name: string; p: Pt[] }[] };
  const edge = (p: Pt): number => sc.meta.half - Math.max(Math.abs(p[0]), Math.abs(p[1]));
  assert.ok(Math.min(...sc.buildings.flatMap((b) => b.ring.map(edge))) > 4, 'a building is within 4 m of the plot edge');
  const c = sc.streets.find((s) => s.name === 'Mulberry Lane')!.p[0];
  assert.ok(edge(c) >= 15 && edge(c) < 25, `the roundabout is ${edge(c).toFixed(1)} m from the nearest edge`);
});

test('index.html carries the legend as the script draws it (icons, names, counts), and opens on summer', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const rows = [...html.matchAll(/<button class="row" data-f="([^"]*)" aria-label="([^"]*)"><svg[^>]*>(.*?)<\/svg><span class="row-label"><strong>(.*?)<\/strong><\/span><span class="count">(.*?)<\/span>/gs)];
  const legend = city.legend!.slice(0, 4);
  assert.equal(rows.length, legend.length);
  rows.forEach((m, i) => {
    assert.deepEqual([m[1], m[2], m[3], m[4], m[5]], ['f' + i, 'Fly to ' + legend[i].name, LEGEND_ICONS[legend[i].icon!], legend[i].name, legend[i].count ?? ''], `legend row ${i}: run node tools/sync-legend.mjs`);
  });
  assert.match(html, /<button class="chip" data-s="summer" aria-pressed="true">/);
});

test('the compass needle in index.html already points where the first cinematic frame puts it', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const { yaw, pitch } = cameras.iso, t = (yaw * Math.PI) / 180, sp = Math.sin((pitch * Math.PI) / 180), n = real.meta.north ?? [0, 1, 0];
  const deg = (Math.atan2((n[0] * Math.cos(t) + n[1] * Math.sin(t)) * sp, -n[0] * Math.sin(t) + n[1] * Math.cos(t)) * 180) / Math.PI + 90;
  assert.ok(Math.abs(+html.match(/id="needle" transform="rotate\(([-\d.]+) 34 39\)"/)![1] - deg) < 0.01, `needle should be rotate(${deg.toFixed(2)})`);
});
