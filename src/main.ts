/* The Mulberries Pocket City page: a typed port of the Pocket City kit's page.js (assets/page.js, April Zhu; see
   vendor/pocket-city/NOTICE.md). Everything about the place comes from src/scene/city.ts; the drawing itself runs in
   workers assembled by src/engine/source.ts. Behaviour changes from the kit are marked "Changed:". */
import './style.css';
import type { Camera, City, Season, SceneData } from './scene/types.ts';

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
  seq: number;
  generation?: number;
  error?: string;
  ready?: boolean;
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
  const fmt = (v: number, p: string, n: string) => Math.abs(v).toFixed(5) + '° ' + (v >= 0 ? p : n);
  $('cityName').textContent = CITY.name;
  $('placeTab').textContent = CITY.name;
  q('.stamp-line span').textContent = CITY.region || '';
  const flag = q('.flag');
  if (CITY.flag) {
    flag.className = 'flag cn';
    flag.innerHTML = CITY.flag;
  } else flag.hidden = true;
  q('.location').textContent = CITY.place || '';
  q('.coords').lastChild!.textContent = ' ' + fmt(META.lat, 'N', 'S') + '　' + fmt(META.lon, 'E', 'W');
  q('.metric').lastChild!.textContent = ' ' + size + ' × ' + size + ' m';
  canvas.setAttribute('aria-label', 'Interactive diorama of ' + CITY.name + '. Use arrow keys to turn, plus and minus to zoom, and Home to reset.');

  /* ---------- seasons (and occasions, if a config ever has them) ---------- */
  const SEASONS = CITY.seasons || [];
  const OCCASIONS = CITY.occasions || [];
  const NOTES: Record<string, Season['note']> = {};
  for (const s of SEASONS.concat(OCCASIONS)) NOTES[s.id] = s.note || { text: '', source: '', url: '' };
  const icons: Record<string, string> = {};
  document.querySelectorAll<HTMLElement>('#chips [data-s]').forEach((b) => {
    const svg = b.querySelector('svg');
    if (svg) icons[b.dataset.s!] = svg.outerHTML;
  });
  const chipSeasons = SEASONS.filter((s) => !s.sub);
  const subSeason = SEASONS.find((s) => s.sub);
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
  if (subSeason) $('snow').textContent = '+ ' + subSeason.label.replace(/^\+\s*/, '');
  const tz = CITY.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const localMonth = Number(new Intl.DateTimeFormat('en', { timeZone: tz, month: 'numeric' }).format(new Date()));
  const months = CITY.months && CITY.months.length === 12 ? CITY.months : Array(12).fill(chipSeasons[0].id);
  // The opening season follows the local month. Snow is a sub-season, never in `months`, so winter opens without snow.
  let season: string = months[localMonth - 1];
  let ordinary = season;
  let playing = !smallerMotion;
  let time = 0;
  let movie = 0;
  let view = 'cine';
  const wobble = 0;
  const finish = 'wash'; // one look for every city: the Colour wash finish, drawn precisely

  /* ---------- cameras and views ---------- */
  const autoZoom = +(302 / (size * 1.62)).toFixed(3);
  const iso: Camera = { yaw: -35, pitch: 33, zoom: autoZoom, x: 0, y: 0, z: 4, ...(CITY.cameras?.iso ?? {}) };
  const maxZoom = iso.zoom * 10;
  const minZoom = iso.zoom * 0.55;
  const cameras: Record<string, Camera> = { iso, bird: { yaw: iso.yaw - 5, pitch: 72, zoom: iso.zoom * 0.95, x: 0, y: 0, z: 4, ...(CITY.cameras?.bird ?? {}) } };
  const focusCameras: Record<string, Camera> = {};
  const viewList: [string, string][] = [['cine', 'Cinematic']]; // Cinematic opens the page; it starts on the whole-plate camera and drifts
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
    buildings: '<path d="m11 16 13-6 12 5-13 6Z" fill="#eadcc3" stroke="#867a6c"/><path d="m11 16 12 5v22l-12-6Z" fill="#e7c79e" stroke="#867a6c"/><path d="m23 21 13-6v21l-13 7Z" fill="#bba997" stroke="#867a6c"/>',
    trees: '<circle cx="24" cy="18" r="11" fill="#a9c58c" stroke="#6f8a5c"/><path d="M24 29v13" stroke="#8a6a4f" stroke-width="3"/>',
    streets: '<path d="m3 27 13-6 3-10 7-3 2 8 11-5 5 6-14 7 1 10-9 5-3-10-12 6Z" fill="#cbbab3" stroke="#948383"/><path d="m10 28 8-4m8-4 11-5" fill="none" stroke="#fff3c9" stroke-dasharray="3 2"/>',
    landmark: '<path d="m13 39 1-15 5-3 4-17 4 17 5 3 1 15-10 3Z" fill="#f5e9d3" stroke="#998d83"/>',
    water: '<path d="M4 30c6-4 10 4 16 0s10 4 16 0 8 3 8 3" fill="none" stroke="#6aa3b0" stroke-width="3"/><path d="M4 22c6-4 10 4 16 0s10 4 16 0" fill="none" stroke="#9cc3c4" stroke-width="3"/>',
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
    b.querySelector('small')!.textContent = it.source || '';
    b.querySelector('.count')!.textContent = it.count ?? '';
    b.querySelector('svg')!.innerHTML = LEGEND_ICONS[it.icon || 'buildings'] || LEGEND_ICONS.buildings;
    focusCameras['f' + i] = { ...iso, ...it.camera };
  });
  if (!legend.length) q('.field-key').hidden = true;

  /* ---------- footer and field notes ---------- */
  const osm = '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>';
  q('.foot > div:last-child').innerHTML = osm + (CITY.credits ? ' · ' + CITY.credits.map((c) => link(c.label, c.url)).join(' · ') : '');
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
    '<dt>Drawing</dt><dd>Pocket City by April Zhu. Colorfigures builds on Tolga Cohce’s iso-figure.</dd></dl>';

  /* ---------- interaction (the same as the Pocket City atlas) ---------- */
  let camera: Camera = { ...iso };
  let goal: Camera = { ...iso };
  let focus: string | null = null;
  let revision = 0;
  const redraw = () => void revision++;
  const markFocus = () => document.querySelectorAll<HTMLElement>('[data-f]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === focus)));
  const cineGoal = (): Camera => {
    const k = (1 - Math.cos(movie * 0.095)) * 0.5;
    return { yaw: iso.yaw + 38 * k, pitch: iso.pitch - 9 * k, zoom: iso.zoom * (1 + 0.44 * k), x: iso.x, y: iso.y, z: iso.z };
  };
  function setView(name: string): void {
    view = name;
    focus = null;
    markFocus();
    viewSelect.value = name;
    markViews();
    if (cameras[name]) goal = { ...cameras[name] };
    if (name === 'cine') {
      movie = 0;
      goal = cineGoal();
      // Changed: under prefers-reduced-motion, going (back) to Cinematic never restarts the animation. Play stays a manual choice.
      if (!smallerMotion) setPlay(true);
    }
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
  // Snow is a winter state: selecting any other season switches it off, and its button only shows in winter.
  function selectSeason(s: string): void {
    if (!(s in NOTES)) s = chipSeasons[0].id;
    if (months.includes(s)) ordinary = s;
    const change = s !== season;
    season = s;
    if (change) {
      time = 0;
      generation++;
    }
    const parent = subSeason && s === subSeason.id ? subSeason.sub : s;
    document.querySelectorAll<HTMLElement>('[data-s]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.s === parent)));
    if (eventSelect) {
      eventSelect.value = OCCASIONS.some((o) => o.id === s) ? s : '';
      eventSelect.parentElement!.classList.toggle('on', !!eventSelect.value);
    }
    if (subSeason) {
      $('snow').hidden = parent !== subSeason.sub;
      $('snow').setAttribute('aria-pressed', String(s === subSeason.id));
    }
    const n = NOTES[s] || { text: '', source: '', url: '' };
    const a = document.createElement('a');
    a.href = n.url || '#';
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = (n.source || '') + ' ↗';
    $('note').replaceChildren(document.createTextNode((n.text || '') + ' '), ...(n.source ? [a] : []));
    redraw();
  }
  $('chips').onclick = (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-s]');
    if (b) selectSeason(b.dataset.s!);
  };
  $('snow').onclick = () => subSeason && selectSeason(season === subSeason.id ? subSeason.sub! : subSeason.id);
  $<HTMLDialogElement>('notes').onclick = (e) => {
    const d = $<HTMLDialogElement>('notes');
    if (e.target === d) {
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
    }
  };
  $('notesBtn').onclick = () => $<HTMLDialogElement>('notes').showModal();
  $('closeNotes').onclick = () => $<HTMLDialogElement>('notes').close();
  const hintText = () => (phone ? 'Drag to turn · Pinch to zoom' : 'Drag to turn · Scroll to zoom');
  $('hint').textContent = hintText();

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
  canvas.onpointerdown = (e) => {
    if (e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    resetTouch();
  };
  canvas.onpointermove = (e) => {
    if (!touches.has(e.pointerId) || !baseline) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...touches.values()];
    const b = baseline;
    if (p.length === 2) {
      freeView();
      goal.zoom = Math.max(minZoom, Math.min(maxZoom, (b.zoom * Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y)) / b.dist));
    } else if (p.length === 1 && Math.hypot(p[0].x - b.x, p[0].y - b.y) > 2) {
      freeView();
      goal.yaw = b.yaw - (p[0].x - b.x) * 0.36;
      goal.pitch = Math.max(12, Math.min(74, b.pitch + (p[0].y - b.y) * 0.22));
    }
    redraw();
  };
  canvas.onlostpointercapture = canvas.onpointerup = canvas.onpointercancel = (e) => {
    touches.delete(e.pointerId);
    resetTouch();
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
    if (!['+', '=', '-', 'Home', ' ', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(key)) return;
    e.preventDefault();
    if (key === 'Home') setView('cine');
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
  let mainRenderer: Renderer | null = null;
  let attemptedFallback = false;
  const screenCtx = canvas.getContext('2d', { alpha: true })!;
  function display(frame: Frame, g: number | undefined): void {
    if (frame.seq <= shown || g !== generation) {
      frame.bitmap.close?.();
      return;
    }
    shown = frame.seq;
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
      mainRenderer = new Function(profileSource(phone) + engineSource(SCENE, CITY) + '\nreturn renderFrame;')() as Renderer;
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
    if (playing) {
      time += dt;
      if (view === 'cine') movie += dt;
    }
    if (view === 'cine') goal = cineGoal();
    const smooth = smallerMotion ? 1 : 1 - Math.exp(-dt * (touches.size ? 19 : 6.5)); // reduced motion: camera moves jump
    for (const k of Object.keys(camera) as CamKey[]) {
      let delta = goal[k] - camera[k];
      if (k === 'yaw') delta = ((((delta + 180) % 360) + 360) % 360) - 180;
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
    const m: RenderRequest = { width: W, height: H, dpr: Math.min(devicePixelRatio || 1, phone ? 1.6 : 2), camera: { ...camera }, frontage: false, entrance: false, time, wobble, finish, season, seq: ++seq, generation };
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
    /** Free view at exactly this camera (missing fields keep their current value). */
    setCamera(cam) {
      setView('free');
      goal = { ...goal, ...cam };
      camera = { ...goal };
      redraw();
    },
    /** Fix the simulation clock (and the Cinematic drift) at t seconds. Call after selectSeason, which resets time. */
    setTime(t) {
      time = movie = t;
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
        movie,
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
      setCamera(cam: Partial<Camera>): void;
      setTime(t: number): void;
      readonly state: {
        camera: Camera;
        goal: Camera;
        season: string;
        view: string;
        playing: boolean;
        time: number;
        movie: number;
        reducedMotion: boolean;
        ready: boolean;
        idle: boolean;
      };
    };
  }
}

boot();
