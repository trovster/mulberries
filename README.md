# The Mulberries Pocket City

An interactive, hand-drawn isometric miniature of The Mulberries, a housing estate in Laceby, North East Lincolnshire, built on the [Pocket City](https://april-zhu.com/pocketcity) drawing kit. Turn it, zoom it, fly to the homes, streets, trees and Little Beck, and watch the seasons and the traffic.

It is one static page with no backend or public API, prepared for [mulberries.trovster.com](https://mulberries.trovster.com) on GitHub Pages. The warm paper and fine ink look is Pocket City's own; the estate sits on a 228 m square plot and its data comes from OpenStreetMap with local corrections, and the houses are individual replicas built from a researched inventory. Rear and side details that no reference shows are inferred, and the Notes say so. Street lamps, people, cars and their journeys are illustrative. No residents are shown or named.

## Explore

- **Views:** Cinematic (the default: a fixed, symmetric diamond of the whole plate, yaw 135), Bird's-eye (square-on, north almost up, yaw -90), five street views (Mulberry Lane, Maple Walk, Aspen Lane, Apple Tree Lane, Walnut Lane) and a Green space view focused on the trees. Choosing a view recentres the camera.
- **Seasons:** Spring, Summer, Autumn and Winter, opening on the current month in `Europe/London`. Each season has at most one optional sub-season, shown only in its parent: **+ Rain** in Autumn, **+ Snow** in Winter. Both start off and switch off when you leave the season.
- **Day and Night:** a Day | Night control in the season box, independent of the season (it combines with rain and snow). In the sidebar the Rain or Snow toggle (Autumn and Winter only) is a full-width row above Day | Night; on a phone Day | Night sits on the left of the second row and the toggle under Winter, so the layout does not move in Spring and Summer. Night sinks the colours to dusk (every road surface alike, block paving and tarmac), lights every street lamp and some windows, and gives every car white headlights and red tail lights, with a soft beam on the road ahead of the moving ones; click the one house with its lights to switch them on or off.
- **The owner's car:** click the car parked on the lit house's drive and it drives away, makes a trip through the estate and out past the edge of the scene like the other cars, then comes back and parks again (the simulation starts if it was paused). The click takes precedence over the house-lights click where they overlap. `__pocket.driveHomeCar()` does the same from a script.
- **Legend and Notes:** the clickable legend flies to homes, streets, trees and Little Beck (on a phone it opens over the map and a tap anywhere outside closes it); Notes lists the sources, approximations and every credit (the page has no footer). The page behind the Notes dialog is blurred.
- **Controls:** drag to turn; pan with Shift, ⌘ or Ctrl + drag, a right-drag, or two fingers (which also pinch to zoom), clamped to the plot; pinch or scroll to zoom; `+`/`-`; arrow keys; `Home` (or double-click) to recentre; `Space` to pause the simulation; `R` or the rotate button to turn the camera slowly (about 5°/s, in whatever view is active; off by default and independent of pause). Click the compass to face north.
- **Reduced motion:** with `prefers-reduced-motion` the page starts paused, camera moves jump, and changing views never starts the simulation or the rotation.

Camera movement targets 60 fps on desktop and 30 fps on phones; traffic with a fixed camera stays at 30/20 fps. Dragging
follows the pointer directly. While turning, panning or zooming, the canvas uses one device pixel per CSS pixel, then
redraws at full resolution when the camera settles (up to 2× on desktop, 1.6× on phones). Actual frame rate depends on
the device. The render pool uses two workers, with a third on desktops reporting at least six logical cores. Projected
labels and their DOM elements are reused between traffic frames.

## Run locally

Requires Node.js 24 or newer.

With Flock, open <https://mulberries.trovster.test/>. Flock starts and manages Vite automatically.

Without Flock:

```sh
npm ci
npm run dev
```

Open <http://127.0.0.1:5190/>. Optional local settings (host, port, allowed hosts, hot-reload socket for a proxy) go in an ignored `.env.local`; copy `.env.example` to see them. Production builds never read it.

To review the exact static build:

```sh
npm run build
npm run preview
```

Open <http://127.0.0.1:5191/>. The deployable site is in `dist/`.

## Checks

```sh
npm run check              # TypeScript
npm test                   # Node's test runner over tests/
npm run build              # audit, type check, Vite build
npm run audit -- --dist    # after a build: nothing private in dist/
npm run render -- --view cine,bird --season summer,winter
```

| Test file | Covers |
| --- | --- |
| `tests/city.test.ts` | The city configuration against the scene: seasons, rain and snow sub-seasons, views and cameras (Cinematic a diamond, Bird's-eye square-on with north nearly up, street views along their centrelines), the season string the page sends against `src/engine/sky.js`, legend rows and counts, planting rules, UK plates |
| `tests/houses.test.ts` | The house inventory: 68 dwellings with unique ids, every footprint covered once, semi and terrace pairing, per-street counts, driveways, garages, the lit house, provenance of every record |
| `tests/journeys.test.ts` | Journeys: connected departures and returns with the same spot and heading, left-hand traffic, clockwise roundabout, cars leaving and returning beyond the scene edge, spacing and kerb clearance, parked-car occupancy, pedestrians, deterministic frames across workers, the worker copy of `positionAt` matching the typed one, the owner's car leaving on a departure time and returning, owner's car facing out, parked cars unlit, and a dog with every lane walker (and only them) |
| `tests/audit.test.ts` | The public-asset audit passes |

`npm run render` screenshots the built page in headless Chrome (starting `vite preview` itself, or pass `--url`). It drives `window.__pocket` for fixed, repeatable frames: `--view`, `--season` (including `rain` and `snow`), `--night`, `--yaw`, `--pitch`, `--zoom`, `--time`, `--size WxH`, `--out` (default `shots/`, ignored) and `--reduced-motion`. It prints page console errors and exits non-zero if there are any.

## Icons and social images

`public/favicon.svg` is the one hand-edited icon: a house and tree in the Pocket City look. `npm run icons` (`tools/icons.mjs`, needs `rsvg-convert`) writes `favicon-16.png`, `favicon-32.png`, `favicon.ico` (PNG-in-ICO: 16, 32, 48), `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png` and `icon-maskable-512.png`. `public/site.webmanifest` and the head tags in `index.html` link them.

`npm run social` (`tools/render-social.mjs`) builds `dist/`, serves it with `vite preview` and renders the real miniature in headless Chrome (Summer, paused, fixed time and camera), then composites it onto a paper panel with the kicker, title and domain (no icon). The OG and square images use the Cinematic view (yaw 135, pitch 33) with left-aligned text, the kicker at the top and the domain in the footer; the story uses the Bird's-eye view (yaw -90, pitch 73, square-on) with everything centred:

- `public/og-image.png`: 1200 x 630 (also the `og:image` and `twitter:image`).
- `public/square-image.png`: 1200 x 1200.
- `public/story-image.png`: 1080 x 1920.

Output is byte-identical between runs on the same machine. Re-run it after the houses or seasons change. Options: `--only og|square|story`, `--no-build`, `--url URL` and `--camera '{"zoom":1.2,"z":0}'`.

## Map authoring

The map is prepared once, by hand, and committed; builds and CI never run it. It needs Python with Shapely in an ignored `.venv`:

```sh
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python shapely   # once
npm run map                                          # .venv/bin/python -I tools/map/prepare.py, reuses data/map/osm.json
.venv/bin/python -I tools/map/prepare.py --fetch     # re-download the OpenStreetMap extract first
```

`prepare.py` runs the vendored Pocket City scripts, applies every local fix in `tools/map/corrections.json` (each with a reason and an `estimated` flag: footpath retagging, no footways on the four spur streets (`no_sidewalk`: only Mulberry Lane and Butt Lane have them), removed buildings, Little Beck, hedge, trees, garages, street lamps) and writes `src/scene/scene.json`. House numbers and other address tags are never written to it. See [docs/map.md](docs/map.md) for the plot, scene structure, corrections, reconciliation and the lamp helper `tools/map/lamps.py`.

## Project structure

| Path | Purpose |
| --- | --- |
| `index.html` | Page shell and static head metadata |
| `src/main.ts` | Typed port of the kit's page script: controls, views, seasons, worker pool, `window.__pocket` debug handle |
| `src/style.css` | The Pocket City page styles |
| `src/engine/source.ts` | Assembles the worker engine from the vendored kit and our extension slots |
| `src/engine/houses.js` | Worker-side slot 1 (the kit's landmarks): individual houses, garages, drives |
| `src/engine/journeys.js` | Worker-side slot 2: driveway journeys, the roundabout, block paving, parked cars, night headlights and tail lights, the owner's click-to-drive car, pedestrians and their dogs |
| `src/engine/sky.js` | Worker-side slot 3: wraps `setSeason` to read the season string (`autumn`, `rain+night`, `summer+lights`) for night and home lights |
| `src/engine/performance.js` | Caches projected labels until the camera or selected label options change |
| `src/scene/scene.json` | Committed map geometry from the authoring step |
| `src/scene/city.ts`, `types.ts` | Typed configuration: styles, seasons, legend, notes, credits |
| `src/scene/cameras.ts` | Camera presets: Cinematic, Bird's-eye, street views, Green space, legend fly-tos |
| `src/scene/planting.ts` | Tree rules by species: shape, colours and season tints |
| `src/scene/houses.ts`, `houses/` | House inventory derived from `scene.json` and the plot table: footprints, storeys, roofs, parts, drives |
| `src/scene/vehicles.ts`, `journeys.ts` | Car pool, parked cars and pedestrians as data, and the deterministic timetables built from them |
| `src/scene/validate.ts` | Configuration checks (seasons, sub-seasons, cameras, months) |
| `src/scene/seasonKey.ts` | Composes the season string sent to the workers |
| `tests/` | Node test runner suites (see Checks) |
| `docs/` | `map.md` (map and corrections), `houses.md` (house inventory method), `research.md` (sources and findings) |
| `tools/map/` | Map authoring: `prepare.py`, `corrections.json`, `lamps.py`, `preview.py`, `plan.py` and `plan.json` (the 2016 site plan's garages, parcels and south boundary), `plan-nudge.mjs`, `sync-legend.mjs` (writes the legend rows of `index.html` from `city.ts` and `src/scene/legendIcons.ts`) |
| `tools/audit-public.mjs`, `public-assets.json` | Public-asset allowlist and deployment audit |
| `tools/render.mjs`, `qa.mjs`, `icons.mjs`, `render-social.mjs` | Screenshot checks, a small Chrome driver for scripted QA (see its header), raster icons, social images |
| `vendor/pocket-city/` | Pocket City kit and map scripts with licence and `NOTICE.md` (kit files are never edited) |
| `public/` | Only allowlisted runtime assets (including `site-plan.webp`, the plan opened from Notes → The development), `CNAME`, `.nojekyll`, robots and sitemap |
| `.github/workflows/` | PR checks and GitHub Pages deployment |
| `PLAN.md`, `DOCS.md` | The project plan and the original brief |

## Houses and journeys

The 68 homes are individual replicas assembled from shared components with per-house details, with garages, garden lawns, brown close-board fences and (at night) lit windows, on block-paved estate roads with no footways (only Mulberry Lane has pavements, beside the main road); [docs/houses.md](docs/houses.md) records the method and what is verified or inferred, [docs/map.md](docs/map.md) the map data and reconciliation, and [docs/research.md](docs/research.md) the sources. A small pool of residents' cars is parked on drives and kerbs; a few make staggered journeys from their driveways through the estate, clockwise round the Butt Lane mini-roundabout and off the edge of the scene, then return and park in the same spot. Traffic keeps left, with white front and yellow rear plates. A handful of anonymous pedestrians follow the footways and the lane north of Little Beck, where every walker has a small dog on a lead (golden, black, cream or brown), trotting beside them. Aspen Lane has no road markings; only Butt Lane keeps its dashed centre line.

## Private sources

The supplied screenshots, research downloads, OpenStreetMap extracts, the Python environment and the reference copy of the Pocket City skill stay local in the ignored `artifacts/`, `data/` and `.venv/` directories (and screenshots from `npm run render` in `shots/`). Nothing in `src/` imports from them, the dev server refuses to serve them, and a clean checkout builds without them. `tools/public-assets.json` lists every intentional public asset; `npm run audit` fails if anything else lands in `public/`, and `npm run audit -- --dist` fails if the build contains private reference paths or address data such as house numbers.

## GitHub Pages

1. Push `main` to `https://github.com/trovster/mulberries.git`.
2. In Settings → Pages, choose **GitHub Actions** as the source.
3. Set the custom domain to **mulberries.trovster.com** in the Pages settings. A `CNAME` file alone does not configure an Actions deployment; see [managing a custom domain](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site).
4. In DNS, add a `CNAME` record `mulberries` pointing to **trovster.github.io**.
5. Enable **Enforce HTTPS** once the certificate is ready.
6. If the first push happened before Pages was configured, run **Deploy The Mulberries** from the Actions tab.

`check.yml` runs `npm ci`, type checking, tests, the build and the deployment audit on pull requests and pushes to `main`. `pages.yml` runs the same on `main` and manual dispatch, then publishes only `dist/` through the `github-pages` environment. The repository `CNAME` and `public/CNAME` (copied into `dist/`) both say `mulberries.trovster.com`.

## Credits and licences

- [Pocket City](https://april-zhu.com/pocketcity) by April Zhu, under the PolyForm Noncommercial License 1.0.0; its drawing kit builds on Tolga Cohce's iso-figure (MIT). See `vendor/pocket-city/LICENSE` and `vendor/pocket-city/NOTICE.md`.
- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
- Season months follow the [Met Office](https://www.metoffice.gov.uk) meteorological seasons.
- North East Lincolnshire Council planning documents were read for research only and are not redistributed, with one exception: the Palmleaf Architects site plan (revision O, from the planning file) is shown as `public/site-plan.webp` (converted from `docs/site-plan-rev-o.png`) in the Notes, so visitors can see what the garages and parcels were read from.

This is a personal, non-commercial project and must stay that way, because of the Pocket City licence.
