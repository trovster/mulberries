# Pocket City skill

Any place in the world, as a Pocket City: a square plot of real buildings, streets, trees, shops,
traffic and people, hand-drawn in isometric, with seasons and special occasions. Or a natural place as Pocket Nature:
real terrain with rock, water, waterfalls, plants, weather and visitors. One self-contained HTML page.

See it: https://april-zhu.com/pocketcity and https://april-zhu.com/pocketnature

## Install

Claude Code:

```bash
curl -fsSL https://april-zhu.com/pocketcity/skill/pocket-city.tar.gz | tar -xz -C ~/.claude/skills
```

Codex:

```bash
curl -fsSL https://april-zhu.com/pocketcity/skill/pocket-city.tar.gz | tar -xz -C ~/.codex/skills
```

Claude.ai (Settings → Capabilities → Skills): upload `pocket-city.skill`. Other agents that read `SKILL.md` skills:
unzip into their skills folder.

Needs Python 3.9+ with `pip install shapely` (natural places also `pip install numpy scipy pillow`), Node 18+ (22+
preferred), and Google Chrome or Chromium for the check renders. The agent needs network access for OpenStreetMap,
elevation tiles and web research (in Codex, allow network for the session or approve it when asked).

## Use

Ask: "Make a pocket city of Portofino harbour, 230 m", "Gion in Kyoto, 200 m", "a pocket city around the Pantheon in Rome", "my street in
Lisbon: Rua da Rosa at Travessa da Queimada, 180 m". For nature: "Horseshoe Bend", "the Rhine Falls, 250 m", "rice
terraces near Sa Pa", "Plitvice lakes". The skill fetches the map (and the elevation), places the square so no famous
building or feature is cut, researches the buildings or the land, street life, climate and festivals, hand-builds the
landmarks and checks the result in renders.

What you get on the page: buildings with real façades and shopfronts, paved squares, trees by species, water with
reflections and ripples, moving people, bikes, cars and boats, seasons that each look different, and special occasions
(night scenes with lit windows, lamps, bonfires, fairy lights, falling petals). On a Pocket Nature page: one
continuous inked surface of real terrain, rock beds, see-through water with reflections and flow, waterfalls with foam
and mist, trees and bushes by season, engraving-style clouds with rain, and visitors at viewpoints, on trails, rafts
and boats. Seven finished places come with it: Watarase, Guilin, Sa Pa, Furong, Horseshoe Bend, Rhine Falls, Poreč.

## Credits

Pocket City by April Zhu. The drawing kit builds on Colorfigures and iso-glow, which build on Tolga Cohce's
iso-figure (MIT). Map data © OpenStreetMap contributors (ODbL). Elevation in the examples: Terrarium terrain tiles
(AWS Open Data, with USGS 3DEP), Copernicus DEM GLO-30, swissALTI3D and swissBUILDINGS3D (© swisstopo), GSI DEM5A
(Geospatial Information Authority of Japan). Licence: free for non-commercial use only
(PolyForm Noncommercial 1.0.0, see LICENSE). For commercial use, ask April Zhu (https://april-zhu.com/#contact).
