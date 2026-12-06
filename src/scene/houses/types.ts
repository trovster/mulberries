/* Shapes of the house inventory (src/scene/houses.ts). Scene metres, x right, y up the page (docs/map.md). */
export type Pt = [number, number];

export type HouseTypeName =
  | 'Maple' | 'Aspen' | 'Sycamore' | 'Walnut' | 'Magnolia' | 'Ash' | 'Ash Terrace' | 'Elder'
  | 'Whitebeam' | 'Beech' | 'Willow' | 'Mulberry' | 'Apple' | 'Conifer';

export type HouseForm = 'detached' | 'semi-left' | 'semi-right' | 'terrace-end' | 'terrace-mid';
export type Confidence = 'high' | 'medium' | 'low';
export type PorchKind = 'none' | 'hood-posts' | 'pitched-hood' | 'flat-canopy' | 'white-surround' | 'gable-recess' | 'arch' | 'side-ramp';
export type OpeningKind = 'win' | 'win2' | 'bigwin' | 'narrow' | 'door' | 'french' | 'arch';

/** One opening on a wall. `s` is the centre along the wall in metres (front/rear walls: from the unit's left edge as seen from the front; side walls: from the front wall back), `w` its width. */
export interface Opening {
  k: OpeningKind;
  s: number;
  w: number;
}

export interface WallOpenings {
  ground: Opening[];
  first: Opening[];
}

/** A parking place: where a parked car's centre sits (scene metres) and the direction its nose faces (degrees, counter-clockwise from +x). */
export interface ParkingSpot {
  x: number;
  y: number;
  heading: number;
}

export interface Driveway {
  id: string;
  houseId: string;
  /** Scene id of the garage this drive serves, or null for in-curtilage parking in front of the house. */
  garageId: string | null;
  /** Block-paved ground polygon (one ring, scene metres). */
  polygon: Pt[];
  /** One or two parked cars, inside the polygon. */
  spots: ParkingSpot[];
  /** Where a car joins the carriageway: a point on the road polygon's edge. */
  entry: Pt;
  /** Centre line from the first spot out to `entry` (a car follows it in reverse order to leave). */
  path: Pt[];
}

export interface Garage {
  /** Scene building id (gw1, ga3, ...). */
  id: string;
  /** Dwellings that own it (two when a double garage is shared, one bay each). */
  owners: string[];
  /** Type 1: eaves to the front; type 2: gable end to the front, doors in the gable. */
  type: 1 | 2;
  bays: 1 | 2;
  /** Frame like a house group: front is the door wall. */
  frame: Frame;
  /** Position of the garage in scene.json is an estimate (aerial, +/-3 m). */
  estimated: true;
  sources: string[];
  inferred: string[];
}

/** A rectangle with a facing: origin = front-left corner (as seen from the street), front = outward unit normal of the front wall, along = unit vector to the right, width along `along`, depth back from the front wall. world = origin + along*s - front*d. */
export interface Frame {
  origin: Pt;
  front: Pt;
  along: Pt;
  width: number;
  depth: number;
}

export interface FrontGable {
  /** Centre along the group front (metres from the group's left edge). */
  s: number;
  w: number;
  /** How far the gable's front wall stands proud of the main front wall. */
  project: number;
}

export interface Chimney {
  /** Gable wall it sits on, or the ridge. */
  on: 'left' | 'right' | 'ridge';
  /** Along the group front, metres from the group's left edge (for `ridge`); ignored on gables. */
  s: number;
  /** Depth from the front wall (metres): chimneys stand on or beside the ridge, which is mid-depth. */
  d: number;
}

export interface Group {
  id: string;
  members: string[];
  frame: Frame;
  /** One continuous roof per run of members with the same storeys: s0..s1 along the group front, eaves and ridge heights (m), pitch (degrees). */
  roofs: { s0: number; s1: number; eaves: number; ridge: number; pitch: number }[];
  frontGables: FrontGable[];
  chimneys: Chimney[];
  /** Largest shift (m) between an OSM ring and the squared group rectangle. */
  maxShift: number;
}

export interface House {
  id: string;
  plot: number;
  houseType: HouseTypeName;
  street: string;
  /** Scene building id (OSM way). */
  building: string;
  form: HouseForm;
  partners: string[];
  group: string;
  /** OSM ring, counter-clockwise, scene metres. */
  footprint: Pt[];
  /** The unit inside its group: s0..s1 along the group front. */
  unit: { s0: number; s1: number };
  /** Direction the front faces (unit vector, toward the street) and its angle in degrees. */
  front: { vector: Pt; angle: number };
  storeys: number;
  eaves: number;
  ridge: number;
  roof: { kind: 'gable'; ridgeDirection: 'parallel-front'; pitch: number; dormers: number[]; chimneys: Chimney[] };
  porch: PorchKind;
  door: { s: number; w: number; colour: string; side: 'left' | 'right' | 'centre' | 'side' };
  windows: { front: WallOpenings; rear: WallOpenings; left: WallOpenings; right: WallOpenings };
  extensions: ('conservatory' | 'lean-to' | 'ramp')[];
  materials: { brick: string };
  garage: string | null;
  driveway: string;
  confidence: Confidence;
  sources: string[];
  inferred: string[];
}

export interface Gardens {
  /** One entry per plot: the grass rings (disjoint) of its front and back garden, with drives, roads and footways cut out. */
  lawns: Pt[][][];
  /** Close-board fence panels as short straight runs [from, to] (scene metres), at most 2.4 m each, clear of every drive, garage, road and footway. */
  fences: [Pt, Pt][];
}

export interface HouseData {
  houses: House[];
  groups: Group[];
  garages: Garage[];
  driveways: Driveway[];
  gardens: Gardens;
  /** Plot id of the home whose windows the page lights on a click (and the one `homeLightsOutline()` reports). */
  lightHouse: string;
}
