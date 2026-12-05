# Map geometry: authoring and reconciliation

`src/scene/scene.json` is the committed, corrected map (OpenStreetMap, ODbL, plus the explicit local fixes in
`tools/map/corrections.json`). Ordinary builds only read that file. Fetching and shapely preparation are explicit
authoring steps that are never run in CI.

## Regenerating `scene.json`

```sh
uv venv --python 3.12 .venv && uv pip install --python .venv/bin/python shapely   # once
.venv/bin/python -I tools/map/prepare.py            # reuses data/map/osm.json (same as `npm run map`; never run in CI)
.venv/bin/python -I tools/map/prepare.py --fetch    # re-download OSM first (Overpass; retries other servers)
.venv/bin/python -I tools/map/preview.py src/scene/scene.json data/map/preview.svg --px 1300 --ids && rsvg-convert data/map/preview.svg -o data/map/preview.png
```

`prepare.py` runs, in order: vendored `fetch_osm.py` (only if needed) -> `plot.py` -> tag overrides on a copy of the
OSM extract (`data/map/osm-patched.json`) -> vendored `prep.py --drive left` (`data/map/scene.raw.json`) -> every
correction below (including the lamps) -> asserts -> `src/scene/scene.json`. Intermediates live in `data/map/` (ignored); the vendored
scripts in `vendor/pocket-city/scripts/` are unmodified. The script asserts that no building is cut by the square,
no building lies outside the estate zone, "Mullberry" and grit bins/Cloverdale are absent.

`tools/map/preview.py --enu` draws north-up; `--ids` labels buildings. The overlay of the scene on the aerial used to
position the corrections is not shipped (the aerial is ignored reference material).

## The plot

