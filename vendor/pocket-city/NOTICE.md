# Vendored Pocket City

This directory holds parts of **Pocket City** by April Zhu, copied into this repository so that builds and deployment
work without the ignored `artifacts/` reference copy or a globally installed skill.

- Source: Pocket City skill, <https://april-zhu.com/pocketcity>
- Copied: 2026-12-05
- Licence: PolyForm Noncommercial License 1.0.0 (<https://polyformproject.org/licenses/noncommercial/1.0.0>), with the
  MIT notice for Tolga Cohce's iso-figure (on which the drawing kit builds) kept in `LICENSE`. This project is personal and
  non-commercial. Map data © OpenStreetMap contributors (ODbL).
- Required Notice: Copyright (c) 2026 April Zhu (Pocket City and Pocket Nature).

## What is vendored

| File here | Copied verbatim from the skill |
| --- | --- |
| `LICENSE`, `README.md` | `LICENSE`, `README.md` |
| `kit/projection.js`, `kit/models.js`, `kit/streetFigures.js`, `kit/city.js`, `kit/foliage.js`, `kit/painter.js` | `assets/kit/*.js` |
| `scripts/` | Map preparation scripts (`fetch_osm.py`, `prep.py`, `plot.py`, `walks.py`), vendored by the map-authoring step. Any local changes are described in `docs/map.md`. |

The kit files are **never edited**. Anything we add is written in our own files and concatenated around them by
`src/engine/source.ts`.

## Files in this repository derived from Pocket City

| File | Derived from | Changes |
| --- | --- | --- |
| `index.html` | `assets/template.html` (markup) | Static head metadata (title, description, canonical, robots, theme colour, `en-GB`); occasion menu removed; place text, legend rows and footer set for The Mulberries; module script instead of inline text blocks. |
| `src/style.css` | `assets/template.html` (`<style>`) | Moved to its own file, otherwise unchanged. |
| `src/main.ts` | `assets/page.js` | Typed TypeScript port with the same worker pool, fallback renderer, frame scheduling, phone profile and controls. Changes: reduced motion never restarts the animation when changing views and reacts to the preference changing; loading-failure messages for scene/config errors; no runtime page-title override; tolerant of a missing occasion menu; `window.__pocket` debug handle (set view/season/camera/time) for scripted renders. |
| `src/engine/source.ts` | `scripts/build.py` (block order) and `assets/page.js` (worker assembly) | Loads the vendored kit with Vite `?raw` imports and assembles the worker script in the kit's order: projection, models, streetFigures, data, houses, city, journeys, foliage, painter. |
| `src/engine/houses.js` | `landmarks.js` slot (`references/landmarks.md`) | Our worker-side extension in the kit's `landmarks` position; defines `LANDMARKS` and `CITY_EXTRA`. |
| `src/engine/journeys.js` | none (extension) | Our worker-side extension after `city.js`, for driveway-to-roundabout car journeys. |
| `src/scene/types.ts` | `references/city-json.md` | Types for the city configuration fields this project uses. |
| `src/scene/city.ts` | `references/city-json.md` and the example `city.json` files | The Mulberries configuration, written as typed TypeScript instead of JSON. |
| `src/scene/validate.ts` | `scripts/build.py` (`check_city`) | Same checks ported to TypeScript, plus rules for sub-seasons, months and view ids. |
| `tools/render.mjs` | `scripts/render.mjs` | Drives the page through `window.__pocket` with fixed time, reduced-motion emulation, `vite preview` start-up and error exit codes. |
| `tools/map/*` | `scripts/` | Map-authoring helpers; see `docs/map.md`. |
