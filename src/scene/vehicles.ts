/* Cars and walkers: what is parked where, who makes journeys and when. Pure data; src/scene/journeys.ts turns it into
   paths and timetables. Everything here is illustrative (docs/research.md section 8): UK hatchbacks and SUVs in white,
   grey and dark colours. No real vehicles or residents are shown. Models are kit car types (vendor kit models.js). */

export type CarModel = 'small' | 'hatch' | 'sedan' | 'estate' | 'suv' | 'mpv';
export type Arm = 'west' | 'south';

/** Mostly grey, white and dark, as on a modern UK estate (city.ts `vehicles.colours` is the kit's own palette). */
export const bodyColours = ['#f2f2ee', '#2e3139', '#99a3ae', '#4b4b55', '#4f6f8f', '#a8483f', '#c9ccd0', '#3a3f48'];
export const bodyModels: CarModel[] = ['hatch', 'suv', 'hatch', 'estate', 'small', 'suv', 'sedan', 'mpv'];

export interface PoolCar {
  id: string;
  model: CarModel;
  colour: string;
  /** Home: the driveway on this street found at this fraction (0..1) along it, nearest to the street's start. */
  street: string;
  at: number;
  /** Butt Lane arm used to leave the scene and the one used to come back. */
  out: Arm;
  back: Arm;
  /** Seconds out of the scene. */
  away: number;
  /** Cruise speed on the estate roads, m/s (6..8). */
  speed: number;
}

/** The owner's car, parked on the lit house's drive: it stays put until it is clicked, then makes one journey (src/main.ts). */
export type OwnerCar = Omit<PoolCar, 'street' | 'at'>;

export interface ThroughCar {
  id: string;
  model: CarModel;
  colour: string;
  from: Arm;
  to: Arm;
  /** The car comes round once per `every` seconds, which must divide the cycle. */
  every: number;
  speed: number;
}

export interface KerbCar {
  /** Distance along Mulberry Lane from the roundabout (metres), nudged clear of drives and junctions. */
  s: number;
  /** +1: parked on the left edge of traffic heading away from the roundabout; -1: of traffic heading towards it. */
  dir: 1 | -1;
}

export interface VehicleConfig {
  /** Every journey repeats on this cycle (seconds). */
  cycle: number;
  /** A resident is never nearer than this to another moving car (metres) when the timetable is made. */
  clear: number;
  /** Pause while the driver changes gear at the end of a reverse or a three-point turn. */
  pause: number;
  pool: PoolCar[];
  through: ThroughCar[];
  owner: OwnerCar;
  /** Share of the remaining drives that hold a permanently parked car (chosen by hashing the house id). */
  parkedShare: number;
  kerb: { street: string; cars: KerbCar[] };
  /** Pedestrians: route (name, nth route of that name in scene.routes) with a feed, and how rarely a walker starts. */
  peds: { routes: [string, number][]; interval: number };
}

export const vehicles: VehicleConfig = {
  cycle: 600,
  clear: 9,
  pause: 0.8,
  pool: [
    { id: 'car-walnut', model: 'suv', colour: '#2e3139', street: 'Walnut Lane', at: 0.45, out: 'west', back: 'south', away: 110, speed: 7 },
    { id: 'car-maple', model: 'hatch', colour: '#f2f2ee', street: 'Maple Walk', at: 0.4, out: 'south', back: 'west', away: 90, speed: 6.5 },
    { id: 'car-aspen', model: 'estate', colour: '#99a3ae', street: 'Aspen Lane', at: 0.5, out: 'west', back: 'west', away: 130, speed: 7.5 },
    { id: 'car-apple', model: 'small', colour: '#4f6f8f', street: 'Apple Tree Lane', at: 0.35, out: 'south', back: 'south', away: 100, speed: 7 },
    { id: 'car-mulberry', model: 'sedan', colour: '#4b4b55', street: 'Mulberry Lane', at: 0.6, out: 'west', back: 'south', away: 120, speed: 7 },
  ],
  through: [
    { id: 'pass-1', model: 'hatch', colour: '#c9ccd0', from: 'south', to: 'west', every: 300, speed: 9 },
    { id: 'pass-2', model: 'suv', colour: '#a8483f', from: 'west', to: 'south', every: 600, speed: 9 },
  ],
  owner: { id: 'car-owner', model: 'sedan', colour: '#4b4b55', out: 'west', back: 'south', away: 90, speed: 7 },
  parkedShare: 0.36,
  kerb: {
    street: 'Mulberry Lane',
    cars: [
      { s: 28, dir: -1 },
      { s: 56, dir: 1 },
      { s: 83, dir: -1 },
      { s: 110, dir: 1 },
    ],
  },
  peds: {
    routes: [
      ['Green walk (estimated)', 0],
      ['Green walk (estimated)', 1],
      ['Mulberry Lane', 0],
      ['Mulberry Lane', 3],
      ['Walnut Lane', 1],
      ['Maple Walk', 0],
      ['Apple Tree Lane', 2],
      ['Aspen Lane', 0],
      ['Butt Lane', 0],
    ],
    interval: 105,
  },
};
