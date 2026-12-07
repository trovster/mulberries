/* Plot-to-footprint table. Method (docs/houses.md): OpenStreetMap gives 68 footprints with a street and number; the
   planning site plan rev O (DM/0054/16/FUL 1245009) gives 69 plot numbers (13 unused) with a type each. Each street's run
   of footprints was matched to the plan's run of plots by position along the street, by pairing (shared walls) and by
   footprint size against the type's drawn size. Pair, detached and terrace counts agree with the plan overall (24 pairs,
   15 + 1 detached, 4 + 1 terraced). Rows are keyed by the OSM way id; no house numbers are shipped. */
import type { HouseTypeName, Pt } from './types.ts';
import plan from './plan.json' with { type: 'json' };

const garageData = plan.garages as unknown as Record<string, { owners: number[]; door?: Pt }>;

/** [OSM way id as scene id, rev O plot, type, why the fit is doubtful] */
export type PlotRow = [string, number, HouseTypeName, string?];


export const PLOTS: PlotRow[] = [
  // Mulberry Lane north side, west to east: Walnut pair, Ash Terrace, Elder pair, Whitebeam, Ash, Whitebeam, Beech
  ['w1362614602', 59, 'Walnut'], ['w1362614613', 58, 'Walnut'],
  ['w1362614595', 57, 'Ash Terrace'], ['w1362614596', 56, 'Ash Terrace'], ['w1362614597', 55, 'Ash Terrace'], ['w1362614598', 54, 'Ash Terrace'],
  ['w1362614612', 53, 'Elder', 'attached to the terrace in OSM'], ['w1362614611', 52, 'Elder', 'mapped detached, 2 m from its partner'],
  ['w1362614601', 51, 'Whitebeam'], ['w1362614610', 50, 'Whitebeam'], ['w1362614600', 49, 'Ash'], ['w1362614609', 48, 'Ash'],
  ['w1362614599', 47, 'Whitebeam'], ['w1362614608', 46, 'Whitebeam'], ['w1362614607', 45, 'Beech', 'footprint larger than the Beech drawing'],
  ['w1362614589', 41, 'Walnut'], ['w1362614590', 42, 'Walnut'],
  // Walnut Lane, west to east
  ['w1362614619', 60, 'Maple'], ['w1362614603', 61, 'Magnolia'], ['w1362614618', 62, 'Magnolia'], ['w1362614604', 63, 'Magnolia'], ['w1362614617', 64, 'Magnolia'],
  ['w1362614605', 65, 'Walnut'], ['w1362614616', 66, 'Walnut'], ['w1362614606', 67, 'Walnut'], ['w1362614615', 68, 'Walnut'], ['w1362614614', 69, 'Maple'],
  // Aspen Lane row and the west block
  ['w1362613994', 1, 'Apple'], ['w1362613988', 9, 'Ash'], ['w1362613995', 10, 'Ash'], ['w1362613987', 11, 'Magnolia'], ['w1362613996', 12, 'Magnolia'],
  ['w1362613992', 3, 'Willow'], ['w1362613993', 2, 'Maple'],
  // Maple Walk
  ['w1362614010', 4, 'Maple'], ['w1362614009', 5, 'Aspen'], ['w1362614008', 6, 'Sycamore'], ['w1362614007', 7, 'Ash'], ['w1362613989', 8, 'Ash'],
  ['w1362613986', 14, 'Ash'], ['w1362613997', 15, 'Ash'], ['w1362613985', 16, 'Walnut'], ['w1362613999', 17, 'Walnut'],
  ['w1362613998', 18, 'Magnolia'], ['w1362613990', 19, 'Magnolia'], ['w1362614006', 20, 'Aspen'], ['w1362614005', 21, 'Walnut'], ['w1362613991', 22, 'Walnut'],
  // Apple Tree Lane
  ['w1362614004', 23, 'Ash'], ['w1362613984', 24, 'Ash'], ['w1362614003', 25, 'Aspen', 'footprint larger than the Aspen drawing'], ['w1362614002', 26, 'Maple'],
  ['w1362613983', 27, 'Magnolia'], ['w1362614001', 28, 'Magnolia'], ['w1362613982', 29, 'Magnolia'], ['w1362614000', 30, 'Magnolia'],
  ['w1362614783', 31, 'Maple'], ['w1362614780', 32, 'Conifer', 'attached to its neighbour in OSM'], ['w1362614782', 33, 'Mulberry', 'attached to its neighbour in OSM'], ['w1362614781', 34, 'Mulberry'],
  ['w1362614588', 43, 'Magnolia'], ['w1362614591', 44, 'Magnolia'],
  ['w1362614594', 35, 'Ash'], ['w1362614585', 36, 'Ash'], ['w1362614586', 37, 'Ash'], ['w1362614593', 38, 'Ash'], ['w1362614587', 39, 'Ash'], ['w1362614592', 40, 'Ash'],
];

