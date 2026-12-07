#!/usr/bin/env node
// Screenshot the running page in headless Chrome, to check the drawing without opening a browser.
// Adapted from the Pocket City kit's scripts/render.mjs (April Zhu; see vendor/pocket-city/NOTICE.md).
//
//   npm run render -- --view cine,bird --season summer,winter
//
//   --url URL          page to open (default: serve dist/ with `vite preview`; builds first if dist/ is missing)
//   --view id,id       views to shoot (default cine). Any id on the page: cine, bird, street ids, green ...
//   --season id,id     seasons to shoot (default: the page's opening season); `rain` is autumn + rain, `snow` is winter + snow
//   --night            shoot at night (the Night option; lamps lit)
//   --labels           tick Show Road Names before shooting
//   --yaw/--pitch N    free camera angles for the shot (switches to a free view)
//   --zoom K           multiply the view's own zoom by K
//   --x/--y/--z N      centre the camera on this point (scene metres; z is the look-at height), for close-ups
//   --time T           fixed simulation time in seconds (default 0): frames are deterministic
//   --size WxH         viewport (default 1440x900; under 700 wide is emulated as a phone)
//   --out DIR          where PNGs go (default shots/, ignored by Git)
//   --reduced-motion   emulate prefers-reduced-motion and check that changing views never restarts the animation
//
// Prints page console errors and exits non-zero if there were any. Chrome is found automatically
// (set CHROME=/path/to/chrome otherwise).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (k) => {
  const i = args.indexOf('--' + k);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null;
};
const flag = (k) => args.includes('--' + k);
const list = (k, d) => (opt(k) ?? d).split(',').filter(Boolean);
const out = path.resolve(opt('out') || path.join(root, 'shots'));
const [W, H] = (opt('size') || '1440x900').split('x').map(Number);
const seasons = list('season', '');
const views = list('view', 'cine');
const num = (k) => (opt(k) !== null ? Number(opt(k)) : null);
const [yaw, pitch, zoom, time, cx, cy, cz] = [num('yaw'), num('pitch'), num('zoom'), num('time') ?? 0, num('x'), num('y'), num('z')];
const reduced = flag('reduced-motion');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });

const chromePath = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/snap/bin/chromium',
]
  .filter(Boolean)
  .find((p) => {
    try {
      return fs.statSync(p).isFile();
    } catch {
      return false;
    }
  });
if (!chromePath) {
  console.log('No Chrome found. Set CHROME=/path/to/chrome.');
  process.exit(2);
}

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
const run = (cmd, a) =>
  new Promise((resolve, reject) => spawn(cmd, a, { cwd: root, stdio: 'inherit' }).on('exit', (c) => (c === 0 ? resolve() : reject(Error(`${cmd} ${a.join(' ')} exited ${c}`)))));

let preview = null;
let url = opt('url');
if (!url) {
  if (!fs.existsSync(path.join(root, 'dist/index.html'))) await run('npx', ['vite', 'build']);
  const port = await freePort();
  preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' });
  url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(url)).ok) break;
    } catch {}
    await sleep(150);
  }
}

const cport = await freePort();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mulberries-'));
const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${cport}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--ignore-certificate-errors', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
const cleanup = async () => {
  chrome.kill();
  preview?.kill();
  await sleep(300);
  try {
    fs.rmSync(profile, { recursive: true, force: true });
  } catch {}
};

let ws;
for (let i = 0; i < 100 && !ws; i++) {
  await sleep(150);
  try {
    const t = (await (await fetch(`http://127.0.0.1:${cport}/json/list`)).json()).find((t) => t.type === 'page');
    if (t) ws = new WebSocket(t.webSocketDebuggerUrl);
  } catch {}
}
if (!ws) {
  console.log('Chrome did not start.');
  await cleanup();
  process.exit(2);
}
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`.trim());
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const i = ++id;
    pending.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
const ev = async (expression) => {
  const r = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result;
  if (r?.exceptionDetails) errors.push('evaluate: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r?.result?.value;
};
const waitFor = async (expression, ms, label) => {
  for (let t = 0; t < ms; t += 200) {
    if (await ev(expression)) return true;
    await sleep(200);
  }
  errors.push(`Timed out waiting for ${label}.`);
  return false;
};

await send('Runtime.enable');
await send('Page.enable');
await send('Log.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: W < 700 });
if (reduced) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await send('Page.navigate', { url });
const ready = await waitFor(`!!window.__pocket && window.__pocket.state.ready`, 90000, 'the first drawing');

const shots = [];
if (ready) {
  for (const s of seasons.length ? seasons : [null]) {
    if (s) await ev(`__pocket.selectSeason(${JSON.stringify(s)})`);
    if (flag('night')) await ev(`__pocket.setNight(true)`);
    if (flag('labels')) await ev(`(()=>{const c=document.getElementById('labelRoads');if(!c.checked)c.click()})()`);
    for (const v of views) {
      await ev(`__pocket.setView(${JSON.stringify(v)},{snap:true});__pocket.setPlay(false)`);
      if (yaw !== null || pitch !== null || zoom !== null || cx !== null || cy !== null || cz !== null) {
        await ev(`(()=>{const c=__pocket.state.camera;__pocket.setCamera({${yaw !== null ? `yaw:${yaw},` : ''}${pitch !== null ? `pitch:${pitch},` : ''}${cx !== null ? `x:${cx},` : ''}${cy !== null ? `y:${cy},` : ''}${cz !== null ? `z:${cz},` : ''}${zoom !== null ? `zoom:c.zoom*${zoom}` : ''}})})()`);
      }
      await ev(`__pocket.setTime(${time})`);
      await sleep(150);
      await waitFor(`window.__pocket.state.idle`, 30000, `the ${v} frame`);
      const shot = await send('Page.captureScreenshot', { format: 'png' });
      const name = path.join(out, `mulberries${s ? '-' + s : ''}${flag('night') ? '-night' : ''}-${v}${yaw !== null ? '-yaw' + yaw : ''}${pitch !== null ? '-pitch' + pitch : ''}${zoom ? '-x' + zoom : ''}${cx !== null ? '-at' + cx + '_' + cy : ''}.png`);
      fs.writeFileSync(name, Buffer.from(shot.result.data, 'base64'));
      shots.push(name);
    }
  }
  if (reduced) {
    // Reduced motion: the page starts paused, and changing views (even back to Cinematic) must never restart it.
    await ev(`__pocket.setPlay(false)`);
    const playing = [];
    for (const v of ['cine', 'bird', ...views, 'cine']) {
      await ev(`__pocket.setView(${JSON.stringify(v)})`);
      playing.push(await ev(`__pocket.state.playing`));
    }
    await ev(`document.getElementById('fig').dispatchEvent(new MouseEvent('dblclick'));document.getElementById('fig').dispatchEvent(new KeyboardEvent('keydown',{key:'Home'}))`);
    playing.push(await ev(`__pocket.state.playing`));
    if (playing.some(Boolean)) errors.push('Reduced motion: changing views restarted the animation.');
    else console.log(`Reduced motion OK: playing stayed false across ${playing.length} view changes (reducedMotion=${await ev(`__pocket.state.reducedMotion`)}).`);
  }
}
console.log(shots.length ? 'Saved ' + shots.join(', ') : 'No screenshots saved.');
if (errors.length) {
  console.log('Page errors:');
  for (const e of [...new Set(errors)].slice(0, 12)) console.log('  ' + String(e).slice(0, 400));
}
await cleanup();
process.exit(errors.length ? 1 : 0);
