/* Runs after painter.js. Labels depend on the projection and selected options, rather than the traffic clock.
   lastCameraKey includes the viewport, camera, season and finish, and is updated by renderFrame before labelsOut. */
const uncachedLabelsOut = labelsOut;
let lastLabelsKey = '', lastLabels = [];
labelsOut = function (flags) {
  const key = [lastCameraKey, !!flags?.road, !!flags?.plot, !!flags?.type].join('|');
  if (key !== lastLabelsKey) {
    lastLabels = uncachedLabelsOut(flags);
    lastLabelsKey = key;
  }
  return lastLabels;
};
