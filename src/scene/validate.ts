/* Pure checks on the city configuration, ported from the Pocket City kit's scripts/build.py `check_city`, plus a few
   of this project's own rules. No Vite imports, so Node can run it directly (tests/city.test.ts). */
import type { City, SceneData, Season, TreeRule, TreeSpec } from './types.ts';

export interface Validation {
  problems: string[];
  warnings: string[];
}

const REQUIRED = ['name', 'seasons', 'styles'] as const;
const LOOK_KEYS = ['wet', 'snow', 'ice', 'haze', 'wx', 'umbrellas', 'coats', 'cafes', 'boats', 'night', 'petals', 'decor', 'dress', 'grass'];

export function validateCity(city: City, scene: SceneData): Validation {
  const problems: string[] = [];
  const warnings: string[] = [];
  for (const k of REQUIRED) if (!(k in city)) problems.push(`city needs "${k}"`);

  const all: Season[] = [...(city.seasons ?? []), ...(city.occasions ?? [])];
  const ids = new Set<string>();
  for (const s of all) {
    if (!s.id || !s.label) {
      problems.push(`every season/occasion needs id and label: ${JSON.stringify(s)}`);
      continue;
    }
    if (ids.has(s.id)) problems.push(`duplicate season id ${s.id}`);
    ids.add(s.id);
    const n = s.note;
    if (!(n?.text && n.source && n.url)) problems.push(`season "${s.id}" needs a note with text, source and url (only sourced facts go on the card)`);
  }

  const subs = new Set<string>();
  for (const s of city.seasons ?? []) {
    if (!s.sub) continue;
    subs.add(s.id);
    if (!(city.seasons ?? []).some((p) => p.id === s.sub && !p.sub)) problems.push(`sub-season "${s.id}" belongs to "${s.sub}", which is not a season`);
  }
  const months = city.months;
  if (!months || months.length !== 12 || months.some((m) => !ids.has(m))) problems.push('months must list 12 season ids, January first');
  else if (months.some((m) => subs.has(m))) problems.push('months must not contain a sub-season such as snow (winter always starts without snow)');
  if (!city.timezone) problems.push('city needs a timezone (the opening season follows the local month)');

  // Seasons must look different. A season shows through what it changes on screen; leaves only count where trees shed them.
  const trees = city.trees ?? {};
  const rules: TreeRule[] = trees.rules ?? [];
  const shedShare = (species: string): number => {
    const r = rules.find((x) => new RegExp(x.match || '^$', 'i').test(species));
    const base: TreeSpec = { ...(trees.default ?? {}), ...(r ?? {}) };
    const mix: TreeSpec[] = base.mix?.length ? base.mix : [{}];
    const total = mix.reduce((a, m) => a + (m.share ?? 1), 0);
    return mix.filter((m) => !{ ...base, ...m }.evergreen).reduce((a, m) => a + (m.share ?? 1), 0) / total;
  };
  const species = scene.species ?? [];
  const sceneTrees = scene.trees ?? [];
  const shed = sceneTrees.length ? sceneTrees.reduce((a, t) => a + shedShare(species[t[2]] ?? ''), 0) / sceneTrees.length : 0;
  const sheds = shed >= 0.25;
  const look = (x: Season) => JSON.stringify([...LOOK_KEYS.map((k) => x[k]), ...(sheds ? [x.leaves] : [])]);
  const chips = (city.seasons ?? []).filter((s) => s.id);
  chips.forEach((x, i) => {
    for (const y of chips.slice(i + 1))
      if (look(x) === look(y))
        warnings.push(`seasons "${x.id}" and "${y.id}" will look the same on screen` + (sheds ? '' : ` (only ${Math.round(shed * 100)}% of the trees shed their leaves)`));
  });

  for (const r of rules)
    if (species.length && !species.some((sp) => new RegExp(r.match, 'i').test(sp))) warnings.push(`tree rule "${r.match}" matches no species in the scene (typo, or species renamed)`);

  const bids = new Set(scene.buildings.map((b) => b.id));
  for (const bid of Object.keys(city.buildings ?? {})) if (!bids.has(bid)) warnings.push(`buildings: id ${bid} is not in the scene (cut away or a typo)`);

  for (const v of city.views ?? []) {
    if (!v.camera) problems.push(`view "${v.label || v.id}" needs a camera`);
    if (!v.id || !v.label) problems.push(`every view needs id and label: ${JSON.stringify(v)}`);
  }
  const legend = city.legend ?? [];
  for (const l of legend) if (!l.camera) problems.push(`legend "${l.name}" needs a camera`);
  if (legend.length > 4) warnings.push('the page shows at most four legend rows; the rest are ignored');
  const viewIds = (city.views ?? []).map((v) => v.id);
  if (new Set(viewIds).size !== viewIds.length) problems.push('duplicate view id');
  if (viewIds.some((id) => ['cine', 'bird', 'free', 'iso'].includes(id))) problems.push('view ids cine, bird, free and iso are built in');

  for (const n of city.notes ?? []) if (!n.links?.length) warnings.push(`field note "${n.title}" has no source link`);
  return { problems, warnings };
}
