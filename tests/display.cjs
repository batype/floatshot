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

const { placePin } = require('../desktop/display.cjs');
const area = {x:-1600,y:-50,width:1600,height:900};
const size = {width:410,height:330};
const [x,y] = placePin(area,size,[]);
const [left,top] = placePin(area,size,[{x,y,...size}]);
assert(x + size.width <= 0 && y >= area.y);
assert(left >= area.x && left + size.width < x && top === y);
const [cascadeX,cascadeY] = placePin(area,size,[area]);
assert(cascadeX < x && cascadeY > y && cascadeY + size.height < area.y + area.height);
console.log('Independent pin placement on a secondary display and crowded desktop passed');
