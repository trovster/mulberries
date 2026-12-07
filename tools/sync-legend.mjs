#!/usr/bin/env node
/* Writes the legend rows of index.html (icon, name, count, fly-to label) from src/scene/city.ts and src/scene/legendIcons.ts, so the page
   shows the right legend before any script runs. tests/city.test.ts fails if they drift apart:  node tools/sync-legend.mjs */
import fs from 'node:fs';
import { city } from '../src/scene/city.ts';
import { LEGEND_ICONS } from '../src/scene/legendIcons.ts';

const FILE = new URL('../index.html', import.meta.url);
let html = fs.readFileSync(FILE, 'utf8');
const rows = (city.legend ?? []).slice(0, 4);
let i = 0;
html = html.replace(/<button class="row" data-f="[^"]*" aria-label="[^"]*">(<svg[^>]*>)(.*?)<\/svg><span class="row-label"><strong>.*?<\/strong><\/span><span class="count">.*?<\/span>/gs, (_m, open) => {
  const r = rows[i];
  const icon = LEGEND_ICONS[r.icon || 'buildings'] || LEGEND_ICONS.buildings;
  return `<button class="row" data-f="f${i++}" aria-label="Fly to ${r.name}">${open}${icon}</svg><span class="row-label"><strong>${r.name}</strong></span><span class="count">${r.count ?? ''}</span>`;
});
if (i !== rows.length) throw new Error(`index.html has ${i} legend rows, city.ts ${rows.length}`);
fs.writeFileSync(FILE, html);
console.log('legend rows written:', i);
