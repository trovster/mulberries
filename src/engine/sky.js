/* Worker slot 3 (after journeys.js, before foliage.js): night and house lights.
   The page sends the season as "<id>" plus optional "+night" and "+lights" (see src/scene/seasonKey.ts), e.g. "rain+night+lights".
   setSeason is re-bound to split that: the kit gets the plain season id, night turns on the kit's SEASON.night dusk look
   (every lamp lights with a pool on the ground, generic windows light by litShare), and SEASON.homeLights tells the houses
   to light the clicked home. SEASON_ID is set to the whole string, so renderFrame's `SEASON_ID !== m.season` check only
   re-runs this on a real change, and the string in the camera key invalidates the cached drawings. */
{
  const NIGHT = 0.85; // 0 is day, 1 is full dusk blue; 0.85 sinks the colours but keeps the ink drawing legible
  const LIT_SHARE = 0.5; // share of generic windows lit at night (the kit's default is .55)
  const kitSetSeason = setSeason;
  setSeason = function (key) {
    const [id, ...flags] = String(key).split('+');
    kitSetSeason(id);
    if (flags.includes('night')) {
      SEASON.night = NIGHT;
      SEASON.litShare = LIT_SHARE;
    }
    SEASON.homeLights = flags.includes('lights');
    SEASON_ID = key;
  };
}
