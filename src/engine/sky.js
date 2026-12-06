/* Worker slot 3 (after journeys.js, before foliage.js): night and house lights.
   The page sends the season as "<id>" plus an optional "+night" (see src/scene/seasonKey.ts), e.g. "rain+night".
   setSeason is re-bound to split that: the kit gets the plain season id and night turns on the kit's SEASON.night dusk look
   (every lamp lights with a pool on the ground, generic windows light by litShare). SEASON_ID is set to the whole string, so
   renderFrame's `SEASON_ID !== m.season` check only re-runs this on a real change, and the string in the camera key
   invalidates the cached drawings.
   The clicked home's lights are NOT in that string: the string is the cache key, and changing it would clear every stamped
   drawing in every worker, so the whole estate would be redrawn (the vector pass, then the cached raster) and its edges would
   flicker. The message carries `lights` instead; renderWithHome calls setHomeLights, which flips SEASON.homeLights and
   drops only the lit group's stamp. */
let setHomeLights;
{
  const NIGHT = 0.85; // 0 is day, 1 is full dusk blue; 0.85 sinks the colours but keeps the ink drawing legible
  const LIT_SHARE = 0.5; // share of generic windows lit at night (the kit's default is .55)
  let HOME_ON = false;
  const kitSetSeason = setSeason;
  setSeason = function (key) {
    const [id, ...flags] = String(key).split('+');
    kitSetSeason(id);
    if (flags.includes('night')) {
      SEASON.night = NIGHT;
      SEASON.litShare = LIT_SHARE;
    }
    SEASON.homeLights = HOME_ON;
    SEASON_ID = key;
  };
  setHomeLights = function (on) {
    if (on === HOME_ON) return;
    HOME_ON = SEASON.homeLights = on;
    stamps.delete('block' + models.indexOf(LIT_MODEL));
  };
}
