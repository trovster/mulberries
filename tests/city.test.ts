import test from 'node:test';
import assert from 'node:assert/strict';
import scene from '../src/scene/scene.json' with { type: 'json' };
import { city } from '../src/scene/city.ts';
import { validateCity } from '../src/scene/validate.ts';
import { streetViews as streetViewsData } from '../src/scene/cameras.ts';
import type { City, SceneData } from '../src/scene/types.ts';

const real = scene as unknown as SceneData;
const stub = { meta: { lat: 0, lon: 0, size: 100, rotation: 0 }, buildings: [{ id: 'w1' }] } as SceneData;
const clone = (): City => structuredClone(city);

test('the shipped city config validates against the shipped scene', () => {
  const { problems } = validateCity(city, real);
  assert.deepEqual(problems, []);
});

test('snow is a sub-season of winter and never in the months table', () => {
  const snow = city.seasons.find((s) => s.sub);
  assert.equal(snow?.sub, 'winter');
  assert.ok(!city.months.includes(snow!.id));
  assert.equal(city.timezone, 'Europe/London');
});

test('UK plates: white front, yellow rear', () => {
  assert.equal(city.vehicles?.frontPlate, '#f2f2ee');
  assert.match(city.vehicles?.plate ?? '', /^#f[0-9a-f]c/i);
});

test('an unsourced season note fails', () => {
  const c = clone();
  c.seasons[0].note = { text: 'Lovely.', source: '', url: '' };
  assert.match(validateCity(c, stub).problems.join('\n'), /season "spring" needs a note/);
  const d = clone();
  delete (d.seasons[1] as Partial<(typeof d.seasons)[number]>).note;
  assert.match(validateCity(d, stub).problems.join('\n'), /season "summer" needs a note/);
});

test('a view or legend row without a camera fails', () => {
  const c = clone();
  c.views = [{ id: 'x', label: 'X' } as never];
  c.legend = [{ name: 'Y' } as never];
  const p = validateCity(c, stub).problems.join('\n');
  assert.match(p, /view "X" needs a camera/);
  assert.match(p, /legend "Y" needs a camera/);
});

test('months must be 12 known ids and may not name snow', () => {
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

test('legend: four rows with cameras; counts match the scene', () => {
  const rows = city.legend!;
  assert.deepEqual(rows.map((r) => r.name), ['Homes', 'Streets', 'Trees and green space', 'Little Beck']);
  assert.ok(rows.every((r) => r.camera && r.icon));
  const sc = real as unknown as { buildings: { dw?: number }[]; streets: unknown[]; trees: unknown[] };
  assert.equal(Number(rows[0].count), sc.buildings.reduce((a, b) => a + (b.dw ?? 0), 0));
  assert.equal(Number(rows[1].count), sc.streets.length);
  assert.equal(Number(rows[2].count), sc.trees.length);
});

test('every season note fits the card: at most 140 characters, with source and url', () => {
  for (const s of city.seasons) {
    assert.ok(s.note.text.length <= 140, `${s.id}: ${s.note.text.length} chars`);
    assert.match(s.note.url, /^https:\/\//);
  }
});

test('the hedge is hawthorn: blossom, autumn and winter colours; the scene has a rule for every species', () => {
  const hedge = city.trees!.rules!.find((r) => new RegExp(r.match, 'i').test('Hedge'))!;
  assert.ok(hedge.blossom && hedge.autumn && hedge.winter);
  for (const sp of real.species ?? []) assert.ok(city.trees!.rules!.some((r) => new RegExp(r.match, 'i').test(sp)), `no tree rule for ${sp}`);
  assert.equal(validateCity(city, real).warnings.filter((w) => /tree rule|same on screen/.test(w)).length, 0);
});
