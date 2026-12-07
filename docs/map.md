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
correction below (including the lamps) -> asserts -> `src/scene/scene.json`. Before prep, `osm_removals` drops OSM ways (the east footpaths and drain) from the patched copy, `no_sidewalk` tags the spur streets `sidewalk=no` and `osm_trims` shortens one (the north-east track). Intermediates live in `data/map/` (ignored); the vendored
scripts in `vendor/pocket-city/scripts/` are unmodified. The script asserts that no building is cut by the square,
no building lies outside the estate zone, "Mullberry" and grit bins/Cloverdale are absent.

`tools/map/preview.py --enu` draws north-up; `--ids` labels buildings. The overlay of the scene on the aerial used to
position the corrections is not shipped (the aerial is ignored reference material).

## The plot

| | |
|---|---|
| Centre | 53.548145, -0.167679 (a 0.5 m east, 11.5 m south shift of the old 53.54825, -0.167662 plot, a multiple of the house grid's 0.5 m cell) |
| Side | 228 m (was 250 m) |
| Rotation | -8 degrees (`meta.rotation`; what `plot.py auto` chooses: Mulberry Lane runs along the square's x axis) |
| Driving | left (`--drive left`) |
| OSM extract | centre 53.54765, -0.16783, 420 m (+60% margin), fetched 2026-12-05 |

Why: the estate, the northern green with its beck and track, the eastern hedge and the Butt Lane mini-roundabout fill the
square with a small margin; the page fits its default zoom to `meta.size`, so the model reads about 10% larger. Every
dwelling is more than 4 m inside the edge (a test asserts it). The binding edges are the west
one, 17 m beyond the roundabout's centre (a 12 m stub of Butt Lane beyond the ring, enough for cars to fade out clear of
it: `positionAt` fades the last 6 m to the edge), and the east one, which the hedge's south end sits 1.5 m inside. Butt
Lane's south arm leaves through the south edge. Because corrections are ENU metres from a fixed origin, moving the plot
only changes `plot`: every other scene coordinate shifts by the same vector, so the hard-coded cameras tied to a spot on
the ground (the street, Green space and legend views in `src/scene/cameras.ts`) moved by (-0.5, +11.5) and the
plate-centred ones (Cinematic, Bird's-eye, the social-image cameras) did not. Keep a plot move a multiple of 0.5 m: the
house inventory routes its drives on a 0.5 m grid anchored to the plot centre, and an odd shift reroutes some of them. The
north arm of the roundabout is a footpath, not a road (see corrections). Cloverdale Care Home lies outside the plot.

## Scene structure

Units are metres. Origin = plot centre. `x` is right, `y` is up, `z` is up; never mirrored. The scene is the
east/north frame turned by `-meta.rotation` (+8 degrees counter-clockwise): `meta.north` = [-0.139, 0.990] and east =
[0.990, 0.139] in scene coordinates. Corners are at +-114 (the 228 m plot). `meta.origin` + `corrections.json` use ENU (east, north
metres) from a fixed origin (53.5481, -0.16785), converted by the script.

| Key | Contents |
|---|---|
| `buildings` | `{id, ring, holes?, kind, type, lv?, min, obb:{c,ax,L,W,fill}, street, house?, dw, estate, added?, estimated?}`. `id` is OSM `w<id>` (stable); added garages are `gwN`, `gaN`, `gsN`, `gmN`, `gpN`. `dw` = dwellings (1 per OSM house footprint, 0 for garages). No house numbers, addresses or names are carried (see Privacy below). `house` = detached / semi-detached / terraced (OSM). `obb` is the oriented bounding box (centre, long-axis unit vector, length, width). No heights or levels are mapped. |
| `roads` | carriageway polygons (rings; `[outer, holes...]`); `paths`: footways (Mulberry Lane's and Butt Lane's pavements, and the footpaths; the four spur streets have none); `walk`: empty; `pave`: the block-paved part of `roads`: Maple Walk (to and round its bend), Walnut Lane and Apple Tree Lane; Mulberry Lane, Butt Lane and Aspen Lane are tarmac (see Surfaces) |
| `lawns` | `{kind, r}`: `grass` (the green), `wood`, `park`, `basin` (pale oval, added), `verge` (added patches: Walnut junction, east strip and field, roundabout green). The kit draws every kind in the same grass colour. The house inventory treats `grass`, `wood`, `park`, `basin` as public green its drives and gardens route around, so the added patches are `verge`, which it ignores |
| `water` | polygons: Little Beck (north only, south of the track); `quay`/`quayShade`/`shore` emptied on purpose |
| `trees` | `[x, y, speciesIndex, heightMetres-as-string]`; `species`: `Green tree` (cluster and scattered, estimated), `Green tree (spreading)` (the lone rounded tree east of the cluster), `Hedge`, `Beck tree`, `Woodland`/`Park tree` (prep's illustrative fill outside the estate) |
| `hedges` | polylines of the eastern, western and Aspen Lane north hedges (`p`, `height`, `width`, and `border: true` on the last: a garden boundary) for a continuous hedge mesh (nothing draws it yet); the same lines are also seeded with `Hedge` trees (the western one has one gap, plot-01's drive) |
| `streets` | named centrelines: Mulberry Lane, Maple Walk, Aspen Lane, Apple Tree Lane, Walnut Lane, Butt Lane (`{name, p}`) |
| `routes` | `{kind: ped\|car\|bike, name, p}`. Cars: 2 edge-to-edge Butt Lane trips from prep (west arm <-> south arm). Pedestrians on Mulberry Lane's and Butt Lane's pavements and along the edges of the four spur streets (two routes each, one per side, on the shared surface), plus the `Beck lane walk`, the stretch of the mapped lane north of Little Beck (nobody walks across the green). Driveway journeys are for the later agents. |
| `furniture` | 26 street lamps `{k:'lamp', x, y}` (25 illustrative, see Street lamps, plus one hand-placed; any lamp stops the kit adding its own) and one large bench `{k:'bench-large', x, y, a}` in the roundabout green (`a` = the direction it faces, scene degrees; the kit's own `bench` is a fixed 1.6 m slab facing south, so `src/engine/journeys.js` section 2c draws this one, about 1.8 times the size, with its own depth sorting and shadow). Hand-placed items carry a `reason` in corrections.json and survive a re-run of `lamps.py` |
| `centerlines` | prep's lane line (Butt Lane only; Aspen Lane has none); `markings`, `pois`, `boats`, `sand`, `rails`: empty |
| `corrections` | provenance list of every correction applied, with `estimated` flags |

## Corrections (all in `tools/map/corrections.json`, each with a reason)

- **Name**: way 473308285 "Mullberry Lane" -> "Mulberry Lane" (applied to the OSM copy so every street name, route and
  centreline carries it). The `addr:street` tag is only used to give each building its street name, spelt Mulberry Lane.
- **Roads that are footpaths**: ways 83290045 (the lane north of the roundabout and the track along the green's north
  edge; aerial shows a ~3 m track, the neighbouring ways are Laceby Footpath 110), 1290946578 (Footpath 110 at the
  north-east corner) were `highway=unclassified` and drawn as 7 m roads; now 3 m footways (586063896 and 586063897 were
  too, see the next item).
- **East side cleared** (owner's brief): `osm_removals` drops the footpath under the eastern hedge (798750151), the
  footpaths beyond it at the north-east (586063897 east, 1188508586 north, 586063896 the outer half of the diagonal) and
  the OSM drain across that corner (586063898); the `drain-east` water is gone. The hedge stays. `osm_trims` cuts the
  north-east diagonal track (1290946578 plus 586063896, 42.4 m) to 21.2 m, half way up the diagonal. The ground it
  frees is grass (below).
- **Removed buildings** (non-estate, outside the estate zone polygon): w404269383 (house/outbuilding on Butt Lane, 35
  m²), w1362922958 (shed, 33 m²), w1362922961 (outbuilding, 140 m²), w1362922962 (kennels, 202 m²;
  the first three are the plots west of Butt Lane). Cloverdale Care Home (w670995797) is explicitly listed for removal;
  it falls outside the square, so nothing is drawn. Further buildings in the OSM extract (e.g. the substation) are not
  inside the square.
- **Water-treatment/pumping block**: not mapped as a building in OSM (the green's outline simply wraps round it), so
  nothing needed removing; a grass patch (`pump-fill`) fills the notch so the green is continuous. No grit bins are in
  the scene (OSM has one far outside the plot; prep does not draw them).
- **Little Beck**: one 3.0 m channel, `beck-north`, along the green's north edge 4.3 m south of the track, between the
  track and the green (it had been drawn north of the track), estimated from the aerial. The west beck and the eastern
  drain are removed on the owner's instruction. Water is cut out of lawns and pavements. The scrub and tree belt on the
  west bank stays (the `beck-west-scrub` belt of `Beck tree`s, now without a channel) and a few bushes sit at the
  north-east corner, south of the beck's end.
- **Eastern hedge**: small `Hedge` trees (3.2 m, 2.4 m apart) down the east edge, plus `scene.hedges`. **Western hedge**
  (`hedge-west`): a lower, bushier row (about 2.4 m, 1.25 m apart, little sideways scatter) along the back of Butt Lane's
  east footway, its crowns overhanging the footway edge by about 0.6 m, as one run from the south-west corner of the
  roundabout green to the south edge of the plot. It has no breaks: the house inventory routes drives round
  hedges (`src/scene/houses/derive.ts`), so plot-01's drive reaches Aspen Lane. Both lines are estimated.
- **Aspen Lane north hedge** (`hedge-aspen-north`, owner's brief): Aspen Lane's straight has bushes along its north side
  from plot-02's east boundary (scene x about -63.5) to the Maple Walk corner (about x -38), where the footway used to be (it went with
  all the spur footways, see *No footways on the spur streets*). The hedge is a low (about 2 m), bushy `Hedge` row beside the kerb, a garden boundary (`border: true`): the gardens end at it, no
  fence runs beside it and no drive crosses it. It is estimated. The rest of the north side is front lawn to the kerb, not hedge. The
  hedge stops west of plot-08's garage (gp2) and follows the narrowed kerb (next item).
- **No footways on the spur streets** (`no_sidewalk`, owner's brief: "There is no pavement, except along Mulberry Lane"): inside the
  estate only Mulberry Lane has footways, on both sides. Maple Walk, Aspen Lane, Apple Tree Lane and Walnut Lane are shared surfaces. Butt Lane,
  the main road outside the estate, keeps its footways. `prepare.py` tags the OSM ways of the streets named in `no_sidewalk.streets`
  `sidewalk=no`, so the kit's `prep.py` draws no footway for them (and its walkers keep to the lane's edges). Mulberry Lane's footway
  is the kit's, unchanged: a spur's carriageway cuts it where it leaves on its own side, as before. Everything the footways stood on is
  grass: a `verge` lawn (`no-sidewalk-verge`) covers the ground within 9 m of those carriageways (and of Apple Tree Lane's unnamed
  service stub, `no_sidewalk.ways`), minus roads, buildings and water; gardens, drives and fences are drawn over it, so it shows
  only where no plot reaches the road (the green's edge, the bend, the dead ends). The garden raster sees no footway either, so gardens
  run to the carriageway, fences keep 0.25 m clear of it and drives meet it directly (the in-curtilage parking of plot-22, plot-23, plot-31, plot-40 and plot-62
  moved by 0.2 to 7.5 m as the front land opened up; the garages have since been replaced by the plan's, see docs/houses.md).
  The kerb or red-brown edge course stays. `road_joins` no longer rounds a footway at the Maple Walk bend (`path_r` is gone), and the earlier
  `path_cuts` correction (`aspen-north-footway`) is folded in. `tests/city.test.ts` checks that footways exist only along Mulberry Lane and Butt Lane.
- **Aspen Lane narrowed on its north side** (`road_narrowings`, `aspen-north-narrow`, applied in `prepare.py` right after the roads
  are merged, before the garages are checked against them): only 1.9 to 2.6 m of land lay between plot-08's south wall and the carriageway
  (7 m wide: prep's residential default, not a survey), too little for its garage. The carriageway's north edge is cut back south by up to
  1.99 m (stations `[east, north, metres]`, smoothstep between them: flat from about x -48 to -38 beside plot-08, back to the old edge about
  15 m to the west and at the Maple Walk bend), leaving 5.0 m at the narrowest. The south kerb does not move. The street
  centreline moves half as far, so the traffic lanes stay inside the kerbs and no lamp lies on the carriageway (`prepare.py` asserts it).
  The correction is recorded in `scene.corrections` (`road_narrowing`), estimated, a layout choice.
- **Aspen Lane's north arm moved east** (`osm_node_shifts`, owner's brief): in OSM the arm's carriageway touches the back
  of Butt Lane's footway, so the western hedge could not run past it (the hedge had a hole where the road was). The four
  nodes of the Aspen Lane way from the dead end to the start of the straight are moved 3.5 m east in the scene frame
  (`dx`, `dy` in scene metres; keep shifts to 0.5 m multiples, the drive routing grid), which leaves the hedge's crowns
  about 2.4 m of room between Butt Lane's footway and the arm's own west footway. The new Aspen Lane centreline: dead end
  (-85.4, -55.9), (-84.4, -73.9), the south-west bend (-82.8, -77.1) and (-79.6, -78.2), then the old line east to the
  Maple Walk bend at (-30.6, -75.0). The arm's lamp moved 3.5 m with it, the lamp that stood inside the hedge moved onto
  the footway's middle. The house inventory, drives, garages and car journeys are all derived from these roads, so they
  follow (checked: no drive, garage or house footprint meets the arm's carriageway).
- **Surfaces** (`prepare.py`, drawn by `journeys.js` section 2b and the kit's centre line): Maple Walk, Walnut Lane and
  Apple Tree Lane are herringbone block paving; Mulberry Lane, Butt Lane and Aspen Lane are tarmac. Aspen Lane's tarmac
  starts 3.5 m before the Maple Walk bend node, a flat cut across the carriageway just beyond the rounded corner (the
  `road_joins` disc, which stays paved), so the herringbone runs up to and round the bend with a clean edge. Aspen Lane
  has no road markings (the owner asked for them to go); only Butt Lane keeps the kit's dashed centre line, in
  `scene.centerlines`.
- **Grass patches** (`lawns`, kind `verge`, all estimated): `walnut-junction` (the leftover patch between Mulberry Lane
  and Walnut Lane at the junction, as far as the first houses), `east-strip` (from the easternmost houses' rear
  boundaries, 95 m east of the origin beside Mulberry Lane and 87 m beside the Apple Tree Lane stub, to the plot edge)
  with `east-field` (the corner beyond the hedge north of it) and `roundabout-green` (the open ground by the angled house
  at the roundabout, between the two footways, the garage to the east and the house to the south; the large bench stands
  at its north edge, see Street furniture). Houses, gardens, fences, roads and footways are drawn over them.
- **Maple Walk corner** (`road_joins`): Maple Walk and Aspen Lane are two OSM ways meeting at one node (a 60 degree
  bend). Each ended in a flat cap, which left a notch in the carriageway's outer corner (a stepped kerb) and a jagged kerb
  line. A disc at the node of the carriageway's half-width (3.5 m), unioned into `roads`, rounds it as a single way would
  (it once rounded a footway too, until the spur footways went). The same flat-cap
  notch where Apple Tree Lane (7 m) turns into its 4.2 m service stub got a 2.1 m disc. The junction with Mulberry Lane
  was inspected from three yaws and is clean.
- **Green space**: tree cluster (13 slender broadleaf, 10-12.4 m, centre ENU (-39, 49), radius 7.5 m) after the Street
  View from Walnut Lane; 9 scattered trees (a lone spreading tree (species `Green tree (spreading)`) east of the cluster, saplings by the pump compound,
  young trees on the green). All `estimated`. Pale oval basin added as a `basin` lawn. A pedestrian route across the
  green.
- **Garages**: 30 garage-size gable roofs, 23 of them visible in the aerial but not in OSM, added as 5.2 x 3.4 m `garage`
  buildings (0 dwellings), `estimated`. Position is +/-3 m (tilted imagery); drop any that the house inventory rejects.
  Two pairs on the Apple Tree Lane block are joined double garages (ga2 + ga3, ga4 + ga6): two singles 3.4 m apart along their
  width, one shared wall, one shared angle (written to 0.01 m so the walls meet; `prepare.py` accepts an added building that only
  touches another, and rejects one that overlaps it). gp2 stands beside plot-08's south wall on the land the narrowing frees, and each of
  gm7 (plot-07), gp2 (plot-08), gp4 (plot-02, on its west parking pad), gm8 (plot-14) and gm9 (plot-15) serves one plot. ga7 was removed: its owner (plot-40) parks on a drive instead.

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

Street centrelines in the scene: Mulberry Lane (187 m), Maple Walk (59 m), Aspen Lane (about 78 m), Apple Tree Lane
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
| gs1 | Apple Tree Lane | garage | 17.68 |
| gs2 | Apple Tree Lane | garage | 17.68 |
| gs3 | Apple Tree Lane | garage | 17.68 |
| gm1 | Mulberry Lane | garage | 17.68 |
| gm2 | Mulberry Lane | garage | 17.68 |
| gm3 | Maple Walk | garage | 17.68 |
| gm4 | Apple Tree Lane | garage | 17.68 |
| gm5 | Apple Tree Lane | garage | 17.68 |
| gp1 | Mulberry Lane | garage | 17.68 |

## Street lamps (illustrative)

The kit puts a lamp every 24 m along every pedestrian route when a scene has no mapped lamps. Here that would light the
green's north track, the north footway and the walk across the green, none of which are lit, so the lamps are explicit:
25 slim columns in `scene.furniture` (`{k: 'lamp', x, y}`), which makes the kit skip its automatic ones. They stand at the
back of the footway on Mulberry Lane and the Butt Lane approach, and at the road's edge (0.5 m off the carriageway) on the four spur
streets, which have no footway (14 lamps moved there from the old footway's back, on the same side and at the same spacing; four of them
slid 2 m along the kerb to clear a drive mouth). They are about 27 m apart, alternating sides where
both sides had a footway, and clear of drive mouths (checked against the derived driveways), junction corners and the
mini-roundabout. **They are illustrative, not surveyed**; the real lamp positions are unknown.

The positions live in `tools/map/corrections.json` (`furniture`, ENU like every other correction) and `prepare.py` only
converts them and asserts each is on a footway or, where there is none, within 1.5 m of one or the carriageway but never in it, and outside every building. `tools/map/lamps.py` proposes them from the
`streets` centrelines and footway polygons in `scene.json` (the road's edge on the `no_sidewalk` streets); it needs `data/map/drives.json` (drives dumped from the
inventory, ignored) and rewrites only the generated lamps in the `furniture` block (hand-placed items with a `reason`, the bench and the lamp at the top of Maple Walk's corner, are kept). Re-run it only if streets, footways or houses move:

```sh
node -e "import('./src/scene/houses.ts').then(({driveways}) => require('node:fs').writeFileSync('data/map/drives.json', JSON.stringify(driveways.map(d => ({id: d.houseId, polygon: d.polygon})))))"
.venv/bin/python -I tools/map/lamps.py && .venv/bin/python -I tools/map/prepare.py
```

## Street furniture by hand

- **Lamp at the top of Maple Walk's corner** (owner's brief): at the road's edge where Maple Walk bends into Aspen
  Lane, in front of the semi-detached pair plot-14/plot-15, on the line of the pair's party wall (scene about
  (-31.4, -80.6)). Like every lamp it is a kit lamp, so it has a light pool at Night.
- **Large bench** (owner's brief): `{k:'bench-large', x, y, face}` in corrections.json (`face` = the direction it looks,
  ENU degrees from east; `prepare.py` writes it as `a`, scene degrees). It sits on the roundabout-green lawn 2 m back
  from the south edge of Mulberry Lane's footway, midway along the green, facing the footway, scene about (-80.7, -25.0). It is 2.9 m long,
  0.85 m deep, seat at 0.8 m, back to 1.55 m (the kit's is 1.6 x 0.6 x 0.9 m): wood slats on cast-iron ends. `journeys.js`
  section 2c pushes it into the kit's `streetFurniture` (so it is stamped and depth-sorted like the lamps) and adds its
  cast shadow to the ground layer with the kit's `castShadow`, the way houses and trees get theirs. Checked from four yaws.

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
- Street lamp positions are illustrative (see above). So are the bench, the grass patches, the west hedge and the position of the Maple Walk bend's rounding; the bench's facing (south) is the kit's, not a choice.
- The block paving on Maple Walk and Apple Tree Lane is the owner's description of Walnut Lane applied to them, not a survey of each; Aspen Lane is drawn as plain tarmac on the owner's instruction. Aspen Lane's north arm is moved 3.5 m from where OSM has it, a layout choice for the hedge.
- OSM has no building heights, storeys or roof shapes here: all of that is for the house inventory.
