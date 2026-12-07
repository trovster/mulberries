/* House types: what each planning drawing shows (docs/research.md section 2), as data the layout code reads.
   Source ids: S8 = DM/0176/14/FUL drawings (2014), S13 = DM/0054/16/FUL drawings (2016, withdrawn), S16 = the supplied
   Street View and aerial. The number is the document id on the council's register. */
import type { HouseTypeName, OpeningKind, PorchKind } from './types.ts';

export interface TypeSpec {
  storeys: number;
  eaves: number;
  pitch: number;
  /** Nominal width x depth of one dwelling (m), measured from the drawing; used to score plot-to-footprint fits. */
  nominal: [number, number];
  porch: PorchKind;
  /** Ground-floor front, left to right, for a unit whose door is at its right-hand end ('door' marks it). */
  ground: OpeningKind[];
  /** Where the door sits for a detached or single unit: 'centre' keeps the order above, 'left'/'right' put it at that end. */
  doorSide: 'edge' | 'centre' | 'left' | 'right' | 'side';
  first: number;
  dormers: number;
  gable: 'none' | 'pair-centre' | 'ash-pair' | 'terrace' | 'wing';
  chimneys: 'ends' | 'terrace' | 'single' | 'rear';
  extension?: 'conservatory' | 'lean-to';
  sources: string[];
  inferred: string[];
}

const common = ['rear windows and French doors', 'side windows', 'brick colour and mix', 'window glazing pattern'];

export const SPECS: Record<HouseTypeName, TypeSpec> = {
  Maple: { storeys: 2, eaves: 5.1, pitch: 36, nominal: [9.8, 7.4], porch: 'none', ground: ['bigwin', 'door', 'win'], doorSide: 'centre', first: 3, dormers: 0, gable: 'none', chimneys: 'ends', sources: ['S8:982157', 'S13:1245007', 'S13:1245014'], inferred: common },
  Aspen: { storeys: 2, eaves: 5.1, pitch: 36, nominal: [9.0, 7.3], porch: 'hood-posts', ground: ['win', 'door', 'win'], doorSide: 'centre', first: 3, dormers: 0, gable: 'none', chimneys: 'ends', sources: ['S8:982144', 'S13:1245006'], inferred: common },
  Sycamore: { storeys: 2, eaves: 5.1, pitch: 36, nominal: [7.1, 9.3], porch: 'none', ground: ['door', 'win', 'win'], doorSide: 'left', first: 3, dormers: 0, gable: 'none', chimneys: 'rear', sources: ['S8:982163', 'S13:1245015'], inferred: common },
  Walnut: { storeys: 2, eaves: 5.1, pitch: 36, nominal: [6.9, 9.3], porch: 'white-surround', ground: ['win', 'win', 'door'], doorSide: 'edge', first: 3, dormers: 0, gable: 'none', chimneys: 'ends', sources: ['S8:982167', 'S8:982164', 'S8:982165', 'S13:1236489', 'S16:houses.png'], inferred: ['rear windows and French doors', 'side windows beyond the Maple Walk gable', 'brick colour and mix'] },
  Magnolia: { storeys: 2, eaves: 5.1, pitch: 36, nominal: [6.35, 8.8], porch: 'pitched-hood', ground: ['win', 'win', 'door', 'narrow'], doorSide: 'edge', first: 3, dormers: 0, gable: 'pair-centre', chimneys: 'ends', sources: ['S8:982149', 'S13:1236486'], inferred: common },
  Ash: { storeys: 2, eaves: 5.1, pitch: 36, nominal: [5.15, 9.5], porch: 'gable-recess', ground: ['bigwin', 'narrow', 'door'], doorSide: 'edge', first: 2, dormers: 0, gable: 'ash-pair', chimneys: 'ends', sources: ['S8:982152', 'S8:982150', 'S8:982141', 'S13:1245012', 'S13:1245013'], inferred: common },
  'Ash Terrace': { storeys: 2, eaves: 5.1, pitch: 36, nominal: [5.4, 9.5], porch: 'gable-recess', ground: ['bigwin', 'door'], doorSide: 'edge', first: 2, dormers: 0, gable: 'terrace', chimneys: 'terrace', sources: ['S8:982143', 'S8:982142', 'S13:1245016', 'S13:1245017', 'S16:houses.png'], inferred: [...common, 'a fifth terraced dwelling (OpenStreetMap shows five attached footprints, the drawings four)'] },
  Elder: { storeys: 2, eaves: 5.1, pitch: 36, nominal: [4.1, 9.3], porch: 'flat-canopy', ground: ['win', 'door'], doorSide: 'edge', first: 2, dormers: 0, gable: 'none', chimneys: 'ends', sources: ['S8:982148'], inferred: [...common, 'the pair is mapped as two separate footprints 2 m apart'] },
  Whitebeam: { storeys: 1.5, eaves: 3.0, pitch: 38, nominal: [6.35, 9.9], porch: 'side-ramp', ground: ['win2', 'win2'], doorSide: 'side', first: 0, dormers: 2, gable: 'none', chimneys: 'ends', extension: undefined, sources: ['S8:982168'], inferred: [...common, 'dormer bungalow ramps drawn schematically'] },
  Beech: { storeys: 1.5, eaves: 3.0, pitch: 38, nominal: [6.5, 10.1], porch: 'side-ramp', ground: ['bigwin', 'win'], doorSide: 'side', first: 0, dormers: 2, gable: 'none', chimneys: 'single', sources: ['S8:982145'], inferred: common },
  Willow: { storeys: 2, eaves: 4.6, pitch: 38, nominal: [11.4, 8.85], porch: 'none', ground: ['win', 'bigwin', 'win'], doorSide: 'side', first: 1, dormers: 2, gable: 'wing', chimneys: 'single', sources: ['S8:982170', 'S8:982169', 'S13:1245011'], inferred: [...common, 'rendered upper walls drawn as brick'] },
  Mulberry: { storeys: 1.5, eaves: 3.4, pitch: 38, nominal: [13.2, 7.6], porch: 'none', ground: ['win', 'door', 'win'], doorSide: 'centre', first: 0, dormers: 2, gable: 'wing', chimneys: 'single', sources: ['S8:982160'], inferred: [...common, 'rendered gable drawn as brick'] },
  Apple: { storeys: 1.5, eaves: 3.4, pitch: 38, nominal: [13.7, 7.6], porch: 'none', ground: ['win', 'door', 'win'], doorSide: 'centre', first: 0, dormers: 2, gable: 'wing', chimneys: 'single', extension: 'conservatory', sources: ['S13:1236476'], inferred: [...common, 'rendered gable drawn as brick'] },
  Conifer: { storeys: 2, eaves: 5.1, pitch: 36, nominal: [7.15, 9.4], porch: 'flat-canopy', ground: ['win', 'win', 'door'], doorSide: 'right', first: 3, dormers: 0, gable: 'none', chimneys: 'single', extension: 'lean-to', sources: ['S13:1236483'], inferred: common },
};
