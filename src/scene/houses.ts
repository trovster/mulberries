/* The house inventory: one record per dwelling (68), one per garage (23), the drives, and the party groups that share a
   roof. Everything is derived once from scene.json and the plot table in `houses/plots.ts` (method and confidence in
   docs/houses.md); the worker engine (src/engine/houses.js) draws from the `HOUSES` payload built here. */
import scene from './scene.json' with { type: 'json' };
import { buildInventory, type SceneInput } from './houses/derive.ts';
import type { Driveway, HouseData } from './houses/types.ts';

export type * from './houses/types.ts';

export const inventory: HouseData = buildInventory(scene as unknown as SceneInput);
export const { houses, groups, garages, driveways, gardens, lightHouse } = inventory;

/** Flattened drives for the journeys agent: every drive carries its `houseId`. */
export const drives: Driveway[] = driveways;

/** What the render workers receive as the global `HOUSES`. */
export const housesPayload = (): HouseData => inventory;
