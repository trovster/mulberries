/* Plot-to-footprint table. Method (docs/houses.md): OpenStreetMap gives 68 footprints with a street and number; the
   planning site plan rev O (DM/0054/16/FUL 1245009) gives 69 plot numbers (13 unused) with a type each. Each street's run
   of footprints was matched to the plan's run of plots by position along the street, by pairing (shared walls) and by
   footprint size against the type's drawn size. Pair, detached and terrace counts agree with the plan overall (24 pairs,
   15 + 1 detached, 4 + 1 terraced). Rows are keyed by the OSM way id; no house numbers are shipped. */
import type { HouseTypeName, Pt } from './types.ts';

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

/** Which dwellings each garage serves, first = the one whose drive runs to it. Where the plans draw a "shared double garage" for a
    pair (docs/research.md section 2) the one building serves both and the first owner's drive reaches it. Every plot type except
    the Whitebeam, Beech, Elder and Ash Terrace (parking only) has one; ids are the add_buildings entries in tools/map/corrections.json,
    placed by tools/map/garages.mjs. */
export const GARAGES: Record<string, number[]> = {
  gw1: [60], gw2: [61], gw3: [63], gw4: [64], gw5: [67], gw6: [69],
  ga1: [36], ga2: [35], ga3: [37], ga4: [38], ga6: [39], ga5: [42],   // plot-40 has no garage (it parks on its drive); ga2+ga3 and ga4+ga6 are joined double garages
  gs1: [30], gs2: [32], gs3: [34],
  gm2: [24], gm4: [26], gm5: [27],
  // Maple Walk: every home (singles have their own, pairs share one)
  gp1: [4], gm6: [5], gm7: [7], gp2: [8], gp4: [2], gm8: [14], gm9: [15], gm3: [18, 19], gm10: [20], gm1: [21, 22],
  // the angled Willow by the roundabout, and the first Walnut pair on the north side of Mulberry Lane
  gp3: [3], gm11: [59, 58],
};

/** A strip [s0, s1, d0, d1] in the owner's group frame (s along the front, d back from the front wall) that a garage's drive may not cross to reach
    the road, so the drive leaves by another street: gp2 stands in the corner of Aspen Lane and Maple Walk, and its drive must run on past the
    kerb of Aspen Lane to Maple Walk, not turn out onto Aspen Lane (the strip is the Aspen Lane kerb zone south and east of its forecourt). */
export const DRIVE_KEEP_OFF: Record<string, [number, number, number, number]> = { gp2: [-9, -3.7, -4.5, 5] };

/** The way a garage's door faces (a scene direction), where the shorter-drive rule would not keep the doors of a joined double garage on
    one side: ga2 + ga3 face east into the block, ga4 + ga6 face south. A garage not listed takes the end with the shorter drive. */
export const GARAGE_DOORS: Record<string, Pt> = { ga2: [1, 0], ga3: [1, 0], ga4: [0, -1], ga6: [0, -1] };

/** First-floor window counts that differ from the type's rhythm, per plot (owner's correction): the pair plot-14/plot-15 is wider than the
    other Ash pairs (6.8 m a unit). Each house has two first-floor windows on its front wall plus the one in the shared front gable, and two
    on the rear (the width rule would give three). */
export const FIRST_FLOOR: Record<string, { front?: number; rear?: number }> = {
  'plot-14': { front: 3, rear: 2 }, 'plot-15': { front: 3, rear: 2 },
};

/** The home whose lights the page toggles by clicking (tests/houses.test.ts checks it from the geometry): the western house of the
    semi-detached pair plot-14/plot-15 at the south end of Maple Walk, where it bends into Aspen Lane. */
export const LIGHT_HOUSE = 'plot-14';
