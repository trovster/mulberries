/* The Mulberries Pocket City page: a typed port of the Pocket City kit's page.js (assets/page.js, April Zhu; see
   vendor/pocket-city/NOTICE.md). Everything about the place comes from src/scene/city.ts; the drawing itself runs in
   workers assembled by src/engine/source.ts. Behaviour changes from the kit are marked "Changed:". */
import './style.css';
import type { Camera, City, SceneData } from './scene/types.ts';
import { northYaw } from './scene/cameras.ts';
import { composeSeason } from './scene/seasonKey.ts';
import { positionAt } from './scene/journeys.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const q = <T extends HTMLElement = HTMLElement>(sel: string): T => document.querySelector(sel) as T;

/** Changed: if the scene or configuration cannot be loaded, say so instead of leaving a blank page. */
function fail(message: string, error?: unknown): void {
  if (error) console.error(error);
  const el = $('loading');
  el.hidden = false;
  el.textContent = message;
  $('status').classList.add('paused');
  $('status').lastElementChild!.textContent = 'Not running';
}

type Source = typeof import('./engine/source.ts');

async function boot(): Promise<void> {
  try {
    const [d, c, source] = await Promise.all([import('./scene/data.ts'), import('./scene/city.ts'), import('./engine/source.ts')]);
    if (!d.SCENE?.meta || !Array.isArray(d.SCENE.buildings) || !c.city?.seasons?.length) throw new Error('scene or city configuration is incomplete');
    start(d.SCENE, c.city, source);
  } catch (e) {
    fail('The estate data could not be loaded. Check your connection and reload to try again.', e);
  }
}

interface Frame {
  bitmap: ImageBitmap;
  angle: number;
  scale: number;
  /** The outline of the house whose lights a click toggles, in canvas CSS pixels (null when the engine has none). */
  home?: [number, number][] | null;
  /** The outline of the owner's car while it is parked and in view, in canvas CSS pixels: a click sends it off on a journey. */
  car?: [number, number][] | null;
  /** Distance toward the viewer of the home's and the car's centres: where both outlines are under a click, the nearer wins. */
  homeDepth?: number | null;
  carDepth?: number | null;
  /** Road names and plot numbers to draw over the picture, in canvas CSS pixels (src/engine/journeys.js labelsOut). */
  labels?: MapLabel[];
  seq: number;
  generation?: number;
  error?: string;
  ready?: boolean;
}
interface MapLabel {
  kind: 'road' | 'plot';
  text: string;
  x: number;
  y: number;
  /** Degrees; roads follow their line, plots are level. */
  a: number;
}
interface Slot {
  worker: Worker;
  busy: boolean;
}
interface RenderRequest {
  width: number;
  height: number;
  dpr: number;
  camera: Camera;
  frontage: boolean;
  entrance: boolean;
  time: number;
  wobble: number;
  finish: string;
  season: string;
  /** The lights house is lit. Not part of `season`, which keys the workers' drawing cache (src/engine/sky.js). */
  lights: boolean;
  /** Which labels the legend has ticked (road names, plots). */
  labels: { road: boolean; plot: boolean; type: boolean };
  /** Simulation time at which the owner's car was clicked (null: not yet), so every worker draws the same journey. */
  depart: number | null;
  seq: number;
  generation: number;
}
type Renderer = (m: RenderRequest) => Omit<Frame, 'seq'>;
type CamKey = keyof Camera;

