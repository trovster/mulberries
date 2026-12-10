#!/usr/bin/env node
// Renders the social images from the ACTUAL miniature, with a fixed, repeatable setup.
//   npm run social                 build dist/, serve it with `vite preview`, write public/{og,square,story}-image.png
//   npm run social -- --url URL    use a running page instead (no build)
//   npm run social -- --no-build   reuse the existing dist/
//   npm run social -- --only og    one format: og | square | story
//   npm run social -- --camera '{"yaw":50,"pitch":55,"zoom":1}'   try a camera (zoom is x FIT_ZOOM) for the chosen formats
//
// For each format: summer, paused, simulation time fixed, camera fixed, all page chrome hidden so the stage canvas
// fills a viewport the size of the artwork panel (device scale 2). Waits for `__pocket.state.idle`, grabs the canvas
// bitmap, then composites it in headless Chrome onto the branded paper panel (kicker, title, rule, domain; no icon).
// OG and square use the page's Cinematic view (yaw 135, pitch 33, the diamond) with the text left-aligned: kicker at the
// top, domain in the footer. Story uses the Bird's-eye view (yaw -90, pitch 73, square-on) with everything centred.
// Same page + same Chrome + same fonts = byte-identical PNGs. Edit FORMATS below to reframe.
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DEADLINE = 90000;

const SEASON = 'summer';
const TIME = 8; // simulation seconds: where the traffic and trees are drawn
// The images' zoom is x the page's old whole-plate fit (302 / (size x 1.62)), kept here so the page's own fit can change without changing them.
const FIT_ZOOM = 0.746;
// Camera per format: yaw/pitch in degrees, `zoom` x the Cinematic view's own zoom, x/y/z shift the centre. `view` is the page view the
// shot starts from. `panel` is the miniature's rectangle on the artwork [x, y, w, h]; the rest is the branded text on paper:
// kicker [x, baseline, size], title [[line, x, baseline]...], rule [x, y, w, h], url (the domain) [x, baseline, size]. `align` is the text anchor.
// `framed: false` draws the miniature directly on the paper background, without the lighter panel or border.
const FORMATS = {
  og: {
    // Keep the 76px left text inset and 56px gutters after the title and to the panel's right.
    file: 'og-image.png', width: 1200, height: 630, panel: [430, 16, 714, 598], align: 'left', framed: false,
    camera: { yaw: 135, pitch: 33, zoom: 0.97, z: 0 },
    kicker: [76, 43, 12], title: [['The', 76, 268], ['Mulberries', 76, 334]], titleSize: 62,
    rule: [76, 366, 52, 3], url: [76, 595, 18],
  },
  square: {
    file: 'square-image.png', width: 1200, height: 1200, panel: [56, 330, 1088, 700], align: 'left',
    camera: { yaw: 135, pitch: 33, zoom: 0.97, z: 0 },
    kicker: [56, 92, 16], title: [['The Mulberries', 56, 192]], titleSize: 96,
    rule: [56, 228, 72, 3], url: [56, 1148, 22],
  },
  story: {
    file: 'story-image.png', width: 1080, height: 1920, panel: [56, 502, 968, 930], align: 'center'   /* ends above the last quarter (y 1440), left clear for story links */,
    camera: { yaw: -90, pitch: 73, zoom: 1.377, y: -2 },
    kicker: [540, 182, 20], title: [['The Mulberries', 540, 312]], titleSize: 112,
    rule: [504, 348, 72, 4], url: [540, 412, 30],
  },
};
const only = opt('only');
const tryCamera = opt('camera') ? JSON.parse(opt('camera')) : null;
if (only && !FORMATS[only]) throw Error(`--only must be one of ${Object.keys(FORMATS).join(', ')}`);

const chromePath = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium']
  .filter(Boolean)
  .find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
if (!chromePath) throw Error('No Chrome found. Set CHROME=/path/to/chrome.');

const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const run = (cmd, a) => new Promise((resolve, reject) => spawn(cmd, a, { cwd: root, stdio: 'inherit' }).on('exit', (c) => (c === 0 ? resolve() : reject(Error(`${cmd} ${a.join(' ')} exited ${c}`)))));

let preview = null, chrome = null, profile = null;
const cleanup = async () => {
  chrome?.kill();
  preview?.kill();
  await sleep(300);
  if (profile) fs.rmSync(profile, { recursive: true, force: true });
};
const fail = async (msg) => { console.error('render-social: ' + msg); await cleanup(); process.exit(1); };

let url = opt('url');
if (!url) {
  if (!args.includes('--no-build') || !fs.existsSync(path.join(root, 'dist/index.html'))) await run('npx', ['vite', 'build']);
  const port = await freePort();
  preview = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' });
  url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(url)).ok) break; } catch {} await sleep(150); }
}

