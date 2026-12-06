/* The Mulberries: everything about the place that the map does not say. Colours, seasons, planting, cameras, legend,
   notes and credits are set here; house styles are owned by src/scene/houses*.ts. Season notes are sourced facts
   (docs/research.md section 7); anything not sourced is illustrative and says so in the field notes. */
import type { City } from './types.ts';
import { cameras, legendCameras, views } from './cameras.ts';
import { defaultTree, extraTrees, treeRules } from './planting.ts';
import scene from './scene.json' with { type: 'json' };
import { drives } from './houses.ts';
import { buildJourneys, type JourneyScene } from './journeys.ts';

// Cars and walkers: timetables built once from the map and the house inventory's drives (src/scene/vehicles.ts).
const { homes: _homes, ...journeys } = buildJourneys(scene as unknown as JourneyScene, drives);

const metSeasons = 'https://www.metoffice.gov.uk/weather/learn-about/weather/seasons/what-are-meteorological-seasons';
const metCleethorpes = 'https://www.metoffice.gov.uk/research/climate/maps-and-data/location-specific-long-term-averages/gcxbxk6cs';
const metSnow = 'https://weather.metoffice.gov.uk/learn-about/weather/types-of-weather/snow';
const planning = 'https://planninganddevelopment.nelincs.gov.uk/online-applications/applicationDetails.do?activeTab=summary&keyVal=N0XCA9LJKAZ00';
const snape = 'https://www.snapeproperties.co.uk/blog/2019/3/14/the-mulberries';
const note = (text: string, url = metCleethorpes, source = 'Met Office') => ({ text, source, url });

