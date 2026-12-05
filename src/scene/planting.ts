/* Planting: the kit's tree rules, keyed by the species names in scene.json ("Green tree", "Hedge", "Beck tree",
   "Park tree", "Woodland"). Greens are clear, never grey-green (kit style). Species are ILLUSTRATIVE except the hawthorn
   hedge: docs/research.md section 6 records the eastern boundary as an old hawthorn hedge, the cluster in the Street View
   photo as "species not verifiable" (alder or birch look-alike), and Scots pine / wild cherry / alder as planned belt
   planting (a proposal, not a photograph). Style numbers: 1 upright broadleaf, 3 round, 4 fine-leaved, 5 conifer. */
import type { TreeRule, TreeSpec } from './types.ts';

/** Default for any species name no rule matches: a round, clear-green broadleaf. */
export const defaultTree: TreeSpec = { style: 3, colours: ['#6aa245', '#86b755'], height: 9, spring: '#a9d45e', autumn: '#c9a23c' };

export const treeRules: TreeRule[] = [
  // The lone tree east of the cluster (trees.png, right): one rounded, spreading broadleaf, dark green.
  {
    match: '^Green tree \\(spreading\\)',
    style: 3,
    colours: ['#4f8a38', '#5f9a40'],
    height: 11,
    bark: '#a79c8c',
    spring: '#a8d45c',
    autumn: '#b4a238',
  },
  // The northern cluster and the scattered young trees (trees.png): tall, slender, multi-stemmed broadleaf (alder/birch
  // look-alike, illustrative) on clear pale trunks. The kit's column (7) and airy (5) forms are narrow and the linden (1)
  // a little broader, so mixing the three by position gives a loose, irregular canopy rather than one round clump.
  // Photo, late October: mostly dark green-olive with a partial ochre tint and a few orange leaves, so autumn is a mix
  // (each form meets each tint, so tint and form vary independently).
  {
    match: '^Green tree',
    colours: ['#3f7d32', '#4f8a38', '#5d9a40'],
    bark: '#b3a999',
    spring: '#a8d45c',
    vary: 0.14,
    mix: [7, 5, 5, 1].flatMap((style) => [
      { style, autumn: '#9aa63a', share: 4 }, // olive: still mostly green
      { style, autumn: '#c8a038', share: 3 }, // ochre
      { style, autumn: '#cf7a30', share: 1 }, // the odd orange tree
    ]),
  },
  // Eastern boundary: old hawthorn hedge. White May blossom, red haws and russet leaf in autumn, thin and twiggy in winter.
  {
    match: '^Hedge',
    style: 3,
    colours: ['#5a9238', '#6fa545'],
    height: 3.2,
    spring: '#9fd05a',
    blossom: '#fffbe6',
    cream: true, // keep the blossom white: the kit's shading would turn it lilac (src/engine/journeys.js)
    autumn: '#b4562c',
    winter: '#8d7459',
  },
  // Little Beck bank scrub: alder / willow-like, fine-leaved. Alder keeps its leaf late, so autumn is olive-gold.
  {
    match: '^Beck tree',
    style: 4,
    colours: ['#68a24c', '#82b658'],
    spring: '#b4da66',
    autumn: '#a9a83c',
    vary: 0.2,
  },
  // Prep's illustrative fill west of Butt Lane: mixed broadleaf with a little wild cherry (blossom) and Scots pine
  // (the only evergreen in the scene, so winter is not entirely bare).
  {
    match: '^(Woodland|Park tree)',
    vary: 0.35,
    mix: [
      { style: 3, colours: ['#5f9a40', '#78ae4c'], height: 10, spring: '#a8d45c', autumn: '#c8a038', share: 4 },
      { style: 1, colours: ['#5d9a3c'], height: 12, spring: '#a8d45c', autumn: '#cf7a30', share: 2 },
      { style: 3, colours: ['#6aa245'], height: 7, spring: '#b0d868', blossom: '#f6d3da', autumn: '#c9622e', share: 1 },
      { style: 5, colours: ['#3f7d44'], height: 13, evergreen: true, share: 1 },
    ],
  },
];

/** Photographed trees missing from the map: none. */
export const extraTrees: [number, number, number, string][] = [];
