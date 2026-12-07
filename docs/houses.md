# Houses

The 68 dwellings of The Mulberries, each modelled as its own replica in the diorama. Data lives in `src/scene/houses.ts`
(derived by `src/scene/houses/derive.ts` from `scene.json`, the plot table in `src/scene/houses/plots.ts` and the
type table in `src/scene/houses/specs.ts`), is shipped to the worker as the `HOUSES` global, and is drawn by
`src/engine/houses.js`. `tests/houses.test.ts` checks the invariants.

## Method

1. **Plots to footprints.** The 2016 site plan (rev O, planning DM/0054/16/FUL) labels each plot with a house type.
   Its sequences along each street were matched to the OpenStreetMap footprints by position, by pairing and by
   footprint size: 24 semi pairs, 15 detached, 5 terraced (4 plus one end unit) agree with OSM's `house` tags
   (48 / 14+1 / 5). Plots are keyed by OSM way id, so no postal numbers are shipped. The `plot-NN` ids are the
   planning plot numbers, not addresses.
2. **Groups.** Footprints that touch form a group (semi pair, terrace). The group front axis is the party-wall normal;
   every member is squared to one rectangle (largest shift from the OSM ring under 0.1 m). A pair or terrace gets
   one continuous roof, ridge parallel to the front.
3. **Fronts.** The front faces the nearest carriageway or footway; wide house types are penalised for fronting their short
   edge. Door side, openings, porch, chimneys, front gables and dormers come from the type table, mirrored for the
   right-hand member of a pair. `FIRST_FLOOR` in `plots.ts` overrides the first-floor window count per house (front and rear) where a house differs from its type: plot-14 and plot-15, a wider pair than the type's other houses, have two first-floor windows on each front wall plus the one in the shared front gable, and two on the rear.
4. **Garages.** 49 garage bays (`g01` to `g52`, less `g02`, `g07` and `g10`) read off the plan, plus the kept hand garages `gm11` and `gw1` (plot 60, beside the Walnut-Mulberry green); all `add_buildings` entries in `tools/map/corrections.json`, read off the 2016
   site plan (`docs/site-plan-rev-o.png`, rev O of drawing 02.311.14). The plan is a raster, so each bay was marked by hand in image pixels
   in `tools/map/plan.json` (centre, axis, owner plot, door end) and `python3 tools/map/plan.py && npm run map` converts them: a similarity
   (scale 8.5 px/m, rotation about 6 degrees) fitted to the Ash and Walnut pairs, whose coloured footprints can be found automatically, with the
   residuals against the OpenStreetMap footprints (the plan and the built houses differ by 1 to 2 m) blended back near each bay so a garage keeps
   its place beside its house. Every bay is the plan's Type 1 size, 5.6 x 2.9 m. The plan draws a double garage as two bays side by side under
   one roof line (about 20 of them, each bay serving a different neighbour): `plan.py` squares each pair up (shared axis, centres exactly one bay apart) and
   `GARAGE_DOORS` keeps both doors on one side; a single bay takes the end with the shorter drive. **Doors open towards the street the garage is reached from**: the plan does not draw them, so `door` and `lock` in `plan.json` set them for the doubles behind the Walnut Lane houses and along the south boundary (all open north, onto the car space behind the houses, never south onto the boundary fence), and `plan-nudge.mjs` never turns a locked pair round, only moves it. Plots 6 and 7 share one double garage next to the two houses (`g23` for plot 6, `g27` for plot 7, doors east onto the drive between the houses), and `g20`/`g21` (plot 15) face west towards the Aspen Lane stub. `g45`/`g46` (plots 15 and 16) cannot move north (the cars at their doors need the gap between the two houses), so the south line itself runs straight behind them: `south.scene` in `plan.json` is the line in scene metres, bent out to y -106.5 between x -24 and 10. A bay that still stood beyond the line would be fenced round (`detour` in `plan.py` bends the line out round it, 0.5 m clear); none does now. Plots 58, 59 and 68 were judged wrong when read off the plan: `g02`, `g07` and `g10` are dropped, plot-68 parks on its drive and plots 58 and 59 share `gm11`, the garage from the first placement (`extra` in `plan.json`). `plan-nudge.mjs` moves a bay (0 to 2.5 m, smallest
   first, stored as `shift` in `plan.json`) where the plan's position would stand on a built house or leave no room for a car at the door, and flips a
   pair's door where the drive cannot be found. `src/scene/houses/plan.json` (generated) holds the owners and doors that `plots.ts` reads. Positions are
   about +/-1 m; the door side is inferred from the drive; ownership of some bays is inferred. Plot-06 and plot-40 have no bay and park on their drives.
   `TURNS` in `plots.ts` re-fronts four houses (plot-04, plot-69, and the pair plot-41/plot-42, which fronts east like plot-43/plot-44 below it, so its rear gardens lie on the west and no fence stands in front of it) to match their neighbours.
   Aspen Lane's north edge is narrowed (`road_narrowings` in `tools/map/corrections.json`, `aspen-north-narrow`, applied in `tools/map/prepare.py` before anything is placed against the roads): it was made for a garage beside plot-08 that the plan does not have, and is kept so the road does not move. It pulls the carriageway's north edge south by up to 1.99 m (smoothstep over about 15 m on the west, back to the old edge at the Maple Walk bend), so the carriageway is 5.0 m at its narrowest and the south kerb and footway do not move. The hedge west of it (`hedge-aspen-north`) follows the new kerb.
