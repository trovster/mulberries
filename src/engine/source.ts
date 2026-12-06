/* Assembles the worker-side drawing engine from the vendored Pocket City kit plus our two extension slots.
   The kit files are plain scripts that share globals; order matters. This mirrors the kit's build.py + page.js:
     projection, models, streetFigures, data, landmarks, city, foliage, painter
   where `landmarks` is src/engine/houses.js, src/engine/journeys.js is inserted straight after city.js and src/engine/sky.js
   (night and home lights: it wraps setSeason) after that. */
import projection from '../../vendor/pocket-city/kit/projection.js?raw';
import models from '../../vendor/pocket-city/kit/models.js?raw';
import streetFigures from '../../vendor/pocket-city/kit/streetFigures.js?raw';
import city from '../../vendor/pocket-city/kit/city.js?raw';
import foliage from '../../vendor/pocket-city/kit/foliage.js?raw';
import painter from '../../vendor/pocket-city/kit/painter.js?raw';
import houses from './houses.js?raw';
import journeys from './journeys.js?raw';
import sky from './sky.js?raw';
import { housesPayload } from '../scene/houses.ts';

/** The kit reads SCENE and CITY as globals; this is the kit's "data" block. HOUSES is ours: the house inventory (src/scene/houses.ts). */
export const dataBlock = (scene: unknown, config: unknown): string =>
  'const SCENE=' + JSON.stringify(scene) + ';\nconst CITY=' + JSON.stringify(config) + ';\nconst HOUSES=' + JSON.stringify(housesPayload()) + ';';

/** `renderWithHome(m)` is `renderFrame(m)` plus `home` and `car`, each an outline in canvas CSS pixels or null: the house whose lights a click toggles (houses.js `homeLightsOutline`) and the owner's parked car, which a click sends off on a journey (journeys.js `ownerCarOutline`).
 *  `m.depart` is the simulation time at which that car was clicked (or null). It is applied before the frame is drawn, so a frame stays a pure function of its message. */
const withHome =
  'function renderWithHome(m){setOwnerDeparture(m.depart);const r=renderFrame(m);r.home=typeof homeLightsOutline==="function"?homeLightsOutline():null;r.car=ownerCarOutline();return r}';

/** The whole engine as one script. It defines `renderFrame(m)` and `renderWithHome(m)`. */
export const engineSource = (scene: unknown, config: unknown): string =>
  [projection, models, streetFigures, dataBlock(scene, config), houses, city, journeys, sky, foliage, painter, withHome].join('\n');

/** Globals the engine reads before anything else runs. */
export const profileSource = (phone: boolean): string => `self.PHONE_PROFILE=${phone};self.PAGE_SEARCH="";\n`;

/** A render worker's body: the engine plus the message loop that answers `renderFrame` requests. */
export const workerSource = (scene: unknown, config: unknown, phone: boolean): string =>
  profileSource(phone) +
  engineSource(scene, config) +
  '\nself.onmessage=({data:m})=>{try{const r=renderWithHome(m);postMessage({...r,seq:m.seq,generation:m.generation},[r.bitmap])}catch(error){postMessage({error:String(error.stack||error)})}};postMessage({ready:true});';
