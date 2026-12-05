/* The one place the map pipeline's output is imported. Everything else takes SCENE from here. */
import scene from './scene.json';
import type { SceneData } from './types.ts';

export const SCENE = scene as unknown as SceneData;