| | |
|---|---|
| Centre | 53.54825, -0.167662 |
| Side | 250 m |
| Rotation | -8 degrees (`meta.rotation`; what `plot.py auto` chooses: Mulberry Lane runs along the square's x axis) |
| Driving | left (`--drive left`) |
| OSM extract | centre 53.54765, -0.16783, 420 m (+60% margin), fetched 2026-12-05 |

Why: the whole estate (every dwelling at least 8.5 m inside the edge), the northern green with its beck on the north
and west, the basin, the eastern hedge/footpath/drain and the Butt Lane mini-roundabout all fit. Butt Lane runs off
the west edge (about 37 m west of the roundabout) and off the south edge (about 115 m of lane, past the south-west
houses), so cars can leave the scene along either arm. The north arm of the roundabout is a footpath, not a road (see
corrections). Cloverdale Care Home lies 0.2 m outside the south edge, so it is not in the scene at all.

## Scene structure

Units are metres. Origin = plot centre. `x` is right, `y` is up, `z` is up; never mirrored. The scene is the
east/north frame turned by `-meta.rotation` (+8 degrees counter-clockwise): `meta.north` = [-0.139, 0.990] and east =
[0.990, 0.139] in scene coordinates. Corners are at +-125. `meta.origin` + `corrections.json` use ENU (east, north
metres) from a fixed origin (53.5481, -0.16785), converted by the script.

| Key | Contents |
|---|---|
| `buildings` | `{id, ring, holes?, kind, type, lv?, min, obb:{c,ax,L,W,fill}, street, house?, dw, estate, added?, estimated?}`. `id` is OSM `w<id>` (stable); added garages are `gwN`, `gaN`, `gsN`, `gmN`, `gpN`. `dw` = dwellings (1 per OSM house footprint, 0 for garages). No house numbers, addresses or names are carried (see Privacy below). `house` = detached / semi-detached / terraced (OSM). `obb` is the oriented bounding box (centre, long-axis unit vector, length, width). No heights or levels are mapped. |
| `roads` | carriageway polygons (rings; `[outer, holes...]`); `paths`: pavements and footways; `walk`: empty |
| `lawns` | `{kind, r}`: `grass` (the green), `wood`, `park`, `basin` (pale oval, added) |
| `water` | polygons: Little Beck (north, west), the eastern drain, one OSM drain at the north-east; `quay`/`quayShade`/`shore` emptied on purpose |
| `trees` | `[x, y, speciesIndex, heightMetres-as-string]`; `species`: `Green tree` (cluster and scattered, estimated), `Green tree (spreading)` (the lone rounded tree east of the cluster), `Hedge`, `Beck tree`, `Woodland`/`Park tree` (prep's illustrative fill outside the estate) |
| `hedges` | polyline of the eastern hedge (`p`, `height`, `width`) for a continuous hedge mesh; the same line is also seeded with `Hedge` trees |
| `streets` | named centrelines: Mulberry Lane, Maple Walk, Aspen Lane, Apple Tree Lane, Walnut Lane, Butt Lane (`{name, p}`) |
| `routes` | `{kind: ped\|car\|bike, name, p}`. Cars: 2 edge-to-edge Butt Lane trips from prep (west arm <-> south arm). Pedestrians on every pavement and footway, plus the estimated `Green walk (estimated)` across the green. Driveway journeys are for the later agents. |
| `furniture` | 26 illustrative street lamps `{k:'lamp', x, y}` (see Street lamps); any lamp stops the kit adding its own |
| `centerlines` | prep's lane line (Butt Lane only); `markings`, `pois`, `boats`, `sand`, `rails`: empty |
| `corrections` | provenance list of every correction applied, with `estimated` flags |

## Corrections (all in `tools/map/corrections.json`, each with a reason)

- **Name**: way 473308285 "Mullberry Lane" -> "Mulberry Lane" (applied to the OSM copy so every street name, route and
  centreline carries it). The `addr:street` tag is only used to give each building its street name, spelt Mulberry Lane.
- **Roads that are footpaths**: ways 83290045 (the lane north of the roundabout and the track along the green's north
  edge; aerial shows a ~3 m track, the neighbouring ways are Laceby Footpath 110), 586063896, 586063897, 1290946578
  (Footpath 110 at the north-east corner) were `highway=unclassified` and drawn as 7 m roads; now 3 m footways.
- **Removed buildings** (non-estate, outside the estate zone polygon): w404269383 (house/outbuilding on Butt Lane, 35
  m²), w1362922958 (shed, 33 m²), w1362922961 (outbuilding, 140 m²), w1362922962 (kennels, 202 m²;
  the first three are the plots west of Butt Lane). Cloverdale Care Home (w670995797) is explicitly listed for removal;
  it falls outside the square, so nothing is drawn. Further buildings in the OSM extract (e.g. the substation) are not
  inside the square.
- **Water-treatment/pumping block**: not mapped as a building in OSM (the green's outline simply wraps round it), so
  nothing needed removing; a grass patch (`pump-fill`) fills the notch so the green is continuous. No grit bins are in
  the scene (OSM has one far outside the plot; prep does not draw them).
- **Little Beck**: added as water along the north edge (3.0 m) and the west edge (2.4 m) of the green, estimated from
  the aerial; **Eastern drain** 1.6 m beside the eastern footpath. Water is cut out of lawns and pavements. Beck-side
  scrub: 32 `Beck tree`s along the west bank and at the north-east corner.
- **Eastern hedge**: 76 small `Hedge` trees (3.2 m, 2.4 m apart) between the footpath and the drain, plus `scene.hedges`.
- **Green space**: tree cluster (13 slender broadleaf, 10-12.4 m, centre ENU (-39, 49), radius 7.5 m) after the Street
  View from Walnut Lane; 9 scattered trees (a lone spreading tree (species `Green tree (spreading)`) east of the cluster, saplings by the pump compound,
  young trees on the green). All `estimated`. Pale oval basin added as a `basin` lawn. A pedestrian route across the
  green.
- **Garages**: 23 detached garage-size gable roofs visible in the aerial but not in OSM, added as 5.2 x 3.4 m `garage`
  buildings (0 dwellings), `estimated`. Position is +/-3 m (tilted imagery); drop any that the house inventory rejects.

Estate buildings seen but not added: porches, attached garages, rear extensions and conservatories (they belong in the
per-house inventory), and a few tiny sheds. Dwellings missing from OSM: none found; the per-street counts below match the planning documents.

## Reconciliation

OSM maps one polygon per home (semis and terraces are split) with a `house` tag, so dwellings = footprints. The aerial
roof pattern agrees (pairs of gables for semis, a continuous row of narrow gables for the Mulberry Lane terrace), and the
planning documents give the same total.

| Street | Dwellings |
|---|---|
| Mulberry Lane | 17 |
| Maple Walk | 14 |
| Aspen Lane | 7 |
| Apple Tree Lane | 20 |
| Walnut Lane | 10 |
| **Total** | **68** |

Counts use the street in the OSM address tag, not the nearest road: two Mulberry Lane homes sit on the Apple Tree Lane
loop.

Street centrelines in the scene: Mulberry Lane (187 m), Maple Walk (59 m), Aspen Lane (78 m), Apple Tree Lane
(101 m), Walnut Lane (152 m), Butt Lane (123 m, through the mini-roundabout where Mulberry Lane joins).

### Buildings kept (68 dwellings)

| Scene id | OSM id | Street | Type | Footprint m² | Dwellings |
|---|---|---|---|---|---|
| w1362614004 | way/1362614004 | Apple Tree Lane | semi-detached | 51.7 | 1 |
| w1362613984 | way/1362613984 | Apple Tree Lane | semi-detached | 51.88 | 1 |
| w1362614003 | way/1362614003 | Apple Tree Lane | detached | 83.05 | 1 |
| w1362614002 | way/1362614002 | Apple Tree Lane | detached | 85.3 | 1 |
| w1362613983 | way/1362613983 | Apple Tree Lane | semi-detached | 50.49 | 1 |
| w1362614001 | way/1362614001 | Apple Tree Lane | semi-detached | 50.53 | 1 |
| w1362613982 | way/1362613982 | Apple Tree Lane | semi-detached | 54.88 | 1 |
| w1362614000 | way/1362614000 | Apple Tree Lane | semi-detached | 55.01 | 1 |
| w1362614783 | way/1362614783 | Apple Tree Lane | house | 75.87 | 1 |
| w1362614780 | way/1362614780 | Apple Tree Lane | semi-detached | 77.53 | 1 |
| w1362614782 | way/1362614782 | Apple Tree Lane | semi-detached | 77.57 | 1 |
| w1362614781 | way/1362614781 | Apple Tree Lane | detached | 100.1 | 1 |
| w1362614588 | way/1362614588 | Apple Tree Lane | semi-detached | 47.06 | 1 |
| w1362614591 | way/1362614591 | Apple Tree Lane | semi-detached | 47.04 | 1 |
| w1362614592 | way/1362614592 | Apple Tree Lane | semi-detached | 32.81 | 1 |
| w1362614587 | way/1362614587 | Apple Tree Lane | semi-detached | 32.77 | 1 |
| w1362614593 | way/1362614593 | Apple Tree Lane | semi-detached | 35.72 | 1 |
| w1362614586 | way/1362614586 | Apple Tree Lane | semi-detached | 35.73 | 1 |
| w1362614585 | way/1362614585 | Apple Tree Lane | semi-detached | 58.43 | 1 |
| w1362614594 | way/1362614594 | Apple Tree Lane | semi-detached | 58.35 | 1 |
| w1362613996 | way/1362613996 | Aspen Lane | semi-detached | 53.64 | 1 |
| w1362613987 | way/1362613987 | Aspen Lane | semi-detached | 53.61 | 1 |
| w1362613995 | way/1362613995 | Aspen Lane | semi-detached | 53.22 | 1 |
| w1362613988 | way/1362613988 | Aspen Lane | semi-detached | 53.19 | 1 |
| w1362613994 | way/1362613994 | Aspen Lane | detached | 127.94 | 1 |
| w1362613992 | way/1362613992 | Aspen Lane | detached | 126.63 | 1 |
| w1362613993 | way/1362613993 | Aspen Lane | detached | 80.95 | 1 |
| w1362614005 | way/1362614005 | Maple Walk | semi-detached | 68.37 | 1 |
| w1362613991 | way/1362613991 | Maple Walk | semi-detached | 68.56 | 1 |
| w1362614006 | way/1362614006 | Maple Walk | detached | 70.21 | 1 |
| w1362613998 | way/1362613998 | Maple Walk | semi-detached | 67.05 | 1 |
| w1362613990 | way/1362613990 | Maple Walk | semi-detached | 67.18 | 1 |
| w1362613999 | way/1362613999 | Maple Walk | semi-detached | 71.7 | 1 |
| w1362613985 | way/1362613985 | Maple Walk | semi-detached | 71.58 | 1 |
| w1362613997 | way/1362613997 | Maple Walk | semi-detached | 64.59 | 1 |
| w1362613986 | way/1362613986 | Maple Walk | semi-detached | 64.68 | 1 |
| w1362613989 | way/1362613989 | Maple Walk | semi-detached | 49.43 | 1 |
| w1362614007 | way/1362614007 | Maple Walk | semi-detached | 49.45 | 1 |
| w1362614008 | way/1362614008 | Maple Walk | detached | 69.78 | 1 |
| w1362614009 | way/1362614009 | Maple Walk | detached | 75.66 | 1 |
| w1362614010 | way/1362614010 | Maple Walk | detached | 81.63 | 1 |
| w1362614602 | way/1362614602 | Mulberry Lane | semi-detached | 79.95 | 1 |
| w1362614589 | way/1362614589 | Mulberry Lane | semi-detached | 45.97 | 1 |
| w1362614613 | way/1362614613 | Mulberry Lane | semi-detached | 80.02 | 1 |
| w1362614590 | way/1362614590 | Mulberry Lane | semi-detached | 46.02 | 1 |
| w1362614595 | way/1362614595 | Mulberry Lane | terraced | 50.44 | 1 |
| w1362614596 | way/1362614596 | Mulberry Lane | terraced | 50.4 | 1 |
| w1362614597 | way/1362614597 | Mulberry Lane | terraced | 50.38 | 1 |
| w1362614598 | way/1362614598 | Mulberry Lane | terraced | 50.34 | 1 |
| w1362614612 | way/1362614612 | Mulberry Lane | terraced | 50.31 | 1 |
| w1362614611 | way/1362614611 | Mulberry Lane | detached | 46.72 | 1 |
| w1362614601 | way/1362614601 | Mulberry Lane | semi-detached | 68.26 | 1 |
| w1362614610 | way/1362614610 | Mulberry Lane | semi-detached | 68.35 | 1 |
| w1362614600 | way/1362614600 | Mulberry Lane | semi-detached | 50.74 | 1 |
| w1362614609 | way/1362614609 | Mulberry Lane | semi-detached | 50.7 | 1 |
| w1362614599 | way/1362614599 | Mulberry Lane | semi-detached | 64.66 | 1 |
| w1362614608 | way/1362614608 | Mulberry Lane | semi-detached | 64.66 | 1 |
| w1362614607 | way/1362614607 | Mulberry Lane | detached | 85.49 | 1 |
| w1362614619 | way/1362614619 | Walnut Lane | detached | 72.25 | 1 |
| w1362614603 | way/1362614603 | Walnut Lane | semi-detached | 57.35 | 1 |
| w1362614618 | way/1362614618 | Walnut Lane | semi-detached | 57.3 | 1 |
| w1362614604 | way/1362614604 | Walnut Lane | semi-detached | 64.96 | 1 |
| w1362614617 | way/1362614617 | Walnut Lane | semi-detached | 65.08 | 1 |
| w1362614605 | way/1362614605 | Walnut Lane | semi-detached | 69.05 | 1 |
| w1362614616 | way/1362614616 | Walnut Lane | semi-detached | 69.07 | 1 |
| w1362614606 | way/1362614606 | Walnut Lane | semi-detached | 82.84 | 1 |
| w1362614615 | way/1362614615 | Walnut Lane | semi-detached | 82.84 | 1 |
| w1362614614 | way/1362614614 | Walnut Lane | detached | 108.49 | 1 |

### Added (estimated, from the aerial)

| Scene id | Street (nearest) | Type | Footprint m² |
|---|---|---|---|
| gw1 | Walnut Lane | garage | 17.68 |
| gw2 | Walnut Lane | garage | 17.68 |
| gw3 | Walnut Lane | garage | 17.68 |
| gw4 | Walnut Lane | garage | 17.68 |
| gw5 | Walnut Lane | garage | 17.68 |
| gw6 | Walnut Lane | garage | 17.68 |
| ga1 | Apple Tree Lane | garage | 17.68 |
| ga2 | Mulberry Lane | garage | 17.68 |
| ga3 | Mulberry Lane | garage | 17.68 |
| ga4 | Apple Tree Lane | garage | 17.68 |
| ga5 | Apple Tree Lane | garage | 17.68 |
| ga6 | Apple Tree Lane | garage | 17.68 |
| ga7 | Apple Tree Lane | garage | 17.68 |
| gs1 | Apple Tree Lane | garage | 17.68 |
| gs2 | Apple Tree Lane | garage | 17.68 |
| gs3 | Apple Tree Lane | garage | 17.68 |
| gm1 | Mulberry Lane | garage | 17.68 |
| gm2 | Mulberry Lane | garage | 17.68 |
| gm3 | Maple Walk | garage | 17.68 |
| gm4 | Apple Tree Lane | garage | 17.68 |
| gm5 | Apple Tree Lane | garage | 17.68 |
| gp1 | Mulberry Lane | garage | 17.68 |
| gp2 | Aspen Lane | garage | 17.68 |

## Street lamps (illustrative)

The kit puts a lamp every 24 m along every pedestrian route when a scene has no mapped lamps. Here that would light the
green's north track, the north footway and the walk across the green, none of which are lit, so the lamps are explicit:
26 slim columns in `scene.furniture` (`{k: 'lamp', x, y}`), which makes the kit skip its automatic ones. They stand at the
back of the footway on the five estate streets and the Butt Lane approach only, about 27 m apart, alternating sides where
both sides have a footway, and clear of drive mouths (checked against the derived driveways), junction corners and the
mini-roundabout. **They are illustrative, not surveyed**; the real lamp positions are unknown.

The positions live in `tools/map/corrections.json` (`furniture`, ENU like every other correction) and `prepare.py` only
converts them and asserts each is on a footway and outside every building. `tools/map/lamps.py` proposes them from the
`streets` centrelines and footway polygons in `scene.json`; it needs `data/map/drives.json` (drives dumped from the
inventory, ignored) and rewrites only the `furniture` block. Re-run it only if streets, footways or houses move:

```sh
node -e "import('./src/scene/houses.ts').then(({driveways}) => require('node:fs').writeFileSync('data/map/drives.json', JSON.stringify(driveways.map(d => ({id: d.houseId, polygon: d.polygon})))))"
.venv/bin/python -I tools/map/lamps.py && .venv/bin/python -I tools/map/prepare.py
```

## Privacy: what the scene carries

`src/scene/scene.json` is bundled into the shipped JavaScript, so it holds geometry and public street names only.
`prepare.py` does not copy `addr:housenumber`, any other `addr:*` tag, or OSM `name` tags of buildings into it (they stay
in the ignored `data/map/` files), and `tools/audit-public.mjs --dist` fails if `addr:`, `housenumber` or a `num:"7"`
style field appears in `dist/`. Buildings are identified by OSM way id (`w<id>`) and by street. The OSM extract's
house-number tags are used while preparing only to confirm the dwelling count.

## Uncertain

- All corrections marked `estimated` come from a slightly tilted aerial and one Street View image: +/-3 m.
- Little Beck's exact channel, the beck-side scrub width and the hedge line are indicative.
- The garages' footprints and angles are guesses; whether a given roof is a garage or part of a house is a judgement.
- The woodland across Butt Lane (west) and the allotment strip are prep's illustrative fill of OSM wood polygons.
- Street lamp positions are illustrative (see above).
- OSM has no building heights, storeys or roof shapes here: all of that is for the house inventory.
