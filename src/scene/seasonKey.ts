/** The season string sent to the drawing workers: the season id, then "+night" when on (src/engine/sky.js splits it). It is the stamp cache's key, so nothing that should not redraw the whole estate belongs in it. */
export const composeSeason = (id: string, night: boolean): string => id + (night ? '+night' : '');
