const assert = require('node:assert/strict');
const { currentDisplay, findSource } = require('../desktop/display.cjs');
const displays = [{id: 5}, {id: 8}];
const sources = [
  { id: 'screen:0:0', display_id: '8' },
  { id: 'window:987:0', display_id: '5' },
  { id: 'screen:1:0', display_id: '5' },
];
const screen = {
  getCursorScreenPoint: () => ({x:-20,y:45}),
  getDisplayNearestPoint: point => point.x < 0 ? displays[1] : displays[0],
};
assert.equal(currentDisplay(screen),'8');
assert.equal(findSource(currentDisplay(screen), displays, sources), sources[0]);
assert.equal(findSource('5', displays, sources), sources[2]);
const unknown = {id:'screen:0:0',display_id:''};
assert.equal(findSource('8', displays, [unknown]),undefined);
assert.equal(findSource('5', [displays[0]], [unknown]),unknown);
assert.equal(findSource('8', [displays[0]], sources),undefined);
assert.equal(findSource('8', displays, [sources[0],sources[0]]),undefined);
console.log('Pointer monitor, reversed order, single display, missing IDs and disconnect passed');