function start(SCENE: SceneData, CITY: City, { workerSource, engineSource, profileSource }: Source): void {
  const META = SCENE.meta;
  const canvas = $<HTMLCanvasElement>('fig');
  const stage = $('stage');
  const phoneProfile = () => innerWidth <= 760 || (matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) <= 760);
  let phone = phoneProfile();
  const motionQuery = matchMedia('(prefers-reduced-motion:reduce)');
  let smallerMotion = motionQuery.matches;
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const link = (label: string, url?: string) => (url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(label) + '</a>' : esc(label));

  /* ---------- the place ---------- */
  // The page title is static (index.html), so crawlers and link previews see it.
  const size = Math.round(META.size);
  const half = META.half ?? size / 2;
  $('wordmark').textContent = CITY.name;
  q('.stamp-line').textContent = CITY.region || '';
  const hint = {
    phone: 'Drag to turn · Pinch to zoom · Two fingers to pan',
    desktop: 'Drag to turn · ⌘ or right-drag to pan · Scroll to zoom',
    label: 'Drag or use the arrow keys to turn, command-drag or right-drag to pan, plus and minus to zoom, R to start or stop rotating, and Home to reset.',
  };
  canvas.setAttribute('aria-label', 'Interactive diorama of ' + CITY.name + '. ' + hint.label);

  /* ---------- seasons (and occasions, if a config ever has them) ---------- */
  const SEASONS = CITY.seasons || [];
  const OCCASIONS = CITY.occasions || [];
  const known = new Set(SEASONS.concat(OCCASIONS).map((s) => s.id));
  const icons: Record<string, string> = {};
  document.querySelectorAll<HTMLElement>('#chips [data-s]').forEach((b) => {
    const svg = b.querySelector('svg');
    if (svg) icons[b.dataset.s!] = svg.outerHTML;
  });
  icons.snow = icons.winter;
  icons.rain = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 14.5a4.2 4.2 0 0 1-.6-8.3A5.8 5.8 0 0 1 17.6 7.2 3.7 3.7 0 0 1 17 14.5Z" fill="#d3dfe4"/><path d="m8 17.5-1 3m5-3-1 3m5-3-1 3"/></svg>';
  const chipSeasons = SEASONS.filter((s) => !s.sub);
  const subSeasons = SEASONS.filter((s) => s.sub); // Rain (autumn), Snow (winter): one toggle each, shown only in the parent season
  q('.season-box .subhead').textContent = CITY.seasonLabel || 'Season';
  $('chips').setAttribute('aria-label', CITY.seasonLabel || 'Season');
  $('chips').replaceChildren(
    ...chipSeasons.map((s) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.dataset.s = s.id;
      b.innerHTML = (icons[(s.icon as string) || s.id] || '') + ' ' + esc(s.label);
      return b;
    }),
  );
  if (chipSeasons.length % 2 && $('chips').lastElementChild) ($('chips').lastElementChild as HTMLElement).style.gridColumn = '1 / -1'; // an odd last season fills its row
  // Changed: the "Special scenes" menu is only in the page when occasions are configured (index.html omits it).
  const eventSelect = document.getElementById('event') as HTMLSelectElement | null;
  if (eventSelect) {
    eventSelect.replaceChildren(new Option(CITY.occasionLabel || 'Special scenes', ''), ...OCCASIONS.map((o) => new Option(o.label, o.id)));
    eventSelect.parentElement!.hidden = !OCCASIONS.length;
    eventSelect.onchange = () => selectSeason(eventSelect.value || ordinary);
  }
  $('events').prepend(
    ...subSeasons.map((s) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.dataset.sub = s.id;
      b.innerHTML = (icons[s.id] || '') + ' ' + esc(s.label);
      b.onclick = () => selectSeason(season === s.id ? s.sub! : s.id);
      return b;
    }),
  );
  const tz = CITY.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const localMonth = Number(new Intl.DateTimeFormat('en', { timeZone: tz, month: 'numeric' }).format(new Date()));
  const months = CITY.months && CITY.months.length === 12 ? CITY.months : Array(12).fill(chipSeasons[0].id);
  // The opening season follows the local month. Rain and snow are sub-seasons, never in `months`, so autumn and winter open dry.
  let season: string = months[localMonth - 1];
  let ordinary = season;
  let night = false; // independent of the season; combines with rain and snow
  let homeLights = false; // one house's lights, toggled by clicking it
  const labelOn = { road: false, plot: false, type: false }; // the legend's Road name, Plot number and Plot type checkboxes (the last two exclude each other)
  let depart: number | null = null; // simulation time at which the owner's car was clicked and drove off (src/engine/journeys.js)
  let playing = !smallerMotion;
  let rotating = false; // never starts by itself, reduced motion or not
  let time = 0;
  let view = 'cine';
  const wobble = 0;
  const finish = 'wash'; // one look for every city: the Colour wash finish, drawn precisely

  /* ---------- cameras and views ---------- */
  // Fits the whole plate: Cinematic is a diamond (a square seen corner-on is size x sqrt(2) x sqrt(1.5) wide in the kit's units), plus a margin.
  const autoZoom = +(302 / (size * 1.88)).toFixed(3);
  const iso: Camera = { yaw: 135, pitch: 33, zoom: autoZoom, x: 0, y: 0, z: 4, ...(CITY.cameras?.iso ?? {}) };
  const maxZoom = iso.zoom * 10;
  const minZoom = iso.zoom * 0.55;
  const cameras: Record<string, Camera> = { iso, cine: iso, bird: { ...iso, yaw: -90, pitch: 73, zoom: iso.zoom * 0.85, ...(CITY.cameras?.bird ?? {}) } };
  const focusCameras: Record<string, Camera> = {};
  const viewList: [string, string][] = [['cine', 'Cinematic']]; // Cinematic opens the page: a fixed whole-plate camera
  for (const v of CITY.views || []) {
    cameras[v.id] = { ...iso, ...v.camera };
    viewList.push([v.id, v.label]);
  }
  viewList.push(['bird', 'Bird’s-eye'], ['free', 'Free view']);
  const viewSelect = $<HTMLSelectElement>('view');
  viewSelect.replaceChildren(...viewList.map(([id, label]) => new Option(label, id)));
  (viewSelect.lastElementChild as HTMLElement).hidden = true;

  /* ---------- legend ---------- */
  const LEGEND_ICONS: Record<string, string> = {
    buildings: '<g stroke-width="1.25"><path d="M22 18.1 29 7.8l5.4 7.6v21l-12.4-2Z" fill="#e9b56f" stroke="#906843"/><path d="m29 7.8 5.1-1.1 6.5 6.4-6.2 2.3Z" fill="#807d87" stroke="#555764"/><path d="m34.4 15.4 6.2-2.3v21l-6.2 2.3Z" fill="#c98b58" stroke="#906843"/><path d="m6.5 37.3 14.8 3.2v-24l-2.6-.6v-3l-2.3-.5V9.6L13.6 9v2.7l-2.6-.6v2.8l-2.4-.5v2.8l-2.1-.4Z" fill="#e18972" stroke="#985a4a"/><path d="m21.3 16.5 6.3-2.6-7.1-7.3L16.4 9.6v2.8l2.3.5v3Z" fill="#996b63" stroke="#785954"/><path d="m21.3 40.5 6.3-3V13.9l-6.3 2.6Z" fill="#bb7362" stroke="#985a4a"/></g><path d="m9.4 19.7 2.6.5v3.5l-2.6-.6Zm5.9 1.3 2.7.5V25l-2.7-.6Zm-5.9 5.3 2.6.5v3.6l-2.6-.6Z" fill="#f9e4b8"/><path d="m15.2 39.1 3 .7v-8.3l-3-.7Z" fill="#5c6460"/><path d="m29.8 19.1.1 3.7m-.1 3.5.1 3.7" stroke="#fff0c8" stroke-width="2.2"/><path d="m5.6 38 15.8 3.3 6.5-3.3" stroke="#806b59" stroke-width="1.3"/>',
    trees: '<path d="m11.2 39.2 10.3-3.3 12.7 3.5-10.2 4Z" fill="#d9d7b3"/><path d="m20.3 27.6 4.8.2-.5 10.4 2.1 1.5-4.3.7-2.8-.7 1.4-1.4Z" fill="#aa7961" stroke="#755748" stroke-width="1.15"/><path d="M10.7 25.4c-3.5-1.3-3.7-6.1.1-8.3-.8-3.7 2.3-7 6-6.7 1.1-4.1 6-5.8 9.9-3.4 3.6-1 7.1 1.8 7.4 5.1 3.2 1.1 4.8 4.4 3.9 7.3 3.5 4.2.4 9.6-4 9.6-2 3.5-6.2 4.8-9.9 2.9-4.8 2.3-9.1.2-9.8-2.7-2.2-.4-3.4-1.7-3.6-3.8Z" fill="#8ca879" stroke="#5b765a" stroke-width="1.3"/><path d="M10.8 21.6c-1.2-2.3.7-4.9 3.1-5.3-.3-2.8 2.1-4.7 4.8-4.4 1.7-3.1 5.2-3.8 7.5-2.1 2.6-.5 4.9 1.1 5.3 3.3-1.8-.2-3.6 1.3-3.9 3.3-3.7-1.1-6.4.9-6.7 3.6-2.2-.1-4 1.2-4.2 3.4-2.1-1.5-3.8-1.7-5.9-1.8Z" fill="#c1ce91"/><path d="m14.2 16.6 2.4-1.2m7.5-3.4 2.6 1m-3.1 11.5 2.4-1.5m5.2-3.5 2.3 1" stroke="#6d885d" stroke-width="1.1" opacity=".8"/>',
    streets: '<path d="m5 31.5 17-11.5 22 6-16 13Z" fill="#aaa59d" stroke="#6f6964" stroke-width="1.25"/><path d="m5 31.5 23 7.5v3.2l-23-7.2Z" fill="#8b8681" stroke="#6f6964" stroke-width="1.15"/><path d="m28 39 16-13v3.2l-16 13Z" fill="#78736e" stroke="#6f6964" stroke-width="1.15"/><path d="m15 26.4 19 6" stroke="#fff0c8" stroke-width="1.6" stroke-dasharray="3.4 2.6"/><path d="m39.5 25.6 .2-13.2" stroke="#6b6a72" stroke-width="1.6"/><path d="m36.8 12.2 5.4-.6.4 2.6-5.4.6Z" fill="#f6dfad" stroke="#907959" stroke-width="1.1"/>',
    landmark: '<path d="m13 39 1-15 5-3 4-17 4 17 5 3 1 15-10 3Z" fill="#f5e9d3" stroke="#998d83"/>',
    water: '<path d="m4 30 18-10 22 6.4-18 11.6Z" fill="#b9d3a0" stroke="#5b765a" stroke-width="1.2"/><path d="m10 29c5-3 8 1.4 12 .3s7-3.4 12-1.4l2.6 1.4-4.6 3c-3.4-1.6-6.2-.2-9.6 1.4-4.4 2-7.4-1.2-11.4 0Z" fill="#a7cecb" stroke="#6e9fac" stroke-width="1.3"/><path d="m16 30.4 3.4-.6m7 .4 3.4-1.2" stroke="#e8f3f0" stroke-width="1.2"/>',
    shops: '<path d="M9 20h30v20H9Z" fill="#efe3cd" stroke="#8b7f74"/><path d="M7 14h34l-3 7H10Z" fill="#b5735f" stroke="#8b5a4c"/><path d="M14 27h8v13h-8Z" fill="#8fb0ad"/>',
  };
  const legend = (CITY.legend || []).slice(0, 4);
  const rows = [...document.querySelectorAll<HTMLElement>('[data-f]')];
  rows.forEach((b, i) => {
    const it = legend[i];
    if (!it) {
      b.hidden = true;
      return;
    }
    b.dataset.f = 'f' + i;
    b.setAttribute('aria-label', 'Fly to ' + it.name);
    b.querySelector('strong')!.textContent = it.name;
    const count = b.querySelector<HTMLElement>('.count');
    if (count) count.textContent = it.count ?? '';
    b.querySelector('svg')!.innerHTML = LEGEND_ICONS[it.icon || 'buildings'] || LEGEND_ICONS.buildings;
    focusCameras['f' + i] = { ...iso, ...it.camera };
  });
  if (!legend.length) q('.field-key').hidden = true;

  /* ---------- notes (with every credit: the page has no footer) ---------- */
  const osm = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>';
  const notes = (CITY.notes || []).map((n) => '<dt>' + esc(n.title) + '</dt><dd>' + esc(n.text) + (n.links?.length ? ' ' + n.links.map((l) => link(l.label, l.url)).join(' · ') : '') + '</dd>').join('');
  q('.dialog-body').innerHTML =
    '<dl class="source-list">' +
    notes +
    '<dt>Map data</dt><dd>Footprints, streets, trees and the beck come from the ' +
    esc(META.osm_base ? META.osm_base.slice(0, 10) : '') +
    ' OpenStreetMap extract, with local corrections and additions. The ' +
    size +
    ' m square is turned ' +
    Math.round(META.rotation) +
    '° to follow the streets. Unmapped heights, façades, colours, street furniture, trips and weather are illustrative. ' +
    osm +
    ' · ODbL</dd>' +
    '<dt>Credits</dt><dd>' +
    [osm + ' (ODbL)', ...(CITY.credits ?? []).map((c) => link(c.label, c.url)), 'drawing kit by April Zhu, which builds on Tolga Cohce’s iso-figure'].join(' · ') +
    '</dd></dl>';

  /* ---------- interaction (the same as the Pocket City atlas) ---------- */
  let camera: Camera = { ...iso };
  let goal: Camera = { ...iso };
  let focus: string | null = null;
  let revision = 0;
  const redraw = () => void revision++;
  const markFocus = () => document.querySelectorAll<HTMLElement>('[data-f]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === focus)));
  function setView(name: string): void {
    view = name;
    focus = null;
    markFocus();
    viewSelect.value = name;
    markViews();
    if (cameras[name]) goal = { ...cameras[name] };
    $('viewName').textContent = name === 'free' ? 'Free view' : viewSelect.selectedOptions[0].text;
    redraw();
  }
  const freeView = () => {
    if (view !== 'free') setView('free');
  };
  function zoomBy(factor: number): void {
    freeView();
    goal.zoom = Math.max(minZoom, Math.min(maxZoom, goal.zoom * factor));
    redraw();
  }
  const ICON_PAUSE = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 5v14M16 5v14" stroke-width="3.3"/></svg>';
  const ICON_PLAY = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="m7 4 12 8-12 8Z" fill="currentColor" stroke="none"/></svg>';
  function setPlay(on: boolean): void {
    playing = on;
    const play = $('play');
    play.innerHTML = on ? ICON_PAUSE : ICON_PLAY;
    play.title = on ? 'Pause simulation' : 'Play simulation';
    play.setAttribute('aria-label', play.title);
    $('status').classList.toggle('paused', !on);
    $('status').lastElementChild!.textContent = on ? 'Simulation live' : 'Simulation paused';
    redraw();
  }
  $('play').onclick = () => setPlay(!playing);
  viewSelect.onchange = () => setView(viewSelect.value);
  // Changed: if the preference turns on while the page is open, pause (the kit only read it once).
  motionQuery.addEventListener('change', (e) => {
    smallerMotion = e.matches;
    if (smallerMotion) setPlay(false);
  });
  function buildViews(): void {
    $('views').replaceChildren(
      ...[...viewSelect.options]
        .filter((o) => !o.hidden)
        .map((o) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'vbtn';
          b.textContent = o.text;
          b.dataset.v = o.value;
          b.setAttribute('aria-pressed', String(o.value === view));
          b.onclick = () => setView(o.value);
          return b;
        }),
    );
  }
  function markViews(): void {
    const bar = $('views');
    let on: HTMLElement | null = null;
    bar.querySelectorAll<HTMLElement>('.vbtn').forEach((b) => {
      const p = b.dataset.v === view;
      b.setAttribute('aria-pressed', String(p));
      if (p) on = b;
    });
    if (on && bar.scrollWidth > bar.clientWidth) {
      const el = on as HTMLElement;
      const l = el.offsetLeft - 8;
      const r = el.offsetLeft + el.offsetWidth + 8;
      if (l < bar.scrollLeft) bar.scrollLeft = l;
      else if (r > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = r - bar.clientWidth;
    }
  }
  buildViews();
  viewSelect.value = view;
  $('viewName').textContent = 'Cinematic';
  function viewFades(): void {
    const b = $('views');
    const m = b.scrollWidth - b.clientWidth;
    b.classList.toggle('more-l', b.scrollLeft > 2);
    b.classList.toggle('more-r', m > 2 && b.scrollLeft < m - 2);
  }
  $('views').addEventListener('scroll', viewFades, { passive: true });
  addEventListener('resize', viewFades);
  viewFades();
  $('zIn').onclick = () => zoomBy(1.25);
  $('zOut').onclick = () => zoomBy(0.8);
  function toggleLegend(open: boolean): void {
    $('keyToggle').setAttribute('aria-expanded', String(open));
    $('keyBody').hidden = !open;
  }
  toggleLegend(!phone);
  $('keyToggle').onclick = () => toggleLegend(!!$('keyBody').hidden);
  // Road names and plot numbers: the workers return the text and its place; the page draws it over the picture.
  const labelLayer = $('mapLabels');
  function showLabels(list: MapLabel[]): void {
    labelLayer.replaceChildren(
      ...list.map((l) => {
        const s = document.createElement('span');
        s.className = 'map-label ' + l.kind;
        s.textContent = l.text;
        s.style.left = l.x + 'px';
        s.style.top = l.y + 'px';
        s.style.setProperty('--a', l.a + 'deg');
        return s;
      }),
    );
  }
  for (const [id, key] of [['labelRoads', 'road'], ['labelPlots', 'plot'], ['labelTypes', 'type']] as const) {
    $<HTMLInputElement>(id).onchange = (e) => {
      labelOn[key] = (e.target as HTMLInputElement).checked;
      if (labelOn[key] && key !== 'road') {
        const other = key === 'plot' ? 'type' : 'plot';
        labelOn[other] = false;
        $<HTMLInputElement>(other === 'plot' ? 'labelPlots' : 'labelTypes').checked = false;
      }
      restyle();
    };
  }
  document.querySelectorAll<HTMLElement>('[data-f]').forEach(
    (b) =>
      (b.onclick = () => {
        if (focus === b.dataset.f) {
          setView('cine');
          return;
        }
        setView('free');
        focus = b.dataset.f!;
        goal = { ...focusCameras[focus] };
        markFocus();
        $('viewName').textContent = b.querySelector('strong')!.textContent;
        if (phone) toggleLegend(false);
      }),
  );
  // Rain and snow are sub-seasons: leaving the parent season switches them off, and each button only shows in its parent.
  function selectSeason(s: string): void {
    if (!known.has(s)) s = chipSeasons[0].id;
    if (months.includes(s)) ordinary = s;
    const change = s !== season;
    season = s;
    if (change) {
      time = 0;
      depart = null;
      generation++;
    }
    const parent = SEASONS.find((x) => x.id === s)?.sub ?? s;
    document.querySelectorAll<HTMLElement>('[data-s]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.s === parent)));
    if (eventSelect) {
      eventSelect.value = OCCASIONS.some((o) => o.id === s) ? s : '';
      eventSelect.parentElement!.classList.toggle('on', !!eventSelect.value);
    }
    document.querySelectorAll<HTMLElement>('[data-sub]').forEach((b) => {
      b.hidden = SEASONS.find((x) => x.id === b.dataset.sub)!.sub !== parent;
      b.setAttribute('aria-pressed', String(b.dataset.sub === s));
    });
    redraw();
  }
  $('chips').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-s]');
    if (b) selectSeason(b.dataset.s!);
  };
  // Day and night, and one house's lights, change the picture but not the season: the workers get them in the season string (src/engine/sky.js).
  function restyle(): void {
    generation++;
    $('daynight').querySelectorAll<HTMLElement>('[data-n]').forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.n === '1') === night)));
    redraw();
  }
  function setNight(on: boolean): void {
    night = on;
    restyle();
  }
  function setHomeLights(on: boolean): void {
    homeLights = on;
    restyle();
  }
  /** The owner's car (on the lit house's drive) is parked now: before the click, or once its journey is over. */
  const carParked = (): boolean => {
    const o = CITY.journeys?.owner;
    return !!o && positionAt(depart === null ? o : { ...o, start: depart }, time, CITY.journeys!.bound).state === 'parked';
  };
  /** Send the owner's car off: it leaves its drive now, makes its journey out of the estate and comes back to park again. Starts the simulation if it is paused. */
  function driveHomeCar(): boolean {
    if (!carParked()) return false;
    depart = time;
    generation++; // frames drawn before the click still show the car parked
    if (!playing) setPlay(true);
    redraw();
    return true;
  }
  $('daynight').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-n]');
    if (b) setNight(b.dataset.n === '1');
  };
  $<HTMLDialogElement>('notes').onclick = (e) => {
    const d = $<HTMLDialogElement>('notes');
    if (e.target === d) {
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
    }
  };
  $('notesBtn').onclick = () => $<HTMLDialogElement>('notes').showModal();
  $('closeNotes').onclick = () => $<HTMLDialogElement>('notes').close();
  const hintText = () => (phone ? hint.phone : hint.desktop);
  $('hint').textContent = hintText();

  // Rotate is its own switch, off by default and never started by the page: it turns the camera slowly in whatever view is active.
  const ROTATE_DEG_PER_S = 5;
  const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
  function setRotate(on: boolean): void {
    rotating = on;
    $('rotate').setAttribute('aria-pressed', String(on));
    redraw();
  }
  $('rotate').onclick = () => setRotate(!rotating);
  // The compass faces north: the yaw at which painter.js's needle reads 0 (true north straight up the screen).
  const NORTH_YAW = northYaw(META.north ?? [0, 1, 0]);
  $('compass').onclick = () => {
    freeView();
    goal.yaw += wrap180(NORTH_YAW - goal.yaw);
    redraw();
  };
  /* Pan: move the look-at point so the ground follows the pointer (dx, dy in CSS pixels). A metre is `ppm` pixels across the screen (painter.js:
     pixelsPerUnit x CAM_K); the camera's right is (-sin yaw, cos yaw) on the ground, and a metre along its ground-down direction (cos yaw, sin yaw)
     is only sin(pitch) as tall on screen (foreshortening). Clamped to the plot. */
  const clampPlot = (v: number) => Math.max(-half, Math.min(half, v));
  function panBy(dx: number, dy: number): void {
    if (!dx && !dy) return;
    freeView();
    const ppm = Math.min(W / 302, H / 202) * camera.zoom * Math.sqrt(1.5);
    const t = (camera.yaw * Math.PI) / 180;
    const [sin, cos] = [Math.sin(t), Math.cos(t)];
    const a = -dx / ppm;
    const b = -dy / (ppm * Math.sin((Math.max(6, Math.min(78, camera.pitch)) * Math.PI) / 180));
    goal.x = clampPlot(goal.x - a * sin + b * cos);
    goal.y = clampPlot(goal.y + a * cos + b * sin);
    redraw();
  }

  interface Baseline {
    x: number;
    y: number;
    yaw: number;
    pitch: number;
    zoom: number;
    dist: number;
  }
  const touches = new Map<number, { x: number; y: number }>();
  let baseline: Baseline | null = null;
  function resetTouch(): void {
    const p = [...touches.values()];
    baseline = p.length ? { x: p[0].x, y: p[0].y, yaw: goal.yaw, pitch: goal.pitch, zoom: goal.zoom, dist: p[1] ? Math.max(1, Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)) : 0 } : null;
  }
  // Like three.js OrbitControls (the office site): drag turns; Shift, Command or Ctrl + drag, or a right-drag, pans; two fingers pan while pinching zooms.
  let panning = false;
  let down: { x: number; y: number } | null = null; // a plain left press that may turn out to be a click
  const mid = (p: { x: number; y: number }[]) => ({ x: (p[0].x + p[p.length - 1].x) / 2, y: (p[0].y + p[p.length - 1].y) / 2 });
  const inside = (poly: [number, number][], x: number, y: number) => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  };
  const overPoly = (poly: [number, number][] | null, e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return !!poly && inside(poly, e.clientX - r.left, e.clientY - r.top);
  };
  const overHome = (e: PointerEvent) => overPoly(homePoly, e);
  // the car hidden behind the house is not a target there: where both outlines are under the pointer, the nearer one wins
  const overCar = (e: PointerEvent) => overPoly(carPoly, e) && !(overPoly(homePoly, e) && homeDepth > carDepth);
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointerdown = (e) => {
    if (e.button !== 0 && e.button !== 2) return;
    canvas.setPointerCapture(e.pointerId);
    const modifier = e.shiftKey || e.metaKey || e.ctrlKey;
    panning = e.button === 2 || modifier;
    down = e.button === 0 && !modifier && touches.size === 0 ? { x: e.clientX, y: e.clientY } : null;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    resetTouch();
  };
  canvas.onpointermove = (e) => {
    const before = touches.get(e.pointerId);
    if (!before || !baseline) {
      canvas.style.cursor = e.pointerType === 'mouse' && (overCar(e) || overHome(e)) ? 'pointer' : '';
      return;
    }
    const was = mid([...touches.values()]);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...touches.values()];
    const b = baseline;
    if (p.length === 2) {
      freeView();
      goal.zoom = Math.max(minZoom, Math.min(maxZoom, (b.zoom * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)) / b.dist));
      const now = mid(p);
      panBy(now.x - was.x, now.y - was.y);
    } else if (p.length === 1 && panning) {
      panBy(e.clientX - before.x, e.clientY - before.y);
    } else if (p.length === 1 && Math.hypot(p[0].x - b.x, p[0].y - b.y) > 2) {
      freeView();
      goal.yaw = b.yaw - (p[0].x - b.x) * 0.36;
      goal.pitch = Math.max(12, Math.min(74, b.pitch + (p[0].y - b.y) * 0.22));
    }
    redraw();
  };
  const release = (e: PointerEvent) => {
    touches.delete(e.pointerId);
    resetTouch();
  };
  canvas.onpointerup = (e) => {
    // A press and release within 4 px, no modifier, no pan or pinch: a click. On the owner's car it drives away; inside the home's outline it toggles that home's lights (where they overlap, the nearer one wins).
    if (down && touches.size === 1 && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 4) {
      if (overCar(e)) driveHomeCar();
      else if (overHome(e)) setHomeLights(!homeLights);
    }
    down = null;
    release(e);
  };
  canvas.onlostpointercapture = canvas.onpointercancel = (e) => {
    down = null;
    release(e);
  };
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      zoomBy(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * (e.deltaMode === 1 ? 16 : 1))) * 0.0018));
    },
    { passive: false },
  );
  for (const evt of ['gesturestart', 'gesturechange']) canvas.addEventListener(evt, (e) => e.preventDefault(), { passive: false });
  canvas.ondblclick = () => setView('cine');
  // Changed: the shortcuts also work when nothing is focused (the page body), not only when the drawing has focus.
  const shortcut = (e: KeyboardEvent) => {
    const key = e.key;
    if (!['+', '=', '-', 'Home', ' ', 'r', 'R', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(key)) return;
    if ((key === 'r' || key === 'R') && (e.ctrlKey || e.metaKey || e.altKey)) return; // leave the browser's reload alone
    e.preventDefault();
    if (key === 'r' || key === 'R') setRotate(!rotating);
    else if (key === 'Home') setView('cine');
    else if (key === ' ') setPlay(!playing);
    else if (['+', '=', '-'].includes(key)) zoomBy(key === '-' ? 0.8 : 1.25);
    else {
      freeView();
      goal.yaw += key === 'ArrowRight' ? -10 : key === 'ArrowLeft' ? 10 : 0;
      goal.pitch = Math.max(12, Math.min(74, goal.pitch + (key === 'ArrowDown' ? 5 : key === 'ArrowUp' ? -5 : 0)));
      redraw();
    }
  };
  canvas.onkeydown = shortcut;
  document.addEventListener('keydown', (e) => {
    if (e.target === document.body && !e.ctrlKey && !e.metaKey && !e.altKey) shortcut(e);
  });

  /* At most two frames are in flight. A stale season or resized bitmap is discarded immediately. */
  let extraWorker: (() => void) | null = null;
  let workers: Slot[] = [];
  let generation = 0;
  let seq = 0;
  let shown = 0;
  let lastKey = '';
  let lastRequest = -Infinity;
  let lastTime = 0;
  let homePoly: [number, number][] | null = null; // the displayed frame's clickable home
  let carPoly: [number, number][] | null = null; // and the owner's parked car
  let homeDepth = -Infinity, carDepth = -Infinity;
  let mainRenderer: Renderer | null = null;
  let attemptedFallback = false;
  const screenCtx = canvas.getContext('2d', { alpha: true })!;
  function display(frame: Frame, g: number | undefined): void {
    if (frame.seq <= shown || g !== generation) {
      frame.bitmap.close?.();
      return;
    }
    shown = frame.seq;
    homePoly = frame.home ?? null;
    carPoly = frame.car ?? null;
    showLabels(frame.labels ?? []);
    homeDepth = frame.homeDepth ?? -Infinity;
    carDepth = frame.carDepth ?? -Infinity;
    const img = frame.bitmap;
    if (extraWorker) setTimeout(() => extraWorker && extraWorker(), 1500);
    if (canvas.width !== img.width || canvas.height !== img.height) {
      canvas.width = img.width;
      canvas.height = img.height;
    }
    screenCtx.clearRect(0, 0, canvas.width, canvas.height);
    screenCtx.drawImage(img, 0, 0);
    img.close?.();
    $('loading').hidden = true;
    $('needle').setAttribute('transform', 'rotate(' + frame.angle + ' 34 39)');
    $('scaleLine').style.width = frame.scale + 'px';
  }
  function fallback(reason: unknown): void {
    for (const slot of workers) slot.worker.terminate();
    workers = [];
    if (attemptedFallback) return;
    attemptedFallback = true;
    console.warn(reason);
    try {
      mainRenderer = new Function(profileSource(phone) + engineSource(SCENE, CITY) + '\nreturn renderWithHome;')() as Renderer;
      lastKey = '';
      redraw();
    } catch (e) {
      fail('The drawing could not start. Reload to try again.', [reason, e]);
    }
  }
  function startWorkers(): void {
    try {
      const url = URL.createObjectURL(new Blob([workerSource(SCENE, CITY, phone)], { type: 'text/javascript' }));
      const pool = workers;
      const make = () => {
        const worker = new Worker(url);
        const slot: Slot = { worker, busy: true };
        pool.push(slot);
        worker.onmessage = ({ data: d }: MessageEvent<Frame>) => {
          if (d.error) {
            fallback(d.error);
            return;
          }
          slot.busy = false;
          if (!d.ready) display(d, d.generation);
        };
        worker.onerror = (e) => fallback(e.message);
      };
      make();
      make();
      // More drawing threads on bigger machines: a turning camera redraws everything, and frames are independent.
      // 6 cores: 3 threads, 8: 4, 10 or more: 5. They start one at a time, 1.5 s apart, after the first picture is up.
      const cores = navigator.hardwareConcurrency || 2;
      let extra = phone ? 0 : cores >= 10 ? 3 : cores >= 8 ? 2 : cores >= 6 ? 1 : 0;
      let starting = false;
      if (extra)
        extraWorker = () => {
          if (starting || workers !== pool) return;
          starting = true;
          make();
          extra--;
          setTimeout(() => {
            starting = false;
            if (extra <= 0) {
              extraWorker = null;
              URL.revokeObjectURL(url);
            }
          }, 1500);
        };
      else URL.revokeObjectURL(url);
    } catch (e) {
      fallback(e);
    }
  }
  startWorkers();
  let W = 0;
  let H = 0;
  function resize(): void {
    W = stage.clientWidth;
    H = stage.clientHeight;
    generation++;
    const next = phoneProfile();
    if (phone !== next) {
      phone = next;
      for (const slot of workers) slot.worker.terminate();
      workers = [];
      mainRenderer = null;
      attemptedFallback = false;
      lastKey = '';
      time = 0;
      depart = null;
      toggleLegend(!phone);
      $('hint').textContent = hintText();
      startWorkers();
    }
    redraw();
  }
  new ResizeObserver(resize).observe(stage);
  resize();

  const frameKey = () => [revision, playing ? time : 0, ...Object.values(camera).map((v) => v.toFixed(4))].join('|');
  function tick(now: number): void {
    requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - (lastTime || now)) / 1000);
    lastTime = now;
    if (document.hidden || !W || !H) return;
    if (playing) time += dt;
    if (rotating && !touches.size) goal.yaw += ROTATE_DEG_PER_S * dt;
    const smooth = smallerMotion ? 1 : 1 - Math.exp(-dt * (touches.size ? 19 : 6.5)); // reduced motion: camera moves jump
    for (const k of Object.keys(camera) as CamKey[]) {
      let delta = goal[k] - camera[k];
      if (k === 'yaw') delta = wrap180(delta);
      camera[k] = Math.abs(delta) < 0.001 ? goal[k] : camera[k] + delta * smooth;
    }
    $('zoom').textContent = Math.round((camera.zoom / iso.zoom) * 100) + '%';
    $<HTMLButtonElement>('zIn').disabled = goal.zoom >= maxZoom;
    $<HTMLButtonElement>('zOut').disabled = goal.zoom <= minZoom;
    const interval = 1000 / (phone ? 20 : 30);
    if (now - lastRequest < interval - 0.3) return;
    const key = frameKey();
    if (key === lastKey) return;
    const slot = workers.find((s) => !s.busy);
    if (!slot && !mainRenderer) return;
    lastRequest = now - lastRequest >= 2 * interval ? now : lastRequest + interval;
    lastKey = key;
    const m: RenderRequest = { width: W, height: H, dpr: Math.min(devicePixelRatio || 1, phone ? 1.6 : 2), camera: { ...camera }, frontage: false, entrance: false, time, wobble, finish, season: composeSeason(season, night), lights: homeLights, labels: { ...labelOn }, depart, seq: ++seq, generation };
    if (slot) {
      slot.busy = true;
      slot.worker.postMessage(m);
    } else {
      try {
        const r = mainRenderer!(m);
        display({ ...r, seq: m.seq }, generation);
      } catch (e) {
        mainRenderer = null;
        fail('The drawing could not start. Reload to try again.', e);
      }
    }
  }
  selectSeason(season);
  setPlay(playing);
  requestAnimationFrame(tick);

  /* ---------- debug handle for scripted renders (tools/render.mjs) ---------- */
  const settled = () => (Object.keys(camera) as CamKey[]).every((k) => camera[k] === goal[k]);
  window.__pocket = {
    /** Go to a view; `snap` jumps the camera there at once instead of easing. */
    setView(name, opts) {
      setView(name);
      if (opts?.snap) {
        camera = { ...goal };
        redraw();
      }
    },
    selectSeason,
    setPlay,
    setNight,
    setRotate,
    setHomeLights,
    /** Click the owner's car without the pointer: it drives off now (starting the simulation if paused). False if it is not parked. */
    driveHomeCar,
    /** Free view at exactly this camera (missing fields keep their current value). */
    setCamera(cam) {
      setView('free');
      goal = { ...goal, ...cam };
      camera = { ...goal };
      redraw();
    },
    /** Fix the simulation clock at t seconds. Call after selectSeason, which resets time. */
    setTime(t) {
      time = t;
      redraw();
    },
    get state() {
      return {
        camera: { ...camera },
        goal: { ...goal },
        season,
        view,
        playing,
        time,
        night,
        rotating,
        homeLights,
        home: homePoly,
        car: carPoly,
        /** Simulation time of the owner's car's departure (null before the click). */
        depart,
        reducedMotion: smallerMotion,
        ready: !!$('loading').hidden,
        /** True once the frame for the current camera, season and time is on screen. */
        idle: !$('loading').hidden ? false : settled() && frameKey() === lastKey && shown === seq && workers.every((s) => !s.busy),
      };
    },
  };
}

declare global {
  interface Window {
    __pocket: {
      setView(name: string, opts?: { snap?: boolean }): void;
      selectSeason(id: string): void;
      setPlay(on: boolean): void;
      setNight(on: boolean): void;
      setRotate(on: boolean): void;
      setHomeLights(on: boolean): void;
      driveHomeCar(): boolean;
      setCamera(cam: Partial<Camera>): void;
      setTime(t: number): void;
      readonly state: {
        camera: Camera;
        goal: Camera;
        season: string;
        view: string;
        playing: boolean;
        time: number;
        night: boolean;
        rotating: boolean;
        homeLights: boolean;
        home: [number, number][] | null;
        car: [number, number][] | null;
        depart: number | null;
        reducedMotion: boolean;
        ready: boolean;
        idle: boolean;
      };
    };
  }
}

boot();
