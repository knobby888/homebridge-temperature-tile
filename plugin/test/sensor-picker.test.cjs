const { test } = require('node:test');
const assert = require('node:assert/strict');
const model = require('../homebridge-ui/public/sensor-model.js');
const { TempTilePlatform } = require('../dist/platform.js');
const kitchen = { id: 'a', uniqueId: 'a', sourceName: 'Kitchen Temperature', accessoryName: 'Kitchen', temperatureC: 20, humidity: 55, source: 'ui_api' };
const bedroom = { id: 'b', uniqueId: 'b', sourceName: 'Bedroom Temperature', accessoryName: 'Bedroom', temperatureC: 18, source: 'ui_api' };
const discovered = [kitchen, bedroom];

test('explicit additions preserve existing config, names, bridge, and offsets without mutating the draft', () => {
  const block = { platform: 'TempTile', name: 'My existing platform', _bridge: { username: 'AA' }, ui: { password: 'secret' }, includeHumidity: false, sensors: [{ sourceName: 'Kitchen', offsetC: 1.25, displayName: 'Existing' }] };
  const original = structuredClone(block);
  const [next] = model.add([block], bedroom, discovered);
  assert.deepEqual(block, original);
  assert.deepEqual(next, { ...block, sensors: [...block.sensors, { sourceName: bedroom.sourceName, uniqueId: 'b', enabled: true, offsetC: 0 }] });
});
test('picker cannot add an already configured sensor or silently enable a disabled one', () => {
  const block = { sensors: [{ sourceName: ' kitchen ', enabled: false }] };
  assert.throws(() => model.add([block], kitchen, discovered), /Already configured/);
  assert.equal(block.sensors[0].enabled, false);
});
test('ambiguous names cannot accidentally create additional tiles with the current runtime matcher', () => {
  const sameName = { ...bedroom, sourceName: kitchen.sourceName };
  const sameAccessory = { ...bedroom, accessoryName: kitchen.sourceName };
  for (const other of [sameName, sameAccessory]) {
    assert.throws(() => model.add([{}], kitchen, [kitchen, other]), /Ambiguous/);
  }
});
test('new platform can start with a single explicit sensor; insecure source needs no unique ID', () => {
  const insecure = { ...kitchen, uniqueId: undefined, source: 'insecure_api' };
  const [block] = model.add([], insecure, [insecure]);
  assert.equal(block.platform, 'TempTile');
  assert.equal(block.name, 'Temperature Tile');
  assert.deepEqual(block.sensors, [{ sourceName: kitchen.sourceName, enabled: true, offsetC: 0 }]);
  assert.throws(() => model.add([{}, {}], kitchen, discovered), /multiple/);
});
test('status shows available calibrated readings, humidity, disabled, and missing sensors', () => {
  const config = { sensors: [{ sourceName: 'Kitchen', offsetC: 1.5 }, { sourceName: 'Bedroom', enabled: false }, { sourceName: 'Missing' }] };
  const [a, b, c] = model.configuredStatus(config, discovered, false);
  assert.deepEqual([a.status, a.temperatureC, a.humidity], ['Available', 21.5, 55]);
  assert.equal(b.status, 'Disabled');
  assert.equal(c.status, 'Not reporting');
  assert.equal(model.configuredStatus(config, [], true)[0].status, 'Connection unavailable');
});
test('status flags ambiguous / duplicate existing selectors without changing them', () => {
  const config = { sensors: [{ sourceName: 'Kitchen' }, { sourceName: 'Kitchen Temperature' }] };
  assert.equal(model.configuredStatus(config, discovered, false)[1].status, 'Duplicate configuration');
  assert.equal(model.configuredStatus(config, [kitchen, { ...bedroom, accessoryName: 'Kitchen' }], false)[0].status, 'Multiple matches');
});
test('picker matching remains in sync with the existing platform implementation', () => {
  for (const entry of [
    { sourceName: 'kitchen' }, { sourceName: 'KITCHEN TEMPERATURE' },
    { sourceName: 'Old name', uniqueId: 'a' }, { sourceName: 'Kitchen', uniqueId: 'old' },
    { sourceName: 'Other' }, { sourceName: '' },
  ]) {
    for (const sensor of discovered) {
      const actual = TempTilePlatform.prototype.findOverride.call({ options: { sensors: [entry] } }, sensor);
      assert.equal(model.matches(entry, sensor), Boolean(actual));
    }
  }
});
