#!/usr/bin/env node
// QA helper: a tiny Chrome DevTools driver (library) plus a camera-list screenshot CLI.
//
//   node tools/qa.mjs --url http://127.0.0.1:5290/ --season summer --time 0 --size 1440x900 --out shots/qa/x \
//        --cam "name=x,y,yaw,pitch,zoom[,z];name2=..."   (zoom is a multiplier of the fitted plate zoom; any field may be left empty)
//
// Library: `import { open } from './qa.mjs'` -> page = await open({ url, size: [w, h], reduced, mobile, init, block })
//   page.ev(expr), page.send(method, params), page.shot(file), page.look({season, view, x, y, yaw, pitch, zoom, z, time}),
//   page.errors, page.close(). `init` is a script run before the page loads; `block` is a URL substring to fail with Fetch.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freePort = () => new Promise((res) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); });
const chromePath = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find((p) => fs.existsSync(p));

export async function open({ url, size = [1440, 900], reduced = false, mobile, init, block, wait = true }) {
  const [W, H] = size, port = await freePort(), profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mqa-'));
  const chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--ignore-certificate-errors', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
  let ws;
  for (let i = 0; i < 100 && !ws; i++) {
    await sleep(150);
    try { const t = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page'); if (t) ws = new WebSocket(t.webSocketDebuggerUrl); } catch {}
  }
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0; const pending = new Map(), errors = [], handlers = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`.trim());
    for (const h of handlers) h(m);
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => {
    const r = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result;
    if (r?.exceptionDetails) errors.push('evaluate: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r?.result?.value;
  };
  const until = async (expression, ms = 60000) => { for (let t = 0; t < ms; t += 100) { if (await ev(expression)) return true; await sleep(100); } return false; };
  await send('Runtime.enable'); await send('Page.enable'); await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: mobile ?? W < 700 });
  if (mobile ?? W < 700) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  if (reduced) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  if (init) await send('Page.addScriptToEvaluateOnNewDocument', { source: init });
  if (block) {
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    handlers.push((m) => { if (m.method === 'Fetch.requestPaused') send(m.params.request.url.includes(block) ? 'Fetch.failRequest' : 'Fetch.continueRequest', m.params.request.url.includes(block) ? { requestId: m.params.requestId, errorReason: 'Failed' } : { requestId: m.params.requestId }); });
  }
  await send('Page.navigate', { url });
  if (wait) await until('!!window.__pocket && window.__pocket.state.ready', 90000);
  const page = {
    send, ev, until, errors, on: (h) => handlers.push(h),
    /** The drawing only (the stage), or the whole page with `full`. */
    async shot(file, full = false) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const r = await ev(`(()=>{const r=document.getElementById('stage').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scale:1}})()`);
      const s = await send('Page.captureScreenshot', { format: 'png', ...(full || !r ? {} : { clip: r }) }); fs.writeFileSync(file, Buffer.from(s.result.data, 'base64')); return file; },
    async look({ season, view = 'free', time = 0, zoom, ...cam } = {}) {
      if (season) await ev(`__pocket.selectSeason(${JSON.stringify(season)})`);
      await ev(`__pocket.setView(${JSON.stringify(view === 'free' ? 'cine' : view)},{snap:true});__pocket.setPlay(false)`);
      const c = Object.entries(cam).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}:${v}`);
      if (zoom !== undefined && zoom !== null && zoom !== '') c.push(`zoom:${await ev('__pocket.state.goal.zoom')}*${zoom}`);
      if (view === 'free' || c.length) await ev(`__pocket.setCamera({${c.join(',')}})`);
      await ev(`__pocket.setTime(${time})`);
      await sleep(100);
      return until('__pocket.state.idle', 60000);
    },
    async close() { chrome.kill(); await sleep(300); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} },
  };
  return page;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 && a[i + 1] ? a[i + 1] : d; };
  const out = path.resolve(opt('out', 'shots/qa'));
  const page = await open({ url: opt('url', 'http://127.0.0.1:5190/'), size: opt('size', '1440x900').split('x').map(Number), reduced: a.includes('--reduced-motion') });
  for (const season of opt('season', '').split(',')) {
    for (const spec of opt('cam', 'cine=').split(';')) {
      const [name, v = ''] = spec.split('='), [x, y, yaw, pitch, zoom, z] = v.split(',').map((s) => (s === undefined || s === '' ? undefined : Number(s)));
      const view = ['cine', 'bird', 'green', 'mulberry', 'maple', 'aspen', 'apple', 'walnut'].includes(name) && v === '' ? name : 'free';
      const ok = await page.look({ season: season || undefined, view, x, y, yaw, pitch, zoom, z, time: Number(opt('time', 0)) });
      console.log(ok ? 'saved' : 'NOT IDLE', await page.shot(path.join(out, `${season ? season + '-' : ''}${name}.png`), a.includes('--full')));
    }
  }
  if (page.errors.length) console.log('Page errors:', [...new Set(page.errors)].slice(0, 8));
  await page.close();
  process.exit(page.errors.length ? 1 : 0);
}
