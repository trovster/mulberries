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
4. **Garages.** 30 garage buildings, all `add_buildings` entries in `tools/map/corrections.json` (the 23 estimated ones from the
   aerial moved to sit with their houses, plus the new Maple Walk, Mulberry Lane and angled-house garages; all estimated). `GARAGES` in `plots.ts` says which plot each serves (a shared garage lists two; gm7, gp2, gp4, gm8 and gm9 each serve one plot; plot-06 and plot-40 have none and park on their drives). `node tools/map/garages.mjs`
   places each of them in ENU metres, then `npm run map`. The rule: walls parallel to the owner's walls, the garage front
   level with or behind the middle of the house (the rear half), beside the house when there is room and behind it
   otherwise, a drive and a clear car space at the door, no overlap with footways, roads or other garages. Positions are
   estimated, not surveyed. `TURNS` in `plots.ts` re-fronts four houses (plot-04, plot-69, and the pair plot-41/plot-42, which fronts east like plot-43/plot-44 below it, so its rear gardens lie on the west and no fence stands in front of it) to match their neighbours.
   `FIXED` in `garages.mjs` pins the few placed by hand (plot-04's gp1 in the open space beside the Mulberry Lane lamp, with
   its door along the house towards the lane; gp3 and gm6 as before; gm7 where it stood, beside plot-07's north side and set back from the front (plot-07's alone); gp2 beside plot-08's south wall (plot-08's alone, 0.15 m off the wall and 4.4 m behind the front wall, as far back as gm7, door to the front and a short straight drive out to the Maple Walk end of Aspen Lane's mouth: `DRIVE_KEEP_OFF` in `plots.ts` is a strip of Aspen Lane's kerb that its drive may not run out across, so it does not turn onto Aspen Lane; the drive's last leg runs on straight to the first road cell rather than turning a diagonal step); gm9 at its old spot, plot-15's alone; gm8 at gm9's offset mirrored across the plot-14/plot-15 party wall, so both stand behind the pair's rear corners with their doors to the front; gp4 on plot-02's west parking pad, plot-02's own garage, its door to Aspen Lane like the pad), so re-running the script moves nothing else. Two pairs of garages on the Apple Tree Lane block are *joined double garages*, pinned in `FIXED` with an
   `ang` (the mean of the two owners' house angles, so the pair is exactly parallel): ga2 + ga3 (plot-35's and plot-37's) stand side by side with their doors east
   into the block, ga4 + ga6 (plot-38's and plot-39's) with their doors south, each pair 3.4 m apart along its width so they share one wall.
   `GARAGE_DOORS` in `plots.ts` keeps both doors of a pair on one side (derive.ts otherwise takes the end with the shorter drive, which for ga2 and ga3 would differ).
   Aspen Lane is narrowed for gp2: the land between plot-08's south wall and the carriageway was only 1.9 to 2.6 m, too little for a 3.4 m garage. `road_narrowings` in `tools/map/corrections.json` (`aspen-north-narrow`, applied in `tools/map/prepare.py` before anything is placed against the roads) pulls the carriageway's north edge south by up to 1.99 m (smoothstep over about 15 m on the west, back to the old edge at the Maple Walk bend), so the carriageway is 5.0 m at its narrowest (east of x -48 to -44) and the south kerb and footway do not move; the street centreline moves half as far so the traffic lanes stay inside the kerbs. gp2 stands 0.25 m from the new kerb. The hedge west of the garage (`hedge-aspen-north`) follows the new kerb.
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
     pair's gm8 and gm9, plot-07's gm7 and plot-08's gp2) or in front of it. A rear-garden garage like gp4 gets a fence all round its plot (`REAR_GARAGES` lists ga1, which starts 1.1 m behind its house's rear wall
     but stands in the rear garden with its door to Mulberry Lane, so the fences meet its side walls).
     Three per-plot entries in `gardens.ts` tune single places: `LINE_AT_GARAGE` (gm1, ga6) carries the party line of a pair on to the garage's rear wall, so
     the garage and its drive stand on its owner's side and the fences of both gardens meet the ends of that wall (plot-21 and plot-22 at gm1; plot-39 at ga6, so
     no pocket of plot-38's is left beside the double garage); `REAR_STOPS` (plot-59: gw1) ends a garden's rear reach at the garage's nearest corner and runs
     the closing fence from the garden's side fence to that wall, with corners within 0.9 m of the wall snapped on to it, instead of the lawn wrapping round the garage.
     A `border` hedge (the Aspen Lane north hedge) is treated as street for the lawns, and no fence runs beside it: the hedge is the boundary. The front street ahead of a house is the farthest of three rays across its front, so a street edge that is not square to the front does not leave a strip of the next garden in front of it.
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