export const city: City = {
  name: 'The Mulberries',
  title: 'The Mulberries, Laceby',
  region: 'Laceby · North East Lincolnshire',
  place: 'Mulberry Lane × Butt Lane roundabout',
  timezone: 'Europe/London',
  level: 2.6,

  styles: {
    default: {
      facade: 'house',
      wall: ['#c98a64', '#d6a67c', '#c47d5a', '#d9b48e'],
      roof: 'gabled',
      ridge: 'long',
      pitch: 35,
      roofColour: ['#7f7a78', '#6f6b6c', '#8a8582'],
      roofTex: 'tiles',
      eaves: 0.3,
      levels: 2,
      floor: 2.6,
    },
    rules: [],
  },
  buildings: {},

  // Research section 4 (photo samples), lifted to the kit's warm, paper-friendly vividness. Photos were overcast.
  palette: {
    ground: '#e6e2bd', // gardens and verges between the roads: the kit's warm paper pushed towards pale lawn
    road: '#8b8883', // tarmac #6f6f6b, warmed and lightened so it reads against the paper
    pavement: '#c3bfb4', // tarmac footway #6a6862, lighter than the carriageway
    walk: '#c8c4b8',
    kerb: '#d9d3c3', // pale concrete kerb (#aaa397)
    marking: '#f1ecdc',
    paving: '#a29e94', // joints
    grass: '#8cc04c', // verge #7a9a45 lifted
    water: '#7ea99c', // a narrow drain: muted green-brown-blue
  },
  // Footways are tarmac: a plain, barely-there joint grid rather than stone slabs.
  paving: { style: 'grid', size: 5, colour: '#a39f95' },
  // Slim dark grey-green columns with a single arm (research section 4).
  lamp: { colour: '#46524e', height: 5.2, head: '#f3e7c4', auto: true },

  trees: { default: defaultTree, rules: treeRules, extra: extraTrees },

  // Anonymous small figures: muted UK clothing. Seasons change them through `coats` and `dress`.
  people: {
    clothes: ['#5b7a9a', '#b5584a', '#6e8f5c', '#d9b36a', '#8c7aa6', '#e7e0d0', '#44546a'],
    pants: ['#3f4a6e', '#2f3a52', '#5a5560', '#6b5e50', '#4a5a5e'],
  },
  vehicles: {
    kinds: ['hatch', 'small', 'sedan', 'mpv'],
    colours: ['#f2f2ee', '#2e3139', '#99a3ae', '#4f6f8f', '#a8483f', '#4b4b55'],
    plate: '#f7c600', // rear plate: yellow in the UK
    frontPlate: '#f2f2ee', // front plate: white
  },
  journeys,

  seasons: [
    {
      id: 'spring',
      label: 'Spring',
      leaves: 'blossom', // fresh leaf, white blossom on the hawthorn hedge and cherry
      petals: true,
      wx: 'fluff',
      grass: '#8fc94e',
      crowd: 0.2,
      dress: { colours: ['#9bc3d9', '#e6aea0', '#c8d99c', '#f1e3b8', '#e7e0d0'], share: 0.55 }, // light jackets
      note: note('Sunshine at Cleethorpes climbs from 121 hours in March to 210 hours in May (1991-2020 average).'),
    },
    {
      id: 'summer',
      label: 'Summer',
      leaves: 'summer',
      grass: '#82b848', // a touch drier, mid green
      crowd: 0.25,
      dress: { colours: ['#f4efe3', '#f2d27a', '#ee9a82', '#8fc9d8', '#f6f6f2', '#a8d08a'], share: 0.85 }, // T-shirts
      note: note('July is the warmest month at Cleethorpes, with an average daily high of 21.1°C (1991-2020).'),
    },
    {
      id: 'autumn',
      label: 'Autumn',
      leaves: 'autumn',
      wet: true,
      wx: 'drizzle',
      coats: true,
      grass: '#8da84a',
      crowd: 0.18,
      note: note('November is Cleethorpes’ wettest month: about 63 mm of rain on 12.8 days (1991-2020).'),
    },
    {
      id: 'winter',
      label: 'Winter',
      leaves: 'bare',
      coats: true,
      grass: '#b0b57a', // straw, dull green lawn
      crowd: 0.14,
      note: note('Cleethorpes averages 25 air frosts a year, most in December and January (1991-2020).'),
    },
    {
      id: 'snow',
      label: 'Snow',
      sub: 'winter',
      leaves: 'bare',
      snow: true,
      wx: 'snow',
      coats: true,
      crowd: 0.12,
      note: note('Snow often falls without settling: the UK averages 13.0 days of lying snow a year (1991-2020).', metSnow),
    },
  ],
  months: ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'],

  cameras,
  views,
  legend: [
    { name: 'Homes', source: 'OpenStreetMap · planning', count: '68', icon: 'buildings', camera: legendCameras.homes },
    { name: 'Streets', source: 'OpenStreetMap', count: '6', icon: 'streets', camera: legendCameras.streets },
    { name: 'Trees and green space', source: 'OpenStreetMap · estimated', count: '174', icon: 'trees', camera: legendCameras.trees },
    { name: 'Little Beck', source: 'OpenStreetMap · estimated', count: '', icon: 'water', camera: legendCameras.beck },
  ],

  notes: [
    {
      title: 'The development',
      text: '68 homes by Snape Properties, with Palmleaf Architects, approved by North East Lincolnshire Council in April 2015 (DM/0176/14/FUL) with garages, an access road, a mini roundabout and landscaping.',
      links: [
        { label: 'Snape Properties', url: snape },
        { label: 'Planning DM/0176/14/FUL', url: planning },
      ],
    },
    {
      title: 'House types',
      text: 'The architect named every house type after a tree: Ash, Aspen, Beech, Cedar, Elder, Magnolia, Maple, Mulberry, Sycamore, Walnut, Whitebeam and Willow. Here each house is a replica from the planning drawings; which type stands on which plot, and the rear and side elevations, are inferred.',
      links: [{ label: 'Planning drawings', url: planning }],
    },
    {
      title: 'Streets and surfaces',
      text: 'Mulberry Lane, Maple Walk, Aspen Lane, Apple Tree Lane and Walnut Lane reach Butt Lane at one mini roundabout. The main road is tarmac with pale kerbs and tarmac footways; the spur roads are specified in block paving. Walnut Lane, Maple Walk, Aspen Lane and Apple Tree Lane are drawn that way, as grey herringbone block paving with a red-brown edge course and a grey kerb (the colours come from the Walnut Lane street photo); Mulberry Lane and Butt Lane stay tarmac.',
      links: [{ label: 'Design and access statement', url: planning }],
    },
    {
      title: 'Green space and planting',
      text: 'The eastern boundary is an old hawthorn hedge, kept and trimmed. The northern cluster of slender broadleaf trees follows a street photo, but its species cannot be confirmed: alder or birch is drawn as an illustration. Beck-side and woodland trees are illustrative too; the planting plan lists oak, alder, Scots pine and wild cherry as proposals.',
      links: [{ label: 'Landscape statement', url: planning }],
    },
    {
      title: 'Little Beck',
      text: 'On maps the name covers a lane and the drain along the green’s north edge. The planning flood-risk assessment calls the nearby ditches ordinary watercourses; width and banks are not recorded, so the channel here is estimated from the aerial.',
      links: [{ label: 'Planning DM/0176/14/FUL', url: planning }],
    },
    {
      title: 'The mini roundabout',
      text: 'The planning papers call the Butt Lane junction a mini roundabout. Traffic drives on the left and goes clockwise round it.',
      links: [
        { label: 'Highway Code rules 159 to 203', url: 'https://www.gov.uk/guidance/the-highway-code/using-the-road-159-to-203' },
        { label: 'Planning DM/0176/14/FUL', url: planning },
      ],
    },
    {
      title: 'Seasons',
      text: 'Spring, summer and winter follow the Met Office’s meteorological seasons. The weather figures come from Cleethorpes, about 10 km away; Laceby’s own snow days were not found, so snow is an optional winter scene. Leaf and blossom timing are illustrative.',
      links: [
        { label: 'Met Office seasons', url: metSeasons },
        { label: 'Cleethorpes averages', url: metCleethorpes },
      ],
    },
    {
      title: 'What is illustrative',
      text: 'Colours, rear and side details, garage positions, lamp spacing, people, cars and their journeys are illustrative. No residents are shown or named.',
    },
    {
      title: 'Map corrections',
      text: 'OpenStreetMap spells one street “Mullberry Lane”; it is shown as Mulberry Lane. Short roads on the map that are footpaths are drawn as footpaths. The neighbouring care home and the water-treatment block are left out, as are the ditches and footpaths on the east side and the ditch on the west, and 23 garages seen on the aerial are added.',
      links: [{ label: 'OpenStreetMap way 473308285', url: 'https://www.openstreetmap.org/way/473308285' }],
    },
  ],
  credits: [
    { label: 'Met Office', url: metSeasons },
    { label: 'North East Lincolnshire Council planning', url: planning },
  ],
};