/** Fronts the street-facing rule gets wrong: [OSM way id, OSM way id of the neighbour it must face like, why]. The house keeps its own
    squared walls and is turned in quarter turns to the one that faces the way its neighbour does. */
export const TURNS: [string, string, string][] = [
  ['w1362614614', 'w1362614615', 'plot-69 fronted away from Walnut Lane at the end of the street; turned to face the lane like plot-68'],
  ['w1362614010', 'w1362614009', 'plot-04 fronted north onto Mulberry Lane; turned to face Maple Walk like plot-05 and the rest of its side of the street'],
  ['w1362614589', 'w1362614588', 'plot-41 fronted west onto the block\'s inner side; turned to front east like plot-43/plot-44 below it, so its rear gardens lie on the west'],
  ['w1362614590', 'w1362614588', 'plot-42 as plot-41: the pair fronts east'],
];

/** Which dwellings each garage bay serves, and the way its door faces (a scene direction). Read off the 2016 site plan by tools/map/plan.py
    (tools/map/plan.json): every garage the plan draws is one bay, a double garage being two bays side by side that belong to two
    neighbours (one bay each, the party wall between them). Ids are the add_buildings entries in tools/map/corrections.json. */
export const GARAGES: Record<string, number[]> = Object.fromEntries(Object.entries(garageData).map(([id, g]) => [id, g.owners]));

/** A strip [s0, s1, d0, d1] in the owner's group frame (s along the front, d back from the front wall) that a garage's drive may not cross to reach
    the road, so the drive leaves by another street: gp2 stands in the corner of Aspen Lane and Maple Walk, and its drive must run on past the
    kerb of Aspen Lane to Maple Walk, not turn out onto Aspen Lane (the strip is the Aspen Lane kerb zone south and east of its forecourt). */
export const DRIVE_KEEP_OFF: Record<string, [number, number, number, number]> = {};

/** The way a garage's door faces (a scene direction), from the plan: both bays of a double garage face the same way; a single garage is not listed (it takes the end with the shorter drive). */
export const GARAGE_DOORS: Record<string, Pt> = Object.fromEntries(Object.entries(garageData).filter(([, g]) => g.door).map(([id, g]) => [id, g.door as Pt]));

/** First-floor window counts that differ from the type's rhythm, per plot (owner's correction): the pair plot-14/plot-15 is wider than the
    other Ash pairs (6.8 m a unit). On the front each house has the type's two first-floor windows (its outer window and the one in the shared gable, as photographed),
    and two on the rear (the width rule would give three). */
export const FIRST_FLOOR: Record<string, { front?: number; rear?: number }> = {
  'plot-14': { rear: 2 }, 'plot-15': { rear: 2 },
};

/** The home whose lights the page toggles by clicking (tests/houses.test.ts checks it from the geometry): the western house of the
    semi-detached pair plot-14/plot-15 at the south end of Maple Walk, where it bends into Aspen Lane. */
export const LIGHT_HOUSE = 'plot-14';

/** The red outlines of the 2016 site plan (tools/map/plan.json, converted by tools/map/plan.py): a plot whose house stands inside one never
    reaches past it, and the fence runs along it where it is not a street edge. */
export const PARCELS = plan.parcels as unknown as Pt[][];

/** Everything south of the plan's south boundary line: no plot reaches into it, so the one fence along that line is the estate's south edge
    (the plan draws a hedge of trees there with the boundary through it; here it is a fence, not trees). */
export const SOUTH_CUT = plan.cut as unknown as Pt[];

/** The south boundary line itself (the cut's upper edge), fenced end to end. */
/** Hand fences (plan.json `fences`, scene metres): polylines to add, and boxes [x0, y0, x1, y1] that remove every panel whose middle lies in them. */
export const FENCE_ADD = (plan as unknown as { fenceAdd: Pt[][] }).fenceAdd;
export const FENCE_CUT = (plan as unknown as { fenceCut: [number, number, number, number][] }).fenceCut;
export const SOUTH_LINE = plan.south as unknown as Pt[];