const cport = await freePort();
profile = fs.mkdtempSync(path.join(os.tmpdir(), 'mulberries-social-'));
chrome = spawn(chromePath, ['--headless=new', `--remote-debugging-port=${cport}`, `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
let ws;
for (let i = 0; i < 100 && !ws; i++) {
  await sleep(150);
  try { const t = (await (await fetch(`http://127.0.0.1:${cport}/json/list`)).json()).find((t) => t.type === 'page'); if (t) ws = new WebSocket(t.webSocketDebuggerUrl); } catch {}
}
if (!ws) await fail('Chrome did not start.');
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expression) => {
  const r = (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result;
  if (r?.exceptionDetails) throw Error('evaluate: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r?.result?.value;
};
const waitFor = async (expression, label) => {
  for (let t = 0; t < DEADLINE; t += 200) { if (await ev(expression)) return; await sleep(200); }
  await fail(`Timed out after ${DEADLINE / 1000}s waiting for ${label}.`);
};
await send('Runtime.enable');
await send('Page.enable');

// Hides everything but the stage canvas, and makes the stage fill the viewport.
const HIDE = `body>:not(main),.workspace>:not(.stage),.stage>:not(canvas){display:none!important}
.workspace{position:static!important}.stage{position:fixed!important;inset:0!important;margin:0!important}`;

const capture = async (f) => {
  const [, , w, h] = f.panel;
  // Narrow artwork panels still need the full desktop drawing profile and 2x export resolution.
  await send('Emulation.setDeviceMetricsOverride', { width: Math.max(w, 761), height: h, deviceScaleFactor: 2, mobile: false });
  await send('Page.navigate', { url });
  await waitFor(`!!window.__pocket && window.__pocket.state.ready`, 'the first drawing');
  await ev(`(()=>{const s=document.createElement('style');s.textContent=${JSON.stringify(HIDE + `\n.stage{width:${w}px!important;right:auto!important}`)};document.head.append(s)})()`);
  await waitFor(`(()=>{const c=document.getElementById('fig');return c.width===${w * 2}&&c.height===${h * 2}})()`, 'the canvas to fill the panel');
  await ev(`__pocket.selectSeason(${JSON.stringify(SEASON)});__pocket.setPlay(false);__pocket.setView('cine',{snap:true})`);
  const zoom = FIT_ZOOM;
  const { yaw, pitch, zoom: k, ...shift } = { ...f.camera, ...tryCamera };
  await ev(`__pocket.setCamera(${JSON.stringify({ yaw, pitch, zoom: zoom * k, ...shift })});__pocket.setPlay(false);__pocket.setTime(${TIME})`);
  // Settled: idle must hold across two checks, so a frame in flight cannot be grabbed half drawn.
  await sleep(300);
  await waitFor(`window.__pocket.state.idle`, 'the frame to finish drawing');
  await sleep(400);
  await waitFor(`window.__pocket.state.idle && __pocket.state.view==='free' && !__pocket.state.playing`, 'the frame to stay settled');
  return ev(`document.getElementById('fig').toDataURL('image/png')`);
};

const COMPOSE = (f, miniature) => `(async()=>{
  const f=${JSON.stringify(f)};
  const load=(src)=>new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(Error('image'));i.src=src});
  const mini=await load(${JSON.stringify(miniature)});
  const c=document.createElement('canvas');c.width=f.width;c.height=f.height;
  const x=c.getContext('2d');x.imageSmoothingQuality='high';
  const INK='#263c35',MUTED='#626c60',RUST='#ac4931',RULE='#cfcfc0',SERIF='"Iowan Old Style","Palatino Linotype",Palatino,Georgia,serif',MONO='ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',SANS='"Helvetica Neue",Arial,sans-serif';
  x.fillStyle='#f6f3e9';x.fillRect(0,0,f.width,f.height);
  const [px,py,pw,ph]=f.panel;
  x.save();x.beginPath();x.roundRect(px,py,pw,ph,10);x.clip();
  if(f.framed!==false){x.fillStyle='#fffcf3';x.fillRect(px,py,pw,ph);}
  x.drawImage(mini,px,py,pw,ph);x.restore();
  if(f.framed!==false){x.strokeStyle=RULE;x.lineWidth=1.5;x.beginPath();x.roundRect(px,py,pw,ph,10);x.stroke();}
  x.textAlign=f.align;const ls=f.kicker[2]*.14;
  x.fillStyle=RUST;x.font='600 '+f.kicker[2]+'px '+MONO;x.letterSpacing=ls+'px';
  x.fillText('LACEBY \\u00b7 NORTH EAST LINCOLNSHIRE',f.kicker[0]+(f.align==='center'?ls/2:0),f.kicker[1]);x.letterSpacing='0px';
  x.fillStyle=INK;x.font=f.titleSize+'px '+SERIF;
  for(const [t,tx,ty] of f.title)x.fillText(t,tx,ty);
  x.fillStyle=RUST;x.fillRect(...f.rule);
  x.fillStyle=MUTED;x.font=f.url[2]+'px '+MONO;x.fillText('mulberries.trovster.com',f.url[0],f.url[1]);
  return c.toDataURL('image/png');
})()`;

const written = [];
for (const [name, f] of Object.entries(FORMATS)) {
  if (only && only !== name) continue;
  const miniature = await capture(f);
  if (!miniature?.startsWith('data:image/png')) await fail(`no canvas bitmap for ${name}.`);
  await send('Emulation.setDeviceMetricsOverride', { width: f.width, height: f.height, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: 'about:blank' });
  await sleep(200);
  const png = await ev(COMPOSE(f, miniature));
  const out = path.join(root, 'public', f.file);
  fs.writeFileSync(out, Buffer.from(png.split(',')[1], 'base64'));
  written.push(out);
}
console.log('Saved ' + written.join(', '));
if (errors.length) console.log('Page errors:\n  ' + [...new Set(errors)].slice(0, 8).join('\n  '));
await cleanup();
process.exit(errors.length ? 1 : 0);
