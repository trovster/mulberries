# The Mulberries Pocket City

## Summary

Build an interactive miniature of The Mulberries, Laceby, following `DOCS.md`, the supplied Pocket City skill and all three reference screenshots. Preserve Pocket City’s warm paper, fine ink and illustrated isometric style.

Use the office repository’s project and hosting approach: Vite, TypeScript, Node 24, Flock locally, and GitHub Actions deploying to GitHub Pages.

## Scene and interactions

- Include Mulberry Lane, Maple Walk, Aspen Lane, Apple Tree Lane and Walnut Lane, reaching the complete Butt Lane roundabout. Fit a square around the estate, northern green space and beck with enough margin to keep every included house whole.
- Exclude the care home, water treatment block and yellow grit bins. Reproduce the northern tree cluster, scattered trees, eastern hedge and Little Beck.
- Create a house-by-house inventory with stable identifiers, footprints, storeys, roof shapes and orientations, extensions, garages, porches, windows, doors and driveway positions. Model individual replicas using shared construction components and per-house details.
- Research from the supplied screenshots, [developer material](https://www.snapeproperties.co.uk/blog/2019/3/14/the-mulberries), planning drawings and public exterior photographs. Match verified features; document inferred rear and side details.
- Use OpenStreetMap geometry with explicit local corrections and additions. Correct its current [“Mullberry Lane” spelling](https://www.openstreetmap.org/way/473308285) for display. Reconcile mapped buildings against the house inventory so “all houses” counts dwellings, including those sharing footprints.
- Add permanent parked cars and a small pool making staggered journeys from driveways through the estate and clockwise around the roundabout. Cars disappear beyond the Butt Lane scene boundary, later return and park. Use left-hand traffic, white front plates and yellow rear plates.
- Include a few anonymous pedestrians following pavements and safe routes through the green.
- Provide Spring, Summer, Autumn and Winter, with distinct foliage, ground colours and clothing. Snow is an optional winter state, disabled when leaving winter.
- Provide Cinematic, Bird’s-eye, five street views and a tree-focused Green Space view. Include drag, pinch, zoom, reset, pause and keyboard controls.
- Include a clickable legend for homes, streets, trees/green space and Little Beck, plus field notes and source credits. Honour reduced-motion preferences without automatically restarting animation when changing views.

## Project, assets and deployment

- Vendor the required Pocket City runtime and preparation scripts into tracked source, preserving their licence and attribution. Builds must work without the ignored reference artifacts or a globally installed skill.
- Use typed scene configuration for individual houses, planting, camera presets, parked vehicles and connected driveway journeys. Retain the kit’s worker renderer and extend its traffic system for complete journeys.
- Keep curated geometry and configuration in Git. Keep original screenshots, research downloads, intermediate extracts and machine settings ignored. Map fetching and Python/Shapely preparation are explicit authoring steps; ordinary builds and deployment use committed scene data.
- Register a Flock-managed Node site with HTTPS at `mulberries.trovster.test`. Store host, port and HMR overrides in ignored `.env.local`; keep production configuration independent of local settings.
- Follow the office repository’s public-asset allowlist and deployment audit. Block reference directories from the development server and verify they cannot enter `dist/`.
- Generate a matching house-and-tree SVG favicon, ICO/PNG fallbacks, Apple touch icon and manifest icons.
- Generate social artwork from the actual miniature: OG **1200 × 630**, square **1200 × 1200**, and story **1080 × 1920**. Use a fixed summer scene and camera for repeatable exports, with the project title and domain.
- Add static title, description, canonical URL, Open Graph/Twitter metadata, image dimensions and alt text, theme colour, robots file and sitemap.
- Use `trovster/mulberries`, with PR checks and deployment on `main` or manual dispatch. Run installation, type checking, tests, build and deployment audit before publishing only the static output.
- Configure Pages for `mulberries.trovster.com`, point its DNS CNAME to `trovster.github.io`, and enable HTTPS. Configure the domain in Pages settings; a repository CNAME file alone does not configure an Actions deployment. [GitHub documentation](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site)

## Validation

- Compare the complete estate and every street against references; verify every inventoried dwelling renders and excluded structures are absent.
- Inspect six rotation angles, Bird’s-eye and street close-ups for roof direction, proportions, overlapping parts and missing surfaces.
- Render every season and winter snow; verify snow visibility, legend targets and camera framing.
- Test driveway departures, roundabout direction, connected return journeys, parked-car occupancy, pause/resume and deterministic rendering across workers.
- Check desktop and mobile layouts, touch and keyboard controls, reduced motion, loading failures and browser console errors.
- Verify a clean checkout builds without private artifacts; inspect generated icons and social images; validate asset dimensions, production URLs and deployment contents.
- Smoke-test the Flock URL and deployed HTTPS site.

## Confirmed defaults

- Individual house replicas, with documented approximations where references are unavailable.
- Cars and a few pedestrians.
- Repository: `trovster/mulberries`.
- Initial season follows the current month in `Europe/London`; winter starts without snow.
- Personal, non-commercial project retaining Pocket City and OpenStreetMap attribution.
- One static page with no backend or public API.
