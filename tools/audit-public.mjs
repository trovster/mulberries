// Public-asset and deployment audit (adapted from the office repository's tools/audit-public.mjs).
//   node tools/audit-public.mjs          check public/ against tools/public-assets.json, CNAME and src/ imports
//   node tools/audit-public.mjs --dist   also check the built dist/ output
// Exits non-zero (throws) on the first problem. `auditPublic()` is exported for tests/audit.test.ts.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOMAIN = 'mulberries.trovster.com';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Private or reference material that must never be published, in public/ or in dist/.
const PRIVATE_DIR = /(^|\/)(artifacts|data|shots|\.venv|\.git|research|reference|references|screenshots?|osm|downloads?|extracts?|vendor|scripts)(\/|$)/i;
const PRIVATE_FILE = new RegExp(
  [
    /\.(py|pyc|ipynb|pbf|osm|geojson|gpkg|shp|zip|tar|gz|tgz|pdf|heic|heif|log|key|pem|crt|map)$/i.source, // scripts, map extracts, downloads, source maps
    /(^|\/)\.env/.source,
    /(^|\/)(osm|overpass)[^/]*\.(json|xml)$/i.source, // OpenStreetMap extracts
    /(^|\/)(screenshot|screen-shot|reference|ref)[^/]*\.(png|jpe?g|webp|gif)$/i.source,
    /(^|\/)(mulberries|houses?|trees?|estate|aerial)\.(png|jpe?g|webp|gif|heic)$/i.source, // the supplied reference screenshots
    /(^|\/)(scene|city)\.json$/i.source, // scene data ships inside the JS bundle, never as a loose file
  ].join('|'),
  'i',
);

// `addr:street`, `housenumber`, or an object field `num` holding a number string ("num":"7", num:`7`, num:'7a').
const ADDRESS_DATA = /\baddr:|housenumber|[{,]\s*["'`]?num["'`]?\s*:\s*["'`]\d/i;

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const name = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw Error('Published files must not link to private source files: ' + name);
    return entry.isDirectory() ? walk(name) : [path.relative(root, name).split(path.sep).join('/')];
  });

export function auditPublic({ dist = false } = {}) {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'tools/public-assets.json'), 'utf8'));
  const expected = new Set(manifest.files);
  const files = walk(path.join(root, 'public'));
  for (const name of files) {
    if (!expected.has(name)) throw Error('Unreviewed public asset: ' + name + '; update tools/public-assets.json for intentional runtime assets.');
    const rel = name.replace(/^public\//, '');
    if (PRIVATE_DIR.test(rel) || PRIVATE_FILE.test(rel)) throw Error('Private or reference artifact in public/: ' + name);
  }
  for (const name of expected) if (!files.includes(name)) throw Error('Missing public runtime asset: ' + name);

  const cname = fs.readFileSync(path.join(root, 'CNAME'), 'utf8').trim();
  if (cname !== DOMAIN || fs.readFileSync(path.join(root, 'public/CNAME'), 'utf8').trim() !== cname) throw Error('Custom domain files disagree: CNAME and public/CNAME must both be ' + DOMAIN + '.');

  // Shipped source never reaches into the ignored reference directories.
  const importsPrivate = /(?:from\s*|import\s*\(?\s*|url\(\s*|src=|href=)['"]?[^'")\s]*(?:^|\/)(?:artifacts|data|\.venv|shots)\//;
  for (const name of [...walk(path.join(root, 'src')), 'index.html']) {
    if (!/\.(ts|js|mjs|json|css|html)$/.test(name)) continue;
    const text = fs.readFileSync(path.join(root, name), 'utf8');
    if (importsPrivate.test(text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n'))) throw Error('Shipped source references private artifacts/ or data/: ' + name);
  }

  let output = [];
  if (dist) {
    const built = path.join(root, 'dist');
    if (!fs.existsSync(built)) throw Error('Build dist/ before auditing the deployment.');
    output = walk(built);
    for (const name of output) {
      const rel = name.replace(/^dist\//, '');
      if (PRIVATE_DIR.test(rel) || PRIVATE_FILE.test(rel)) throw Error('Private or reference artifact in dist/: ' + name);
      if (!/\.(js|css|html|svg|json|xml|txt|webmanifest)$/.test(rel)) continue;
      const text = fs.readFileSync(path.join(root, name), 'utf8');
      if (/artifacts\/pocket-city|\/data\/(map|research)\/|\.venv\//.test(text)) throw Error('dist/ output refers to private reference paths: ' + name);
      // OpenStreetMap address tags and house numbers never ship (scene.json is bundled into the JS): no addr:* keys, no `num:"7"` fields.
      if (ADDRESS_DATA.test(text)) throw Error('dist/ output carries address data (addr:* tag, housenumber or a house-number field): ' + name);
    }
    if (!output.includes('dist/index.html')) throw Error('dist/index.html is missing.');
    if (!fs.existsSync(path.join(built, 'CNAME')) || fs.readFileSync(path.join(built, 'CNAME'), 'utf8').trim() !== cname) throw Error('Production CNAME missing.');
  }
  return { publicFiles: files.length, distFiles: output.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = process.argv.includes('--dist');
  const r = auditPublic({ dist });
  if (dist) console.log(`Deployment audit passed: ${r.distFiles} files; no screenshots, research, map extracts, scripts or reference artifacts.`);
  console.log(`Public asset audit passed: ${r.publicFiles} explicitly allowed runtime assets.`);
}
