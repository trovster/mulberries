/* Camera presets. Scene metres: x right, y up the page, origin at the plot centre (docs/map.md). The view from a camera
   with yaw Y sits on the ground side (cos Y, sin Y) of the look-at point, so to look along a unit direction d use
   yaw = atan2(-d.y, -d.x). Street cameras look along each street's centreline in scene.json `streets` (tests check the
   look-at points stay on those lines). Order on the views bar: Cinematic (built in), five streets, Green space, Bird's-eye. */
import type { Camera, View } from './types.ts';

/** Yaw (degrees) that looks along direction (dx, dy). */
export const lookAlong = (dx: number, dy: number): number => Math.round((Math.atan2(-dy, -dx) * 180) / Math.PI);

const street = (id: string, label: string, name: string, x: number, y: number, along: [number, number], extra: Partial<Camera> = {}): View & { street: string } => ({
  id,
  label,
  street: name,
  camera: { yaw: lookAlong(...along), pitch: 27, zoom: 2.7, x, y, z: 3, ...extra },
});

/** Street views: `street` is the scene.json centreline the look-at point (x, y) lies on. */
export const streetViews = [
  street('mulberry', 'Mulberry Lane', 'Mulberry Lane', -0.5, -19.5, [0.99, -0.12]),
  street('maple', 'Maple Walk', 'Maple Walk', -33.5, -43.5, [-0.03, 1]),
  street('aspen', 'Aspen Lane', 'Aspen Lane', -60.5, -79.5, [1, 0.03]),
  street('apple', 'Apple Tree Lane', 'Apple Tree Lane', 25.5, -50.5, [-0.19, 0.98]),
  street('walnut', 'Walnut Lane', 'Walnut Lane', -0.5, 37.5, [1, 0.1]),
];

/** The northern tree cluster (about 13 slender broadleaf trees centred near (-55, 25)), as in trees.png. */
export const greenCamera: Partial<Camera> = { yaw: -58, pitch: 28, zoom: 2.6, x: -50.5, y: 39.5, z: 5 };

export const views: View[] = [
  ...streetViews.map(({ street: _street, ...v }) => v),
  { id: 'green', label: 'Green space', camera: greenCamera },
];

/** Yaw (degrees) at which true north points straight up the screen: the camera sits on the ground side opposite north (painter.js's needle is then 0). */
export const northYaw = (north: readonly number[]): number => (Math.atan2(-north[1], -north[0]) * 180) / Math.PI;

/** Cinematic is a fixed camera on `iso`, a symmetric diamond: yaw 135 puts the square plot's edges at 45 degrees to the screen (45 plus a multiple of 90 does; 135 is the side opposite the old -35). The page fits the zoom to the plot.
 *  Bird's-eye is square-on: yaw -90 (a multiple of 90 makes the plot edges parallel to the screen) is the one of 0, 90, 180, -90 nearest north-up (north is 8 degrees off vertical, the plot's own rotation), at a steep pitch and a fixed zoom so the plate clears the views bar. */
export const cameras = { iso: { yaw: 135, pitch: 33, x: 0, y: 0, z: 4 }, bird: { yaw: -90, pitch: 73, zoom: 0.58, x: 0, y: 0, z: 4 } };

/** Legend fly-to cameras: Homes, Streets, Trees and green space, Little Beck. Aimed from Cinematic's side (yaw 135, within 15 degrees of it) so flying there does not swing the view round. */
export const legendCameras: Record<'homes' | 'streets' | 'trees' | 'beck', Partial<Camera>> = {
  homes: { yaw: 135, pitch: 32, zoom: 1.05, x: -0.5, y: -40.5, z: 4 },
  streets: { yaw: 135, pitch: 58, zoom: 0.88, x: 6, y: -40, z: 2 },
  trees: { yaw: 135, pitch: 30, zoom: 2.0, x: -45.5, y: 51.5, z: 5 },
  beck: { yaw: 120, pitch: 34, zoom: 1.9, x: -33, y: 98, z: 1 },
};
