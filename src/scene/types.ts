/* Typed shape of the Pocket City `city.json` (see vendor/pocket-city/README.md and the kit's city.js, which reads it as
   the global CITY). Only the fields this project uses are listed; the schema is open, so most objects also accept
   other keys. Colours are hex strings; a list of colours means "vary between these". */

export type Colour = string;
export type Open = { [key: string]: unknown };

export interface Camera {
  yaw: number;
  pitch: number;
  zoom: number;
  x: number;
  y: number;
  z: number;
}

export interface Season extends Open {
  id: string;
  label: string;
  /** Set on a sub-season (snow, rain): the season whose chip it belongs to. It is never in `months`. */
  sub?: string;
  leaves?: 'spring' | 'summer' | 'autumn' | 'bare' | 'blossom';
  wet?: boolean;
  snow?: boolean;
  coats?: boolean;
  umbrellas?: boolean;
  wx?: 'rain' | 'drizzle' | 'snow' | 'fluff';
  crowd?: number;
  grass?: Colour;
}

export interface View {
  id: string;
  label: string;
  camera: Partial<Camera>;
}

export type LegendIcon = 'buildings' | 'trees' | 'streets' | 'landmark' | 'water' | 'shops';

export interface LegendItem {
  name: string;
  source?: string;
  count?: string;
  icon?: LegendIcon;
  camera: Partial<Camera>;
}

export interface FieldNote {
  title: string;
  text: string;
  /** `dialog`: the id of a <dialog> in index.html that opens instead of following `url` (which stays the no-script fallback). */
  links?: { label: string; url: string; dialog?: string }[];
}

export interface Credit {
  label: string;
  url: string;
}

export interface Style extends Open {
  facade?: string;
  wall?: Colour | Colour[];
  levels?: number;
  floor?: number;
  roof?: 'auto' | 'flat' | 'gabled' | 'hipped' | 'pyramidal';
  pitch?: number;
  ridge?: 'long' | 'short' | 'street';
  roofColour?: Colour | Colour[];
  roofTex?: string;
  eaves?: number;
}

export interface StyleRule {
  if: Open;
  set: Style;
  more?: boolean;
}

export interface TreeSpec extends Open {
  style?: number;
  colours?: Colour[];
  height?: number;
  evergreen?: boolean;
  autumn?: Colour;
  spring?: Colour;
  blossom?: Colour;
  winter?: Colour;
  share?: number;
  vary?: number;
  mix?: TreeSpec[];
}

export interface TreeRule extends TreeSpec {
  /** Regex matched against the species name. */
  match: string;
}

export interface Vehicles extends Open {
  kinds?: string[];
  colours?: Colour[];
  /** Rear number plate. UK: yellow. */
  plate?: Colour;
  /** Front number plate (the kit falls back to `plate`). UK: white. */
  frontPlate?: Colour;
}

/** One continuous stretch of a car's motion, sampled about every 0.5 m. `t` is seconds since the leg began (it repeats
 *  where the car pauses to change gear), `h` the heading in radians (a reversing car faces against its motion). */
export interface JourneyLeg {
  dur: number;
  t: number[];
  x: number[];
  y: number[];
  h: number[];
}

/** A car with a timetable. Resident: parked in `spot`, then leg 0 (out), away (off-scene), leg 1 (back), parked again.
 *  Through: leg 0 only (it appears at one scene edge and leaves at the other). Everything repeats every `period`. */
export interface JourneyCar {
  id: string;
  kind: 'resident' | 'through';
  model: string;
  colour: string;
  period: number;
  /** Seconds after t = 0 (mod period) at which leg 0 begins. */
  start: number;
  /** Seconds out of the scene between leg 0 and leg 1 (residents). */
  away: number;
  spot?: { x: number; y: number; h: number };
  legs: JourneyLeg[];
}

export interface ParkedCar {
  id: string;
  x: number;
  y: number;
  h: number;
  model: string;
  colour: string;
  where: 'drive' | 'kerb';
}

export interface Roundabout {
  c: [number, number];
  /** Radius of the painted central disc (metres) and of the ring cars circulate on. */
  disc: number;
  ring: number;
  /** Vehicle arms (the north arm is a footway): unit vector out of the centre, and the carriageway's half width. */
  arms: { u: [number, number]; w: number }[];
}

/** Everything the worker needs to draw cars and thin the pedestrians (see src/scene/journeys.ts). */
export interface CityJourneys {
  /** Half the plate side: cars fade out as they reach it. */
  bound: number;
  roundabout: Roundabout;
  cars: JourneyCar[];
  /** The owner's car on the lit house's drive: parked until a click sets its `start` (the worker overrides it from the render message), then one journey. Not in `cars`. */
  owner?: JourneyCar;
  parked: ParkedCar[];
  /** Indices into scene.routes of the pedestrian routes that keep a feed, and their base interval in seconds. */
  peds: { routes: number[]; interval: number };
}

export interface City extends Open {
  name: string;
  /** Browser tab title; the static page title is set in index.html. */
  title?: string;
  region?: string;
  timezone: string;
  level?: number;
  styles: { default: Style; rules?: StyleRule[] };
  /** Overrides for single buildings, by id from scene.json. */
  buildings?: Record<string, Style>;
  palette?: Record<string, Colour>;
  paving?: Open;
  lamp?: Open;
  trees?: { default?: TreeSpec; rules?: TreeRule[]; extra?: [number, number, number, string][] };
  people?: Record<string, Colour[]>;
  vehicles?: Vehicles;
  /** Built from src/scene/vehicles.ts and the driveways (src/scene/journeys.ts); read by src/engine/journeys.js. */
  journeys?: CityJourneys;
  seasonLabel?: string;
  seasons: Season[];
  /** No occasions are configured; the page hides the "Special scenes" menu. */
  occasionLabel?: string;
  occasions?: Season[];
  /** Twelve season ids, January first. Never contains a sub-season such as snow or rain. */
  months: string[];
  cameras?: { iso?: Partial<Camera>; bird?: Partial<Camera> };
  views?: View[];
  legend?: LegendItem[];
  notes?: FieldNote[];
  credits?: Credit[];
}

/** The parts of scene.json that validation reads. The map pipeline writes the rest. */
export interface SceneData extends Open {
  meta: {
    lat: number;
    lon: number;
    size: number;
    rotation: number;
    /** Half the plate side, metres. */
    half?: number;
    /** Unit vector of true north in scene metres. */
    north?: [number, number, number];
    osm_base?: string;
    drive?: 'left' | 'right';
  } & Open;
  buildings: { id: string }[];
  species?: string[];
  trees?: [number, number, number, ...unknown[]][];
}
