/** The season string sent to the drawing workers: the season id, then "+night" and "+lights" when on (src/engine/sky.js splits it). */
export const composeSeason = (id: string, night: boolean, lights: boolean): string => id + (night ? '+night' : '') + (lights ? '+lights' : '');