5. **Drives.** An A* route over a 0.5 m clearance grid joins the car's parking place (garage forecourt, side strip or
   front hardstanding) to the carriageway edge. Each drive has one or two parking spots, an `entry` on the road
   edge, and a block-paved ribbon that is added to `SCENE.paths` when `houses.js` loads.
6. **Gardens and fences** (`src/scene/houses/gardens.ts`, once, deterministic). The private land is cut into one plot per
   dwelling on a 0.25 m raster, and the plots give both the lawns and the fences, so a boundary can only be fenced once:
   - *Search rectangle.* Each house gets a rectangle in its group frame: sideways to the next building (at most 7 m), footway or
     3.5 m of open land (a garage on one side ends the plot just beyond it), back to the building behind or the footway (at most
     18 m, else 8 m of open land, ending on one line along the row), forward to the street. A shared garage belongs to its first owner.
     plot-16 and plot-17 have no garage (in-curtilage parking: the drive ends at the house).
   - *Labels.* Every cell inside one or more rectangles, not under a road, footway, water or public green, goes to the plot whose house
     or garage is nearest (Euclid), so gardens that back onto each other meet on the midline. Land that a road or footway has cut off from
     its house is dropped; strips of open land up to 7 m between two plots are shared out, and slivers up to 0.75 m wide are absorbed,
     so there is no bare ground inside a fence and no two fences round a sliver. Only Mulberry Lane and Butt Lane have footways
     (the four spur streets have none, see docs/map.md): on a spur street a garden's cells run to the carriageway, its lawn and fence
     stop 0.25 m short of it, and a drive meets the road with no footway to cross.
   - *Lawn.* A plot's cells minus the street and the drives (front gardens included), traced into outlines and straightened to 0.2 m.
   - *Drives.* A drive is relabelled to the plot of the house that owns it (a 4 m ribbon along its route), so the fence on each side
     of a drive to a rear-garden garage runs along the drive edge and the garden is closed; a drive to a garage beside the house is
     left open at the kerb end.
   - *Pockets.* Enclosed scraps of open land of up to 80 m2 (not touching the raster edge, touching a plot at least as much as a
     street) are absorbed into the plot they touch most, so no gap is left beside a drive or between gardens.
   - *Fence.* Every cell edge between two different plots, or between a plot and open land, a road or a footway (kept 0.25 m clear),
     becomes fence, once, except: in front of the house's front wall, i.e. when every plot involved is still ahead of its rear
     building line less the front margin (front gardens stay open-plan; `HOUSE_LINE_FENCES` lets plot-03's run on to the road from
     its garage); on a street boundary (plot against street or footway) up to the house's rear building line, so a side garden facing a
     street is open-plan and its street fence starts at the house's rear corner (plot-04, plot-41, plot-42 and the like); within 0.2 m of a drive (`NEAR_DRIVE`: the relabelled boundary is only about 0.15 m off a drive's edge at a right-angle bend, and 0.3 m left gaps along the lane of the Apple Tree Lane block); on a wall; and
     beside a side garage (one within 1.5 m of the front wall line: the fence starts at the garage's rear wall, as with the plot-14/plot-15
     pair's gm8 and gm9, plot-07's gm7 and plot-08's gp2) or in front of it. Plots and fences follow the plan: `parcels` in `src/scene/houses/plan.json` are the plan's red parcel outlines (plus plots 2 and 3, which have none, and the Maple Walk east block (plots 18 to 22, a straight line to the Apple Tree Lane west row) and the Walnut Lane north row (plots 61 to 69, whose south edge follows the garage rear walls): plot 3's box is open to the west, so it reaches the far end of Aspen Lane; their rectangles follow the thin boundary lines, so the west fence runs square to Butt Lane instead of diagonally across the green) (a plot's cells stop at the outline round its house) and `south` is the estate's south boundary, which is one continuous line of fence from the west edge to the east hedge (the plan draws it through a hedge-tree row, but it is a fence line, not trees). Every plot is cut at that line (`cut`, everything south of it), panels that run across it stop on it, and the line itself is cut only by buildings, drives and streets. The thin plot dividers drawn on the plan were not traced one by one: interior fences are derived from the plan-exact garages, houses and parcels by the raster rule above. `HOUSE_LINE_FENCES` (plot-03) is the only per-plot entry left; `LINE_AT_GARAGE`, `REAR_GARAGES` and `REAR_STOPS` are kept empty (they named the old garages) and can go.
     The Walnut Lane east outline (plots 67 to 69) and the north-row outline carry a `scene` polygon in `plan.json` (scene metres) instead of pixels: their south edges run straight along the rear walls of `g08` and `g09` (y 5.45), so the Mulberry Lane gardens of plots 48 and 49 reach the garages. Hand fences are in `fences` in `plan.json` (scene metres): `add` polylines (panelled, cut by buildings and drives; four are in use: plot 59's side fence to plot 60's garage `gw1`; plot 49's garden closed on garage `g09`; plot 68's rear fence run straight on to its east fence; and plot 46's garden closed by a fence along the edge of plot 69's drive from the rear fence to plot 46's east fence) and `cut` boxes that remove every panel whose middle lies in them (the stub of fence by the road on plot 2's west side, and the diagonal and little loop at plot 68's rear fence). Plot 2's east fence runs down to the Aspen Lane hedge. A plot whose rear is within 20 m of the south line, with no other building between, runs back to it (`p.dB` is extended in `gardens.ts`), so the boundary fence is its rear fence and there is no strip behind it; the same is done sideways for a garden with no party wall on that side within 9 m of the line (`SIDE_REACH`: plot 34, whose south side runs to the boundary fence). Gaps that no garden, green or verge covered are filled with `verge` lawns (`fill-nw`, `fill-se`, `fill-garage-04` and the small wedges `gap-1` to `gap-9` in `corrections.json`, taken from the uncovered raster cells). A low hedge (`hedge-18-19`) runs down the party line of the Magnolia pair plot-18/plot-19 across the front lawn to Maple Walk. A `border` hedge (the Aspen Lane north hedge) is treated as street for the lawns, and no fence runs beside it: the hedge is the boundary. The front street ahead of a house is the farthest of three rays across its front, so a street edge that is not square to the front does not leave a strip of the next garden in front of it.
     The remaining edges are chained, chains that end free and are shorter than 2.5 m (1 m if both ends are free) are dropped as
     hook stubs,
     the chains split where three or more areas meet (corners and T-junctions are shared vertices), straightened to 0.4 m with
     Douglas-Peucker, a free end within 0.8 m of a wall runs on to meet it, anything left lying on a building, drive or footway is cut
     out, and the result is cut into panels of at most 2.4 m. `tests/houses.test.ts` checks that no two panels overlap or cross,
     that every house has a lawn, and that no fence lies on a building, drive or street.

## Verified and inferred

Verified: the number of dwellings and per-street counts (7 / 14 / 17 / 20 / 10); footprints and pairing (OSM); house
type of each plot where the rev O sequence matches the footprints (44 high); brick, tile and white uPVC colours,
door colours, porch kinds and gable shapes (Street View, `artifacts/houses.png`, and the plot drawings).

Inferred (also listed per record in `inferred`): which plot sits on which footprint where the labels are not
printed on the drawing (medium, 19; low, 5: the Elder pair, the Conifer/Mulberry pair and one Maple); window counts and
positions on rear and side walls; eaves and ridge heights from storeys; chimney positions; rear conservatories and
lean-tos; garage position and type; which car belongs to which drive. Neither plan revision is confirmed as built.
Residents, house numbers, the home pin and the business on the aerial are not marked.

The mini-roundabout has a blue 'mini roundabout' sign (`sign-roundabout` furniture, drawn in `src/engine/journeys.js`) on the south footway of Mulberry Lane at the road side of the footway, 7.6 m from the roundabout centre beside the give-way dashes, its face to the traffic coming in from the east. Window rhythm follows the photographs: every Ash house (plots 7 to 10, 14, 15, 23, 24, 35 to 40, 48, 49) has one first-floor window over its big ground-floor window and one in the shared gable beside the party wall (photographed on plots 14 and 15), the Magnolia ground floor reads window, window, door, narrow window next to the party wall.

## Components (`src/engine/houses.js`)

- `loc` / `faceOf` - a group's local frame (along, front, up) and its four wall quads.
- `box` - a shaded prism with outline, used for extensions and blocks.
- `opening` - window or door in a wall: reveal, glass, sill, head, bars, glint (fine detail only when UPX < 0.3).
- `doorLeaf` / `surround` - panelled grey-blue door; white surround (Walnut) or round arch (Ash Terrace).
- `porchPart` - Aspen hood on posts, Magnolia pitched hood, Elder/Conifer flat canopy, gable recess, side ramp.
- `gableShift` - moves openings onto a projecting front gable's own wall.
- `tilesOn` - pantile sheet on a roof plane, snow-aware; `orient` winds a plane to face up.
- `chimney` - brick stack with cap and pots, meeting the slope.
- `buildGroup` - brick shell with painted elevations, tiled gable roof with barge boards, front gables, dormers, chimneys;
  parts are ordered with `planOrder`; draws only at draw time so SEASON and snow apply.
- `buildGarage` - single-bay garage with up-and-over door, gable to the front.
- Drives - `HOUSES.driveways` polygons appended to `SCENE.paths` (block paving).
- Lawns - `HOUSES.gardens.lawns` pushed into `SCENE.lawns` before `city.js` runs, so drives, paths and roads paint over them
  (the ground pass clips to every lawn each frame). One entry per plot, each a few even-odd rings.
- `buildFences` - brown close-board fences (about 1.8 m, panels and posts; panel joints and posts only when UPX < 0.3 and 0.45, the grain when UPX < 0.22, as one path per face) from
  `gardens.fences` (method above): one fence on every boundary between two gardens, the rear and side boundaries of the estate,
  and plot-03's along its house line. Fronts stay open; nothing crosses a drive, garage, road or footway. The data is cut into panels of
  at most 2.4 m; the engine draws up to 8 end-to-end collinear panels as one part, because stamping and sorting a part costs more
  than drawing its quads (660 panels at the time of writing).
- House lights - `SEASON.night` lights the windows of a deterministic third of the houses (the kit's never-dimmed `LIT`
  colours). `HOUSES.lightHouse` (plot-14, the western half of the pair at the south end of Maple Walk) is lit exactly when `SEASON.homeLights` is set, by day or night.
  `homeLightsOutline()` returns its screen hull (CSS px relative to the canvas) or null.

Every dwelling and garage is registered as a `LANDMARKS` entry (40 groups, 30 garages), plus one for the fences.

## Inventory

| id | type | street | form | garage | driveway | confidence |
|---|---|---|---|---|---|---|
| plot-01 | Apple | Aspen Lane | detached | none | drive-01 | medium |
| plot-02 | Maple | Aspen Lane | detached | gp4 | drive-02 | high |
| plot-03 | Willow | Aspen Lane | detached | gp3 | drive-03 | medium |
| plot-04 | Maple | Maple Walk | detached | gp1 | drive-04 | high |
| plot-05 | Aspen | Maple Walk | detached | gm6 | drive-05 | high |
| plot-06 | Sycamore | Maple Walk | detached | none | drive-06 | high |
| plot-07 | Ash | Maple Walk | semi-right (plot-08) | gm7 | drive-07 | high |
| plot-08 | Ash | Maple Walk | semi-left (plot-07) | gp2 | drive-08 | high |
| plot-09 | Ash | Aspen Lane | semi-right (plot-10) | none | drive-09 | high |
| plot-10 | Ash | Aspen Lane | semi-left (plot-09) | none | drive-10 | high |
| plot-11 | Magnolia | Aspen Lane | semi-right (plot-12) | none | drive-11 | high |
| plot-12 | Magnolia | Aspen Lane | semi-left (plot-11) | none | drive-12 | high |
| plot-14 | Ash | Maple Walk | semi-right (plot-15) | gm8 | drive-14 | medium |
| plot-15 | Ash | Maple Walk | semi-left (plot-14) | gm9 | drive-15 | medium |
| plot-16 | Walnut | Maple Walk | semi-right (plot-17) | none | drive-16 | high |
| plot-17 | Walnut | Maple Walk | semi-left (plot-16) | none | drive-17 | high |
| plot-18 | Magnolia | Maple Walk | semi-left (plot-19) | gm3 | drive-18 | medium |
| plot-19 | Magnolia | Maple Walk | semi-right (plot-18) | gm3 | drive-19 | medium |
| plot-20 | Aspen | Maple Walk | detached | gm10 | drive-20 | high |
| plot-21 | Walnut | Maple Walk | semi-left (plot-22) | gm1 | drive-21 | high |
| plot-22 | Walnut | Maple Walk | semi-right (plot-21) | gm1 | drive-22 | high |
| plot-23 | Ash | Apple Tree Lane | semi-right (plot-24) | none | drive-23 | high |
| plot-24 | Ash | Apple Tree Lane | semi-left (plot-23) | gm2 | drive-24 | high |
| plot-25 | Aspen | Apple Tree Lane | detached | none | drive-25 | medium |
| plot-26 | Maple | Apple Tree Lane | detached | gm4 | drive-26 | high |
| plot-27 | Magnolia | Apple Tree Lane | semi-right (plot-28) | gm5 | drive-27 | high |
| plot-28 | Magnolia | Apple Tree Lane | semi-left (plot-27) | none | drive-28 | high |
| plot-29 | Magnolia | Apple Tree Lane | semi-right (plot-30) | none | drive-29 | high |
| plot-30 | Magnolia | Apple Tree Lane | semi-left (plot-29) | gs1 | drive-30 | high |
| plot-31 | Maple | Apple Tree Lane | detached | none | drive-31 | high |
| plot-32 | Conifer | Apple Tree Lane | semi-right (plot-33) | gs2 | drive-32 | low |
| plot-33 | Mulberry | Apple Tree Lane | semi-left (plot-32) | none | drive-33 | low |
| plot-34 | Mulberry | Apple Tree Lane | detached | gs3 | drive-34 | high |
| plot-35 | Ash | Apple Tree Lane | semi-left (plot-36) | ga2 | drive-35 | high |
| plot-36 | Ash | Apple Tree Lane | semi-right (plot-35) | ga1 | drive-36 | medium |
| plot-37 | Ash | Apple Tree Lane | semi-left (plot-38) | ga3 | drive-37 | medium |
| plot-38 | Ash | Apple Tree Lane | semi-right (plot-37) | ga4 | drive-38 | medium |
| plot-39 | Ash | Apple Tree Lane | semi-left (plot-40) | ga6 | drive-39 | medium |
| plot-40 | Ash | Apple Tree Lane | semi-right (plot-39) | none | drive-40 | medium |
| plot-41 | Walnut | Mulberry Lane | semi-right (plot-42) | none | drive-41 | medium |
| plot-42 | Walnut | Mulberry Lane | semi-left (plot-41) | ga5 | drive-42 | medium |
| plot-43 | Magnolia | Apple Tree Lane | semi-right (plot-44) | none | drive-43 | high |
| plot-44 | Magnolia | Apple Tree Lane | semi-left (plot-43) | none | drive-44 | high |
| plot-45 | Beech | Mulberry Lane | detached | none | drive-45 | medium |
| plot-46 | Whitebeam | Mulberry Lane | semi-right (plot-47) | none | drive-46 | high |
| plot-47 | Whitebeam | Mulberry Lane | semi-left (plot-46) | none | drive-47 | high |
| plot-48 | Ash | Mulberry Lane | semi-right (plot-49) | none | drive-48 | high |
| plot-49 | Ash | Mulberry Lane | semi-left (plot-48) | none | drive-49 | high |
| plot-50 | Whitebeam | Mulberry Lane | semi-right (plot-51) | none | drive-50 | high |
| plot-51 | Whitebeam | Mulberry Lane | semi-left (plot-50) | none | drive-51 | high |
| plot-52 | Elder | Mulberry Lane | detached | none | drive-52 | low |
| plot-53 | Elder | Mulberry Lane | terrace-end (plot-54) | none | drive-53 | low |
| plot-54 | Ash Terrace | Mulberry Lane | terrace-mid (plot-53, plot-55) | none | drive-54 | high |
| plot-55 | Ash Terrace | Mulberry Lane | terrace-mid (plot-54, plot-56) | none | drive-55 | high |
| plot-56 | Ash Terrace | Mulberry Lane | terrace-mid (plot-55, plot-57) | none | drive-56 | high |
| plot-57 | Ash Terrace | Mulberry Lane | terrace-end (plot-56) | none | drive-57 | high |
| plot-58 | Walnut | Mulberry Lane | semi-right (plot-59) | gm11 | drive-58 | medium |
| plot-59 | Walnut | Mulberry Lane | semi-left (plot-58) | gm11 | drive-59 | medium |
| plot-60 | Maple | Walnut Lane | detached | gw1 | drive-60 | high |
| plot-61 | Magnolia | Walnut Lane | semi-right (plot-62) | gw2 | drive-61 | high |
| plot-62 | Magnolia | Walnut Lane | semi-left (plot-61) | none | drive-62 | high |
| plot-63 | Magnolia | Walnut Lane | semi-right (plot-64) | gw3 | drive-63 | high |
| plot-64 | Magnolia | Walnut Lane | semi-left (plot-63) | gw4 | drive-64 | high |
| plot-65 | Walnut | Walnut Lane | semi-right (plot-66) | none | drive-65 | high |
| plot-66 | Walnut | Walnut Lane | semi-left (plot-65) | none | drive-66 | high |
| plot-67 | Walnut | Walnut Lane | semi-right (plot-68) | gw5 | drive-67 | medium |
| plot-68 | Walnut | Walnut Lane | semi-left (plot-67) | none | drive-68 | medium |
| plot-69 | Maple | Walnut Lane | detached | gw6 | drive-69 | low |
