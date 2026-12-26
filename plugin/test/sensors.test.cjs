const { test } = require('node:test');
const assert = require('node:assert/strict');
const { format } = require('node:util');
const { TempTilePlatform } = require('../dist/platform.js');
const schema = require('../config.schema.json');

const reading = { id: 'a', uniqueId: 'sensor-a', sourceName: 'Kitchen Temp', accessoryName: 'Kitchen', temperatureC: 20, humidity: 55, source: 'ui_api' };
const unwanted = { ...reading, id: 'b', uniqueId: 'sensor-b', sourceName: 'Garage Temp', accessoryName: 'Garage' };

function setup(config) {
  const updates = [], removed = [], readings = [], logs = [];
  const events = new Map();
  const api = {
    hap: { Service: {}, Characteristic: {}, uuid: { generate: key => key } },
    on(event, callback) { events.set(event, callback); },
    updatePlatformAccessories: list => updates.push(...list),
    unregisterPlatformAccessories: (_plugin, _platform, list) => removed.push(...list),
    registerPlatformAccessories: () => assert.fail('Unexpected tile registration'),
    platformAccessory: class { constructor() { assert.fail('Unexpected tile creation'); } }
  };
  const log = Object.fromEntries(['info','warn','error','debug'].map(level => [level, (...args) => logs.push({ level, message: format(...args) })]));
  const platform = new TempTilePlatform(log, config, api);
  platform.client.fetchTemperatureSensors = async () => [reading, unwanted];
  const accessory = { UUID: 'temptile:sensor-a', context: { sourceId: 'a', sourceName: reading.sourceName, uniqueId: reading.uniqueId, lastUpdatedAt: Date.now() } };
  platform.configureAccessory(accessory);
  platform.handlers.set(accessory.UUID, { applyReading: (...args) => readings.push(args) });
  return { platform, accessory, updates, readings, removed, logs, events };
}

test('manual sensor selection preserves UUID, naming, calibration and live readings', async () => {
  const { platform, accessory, updates, readings } = setup({ sensors: [{ sourceName: ' kitchen ', displayName: 'Kitchen', offsetC: 1.5 }], nameSuffix: ' Temp' });
  await platform.syncSensors();
  assert.deepEqual(updates, [accessory]);
  assert.equal(accessory.context.displayName, 'Kitchen');
  assert.deepEqual(readings, [[21.5, 55, false]]);
});

test('legacy auto config cannot add unlisted sensors', async () => {
  const { platform, updates } = setup({ discoveryMode: 'auto', sensors: [{ sourceName: 'Kitchen Temp' }] });
  await platform.syncSensors();
  assert.equal(updates.length, 1);
});

test('an empty manual list never creates or updates tiles', async () => {
  const { platform, updates, readings } = setup({ discoveryMode: 'auto', sensors: [] });
  await platform.syncSensors();
  assert.equal(updates.length, 0);
  assert.equal(readings.length, 0);
});

test('disabled sensor is not mirrored', async () => {
  const { platform, updates } = setup({ sensors: [{ sourceName: 'Kitchen Temp', enabled: false }] });
  await platform.syncSensors();
  assert.equal(updates.length, 0);
});

test('unique ID still selects a renamed source', async () => {
  const { platform, updates } = setup({ sensors: [{ sourceName: 'Old name', uniqueId: 'sensor-a' }] });
  await platform.syncSensors();
  assert.equal(updates.length, 1);
});

test('settings remove automatic discovery without dropping existing connection and tile options', () => {
  const props = schema.schema.properties;
  assert.equal(props.discoveryMode, undefined);
  assert.equal(props.excludePattern, undefined);
  assert.equal(props.tileServiceType, undefined);
  assert.ok(!schema.layout.some(section => section.title === 'Tile appearance'));
  for (const key of ['sensors', 'connectionMode', 'ui', 'insecure', 'pollIntervalSeconds', 'includeHumidity', 'temperatureUnit', 'markOfflineOnStale', 'debugLogging']) {
    assert.ok(props[key], key);
  }
});

test('startup logs configured enabled/disabled sensors and only the actual active tile names', async () => {
  const config = { sensors: [
    { sourceName: 'Kitchen', displayName: 'Kitchen' },
    { sourceName: 'Disabled sensor', enabled: false },
    { sourceName: 'Missing sensor', displayName: 'Bedroom' },
  ], namePrefix: 'House ', nameSuffix: ' Temp' };
  const { platform, events, logs, updates } = setup(config);
  events.get('didFinishLaunching')();
  // Stop the real timer immediately; simulate the first and second polls ourselves.
  events.get('shutdown')();
  assert.ok(logs.some(log => log.message === 'Configured temperature sensors: 2 enabled, 1 disabled.'));
  assert.ok(logs.some(log => log.message === 'Enabled sensors: Kitchen, Bedroom'));
  assert.ok(logs.some(log => log.message === 'Disabled sensors: Disabled sensor'));
  await platform.syncSensors();
  assert.ok(logs.some(log => log.message === 'Startup complete: 1 active temperature tile(s) from 2 readable temperature source(s).'));
  assert.ok(logs.some(log => log.message === 'Active tiles: House Kitchen'));
  assert.ok(logs.some(log => log.level === 'warn' && log.message === 'Enabled sensors not reporting (1): Bedroom'));
  assert.ok(!logs.some(log => log.message.includes('Garage Temp')));
  await platform.syncSensors();
  assert.equal(logs.filter(log => log.message.startsWith('Startup complete:')).length, 1);
  assert.equal(logs.filter(log => log.message.startsWith('Active tiles:')).length, 1);
  assert.equal(updates.length, 2);
});
test('startup failure does not claim offline devices are live and logs the first recovered reading once', async () => {
  const { platform, logs, removed, accessory } = setup({ sensors: [{ sourceName: 'Kitchen Temp' }] });
  platform.client.fetchTemperatureSensors = async () => { throw new Error('Unavailable'); };
  await platform.syncSensors();
  await platform.syncSensors();
  assert.equal(logs.filter(log => log.message.startsWith('Startup live sensor check unavailable')).length, 1);
  assert.equal(logs.filter(log => log.message.startsWith('Startup complete:')).length, 0);
  assert.equal(removed.length, 0);
  assert.equal(platform.cachedAccessories.get(accessory.UUID), accessory);
  platform.client.fetchTemperatureSensors = async () => [reading];
  await platform.syncSensors();
  await platform.syncSensors();
  assert.equal(logs.filter(log => log.message.startsWith('Startup complete:')).length, 1);
  assert.ok(logs.some(log => log.message === 'Active tiles: Kitchen Temp'));
});
test('startup count de-duplicates tile UUIDs, and no devices means zero active tiles', async () => {
  const duplicate = setup({ sensors: [{ sourceName: 'Kitchen Temp' }] });
  duplicate.platform.client.fetchTemperatureSensors = async () => [reading, reading];
  await duplicate.platform.syncSensors();
  assert.ok(duplicate.logs.some(log => log.message === 'Startup complete: 1 active temperature tile(s) from 2 readable temperature source(s).'));
  const empty = setup({ sensors: [] });
  await empty.platform.syncSensors();
  assert.ok(empty.logs.some(log => log.message === 'Startup complete: 0 active temperature tile(s) from 2 readable temperature source(s).'));
  assert.ok(empty.logs.some(log => log.message === 'Active tiles: none'));
});
test('startup names cannot introduce new log lines and existing config is not modified', () => {
  const configuredName = 'Kitchen\nTemp';
  const { platform, events, logs } = setup({ sensors: [{ sourceName: configuredName }] });
  events.get('didFinishLaunching')();
  events.get('shutdown')();
  assert.ok(logs.some(log => log.message === 'Enabled sensors: Kitchen Temp'));
  assert.equal(platform.options.sensors[0].sourceName, configuredName);
});

test('obsolete HeaterCooler setting no longer emits a misleading startup migration message', () => {
  const { events, logs, platform, accessory } = setup({
    tileServiceType: 'HeaterCooler', sensors: [{ sourceName: 'Kitchen Temp' }],
  });
  events.get('didFinishLaunching')();
  events.get('shutdown')();
  assert.ok(logs.some(log => log.message.startsWith('Starting Temperature Tile')));
  assert.ok(!logs.some(log => /Heater-Cooler|Restoring all tiles|Migrated cached/.test(log.message)));
  assert.equal(platform.cachedAccessories.get(accessory.UUID), accessory);
});


test('default polling interval is 120 seconds and explicit existing intervals remain unchanged', () => {
  assert.equal(setup({}).platform.options.pollIntervalSeconds, 120);
  assert.equal(setup({ pollIntervalSeconds: 30 }).platform.options.pollIntervalSeconds, 30);
  assert.equal(setup({ pollIntervalSeconds: 60 }).platform.options.pollIntervalSeconds, 60);
  assert.equal(setup({ pollIntervalSeconds: 5 }).platform.options.pollIntervalSeconds, 5);
  assert.equal(schema.schema.properties.pollIntervalSeconds.default, 120);
});

test('legacy target settings are ignored at runtime without rewriting existing config', () => {
  const config = { lockBehavior: 'fixed', fixedTargetTempC: 18.5, sensors: [{ sourceName: 'Kitchen Temp' }] };
  const saved = structuredClone(config);
  const { platform } = setup(config);
  assert.equal(Object.hasOwn(platform.options, 'lockBehavior'), false);
  assert.equal(Object.hasOwn(platform.options, 'fixedTargetTempC'), false);
  assert.deepEqual(config, saved);
});

test('legacy global suffix is ignored but a manually chosen name ending in Temp is preserved', async () => {
  const config = { nameSuffix: ' Temp', sensors: [{ sourceName: 'Kitchen Temp', displayName: 'Kitchen Temp' }] };
  const { platform, accessory } = setup(config);
  await platform.syncSensors();
  assert.equal(accessory.context.displayName, 'Kitchen Temp');
  assert.equal(Object.hasOwn(platform.options, 'nameSuffix'), false);
  assert.equal(config.nameSuffix, ' Temp', 'saved config is not rewritten');
  const sourceName = setup({ nameSuffix: ' Temp', sensors: [{ sourceName: 'Kitchen Temp' }] });
  await sourceName.platform.syncSensors();
  assert.equal(sourceName.accessory.context.displayName, 'Kitchen Temp', 'original source name is not truncated or duplicated');
});

test('empty fresh platform remains idle without creating a background poll', () => {
  const { platform, events, logs } = setup({ sensors: [] });
  platform.cachedAccessories.clear();
  platform.handlers.clear();
  events.get('didFinishLaunching')();
  assert.equal(platform.startupTimer, undefined);
  assert.equal(platform.pollTimer, undefined);
  assert.ok(logs.some(log => log.message.startsWith('Startup complete: 0 active')));
  events.get('shutdown')();
});

test('invalid entries and non-string optional display names cannot break valid existing tiles', async () => {
  const { platform, accessory, readings, events } = setup({
    sensors: [null, false, 'invalid', { sourceName: 'Kitchen Temp', displayName: 123 }],
  });
  assert.equal(platform.options.sensors.length, 1);
  events.get('didFinishLaunching')();
  events.get('shutdown')();
  await platform.syncSensors();
  assert.equal(accessory.context.displayName, 'Kitchen Temp');
  assert.deepEqual(readings, [[20, 55, false]]);
});

test('Homebridge accessory errors are caught; the same cached tile is retried next poll', async () => {
  const { platform, accessory, logs, removed, updates } = setup({ sensors: [{ sourceName: 'Kitchen Temp' }] });
  const previous = platform.api.updatePlatformAccessories;
  platform.api.updatePlatformAccessories = () => { throw new Error('temporary accessory failure'); };
  await assert.doesNotReject(() => platform.syncSensors());
  assert.equal(platform.syncInProgress, false);
  assert.equal(platform.cachedAccessories.get(accessory.UUID), accessory);
  assert.equal(removed.length, 0);
  assert.ok(logs.some(log => log.level === 'error' && log.message.includes('will retry on the next poll')));
  platform.api.updatePlatformAccessories = previous;
  await platform.syncSensors();
  assert.deepEqual(updates, [accessory]);
});

test('empty startup responses retain cached tiles and a later reading completes startup once', async () => {
  const { platform, accessory, logs, updates, removed } = setup({ sensors: [{ sourceName: 'Kitchen Temp' }] });
  const timestamp = accessory.context.lastUpdatedAt;
  const captured = [];
  platform.history = { capture: async rows => captured.push(rows) };
  platform.client.fetchTemperatureSensors = async () => [];
  await platform.syncSensors();
  assert.equal(platform.cachedAccessories.get(accessory.UUID), accessory);
  assert.equal(accessory.context.lastUpdatedAt, timestamp);
  assert.equal(removed.length, 0);
  assert.equal(updates.length, 0);
  assert.deepEqual(captured, [[]]);
  assert.ok(!logs.some(log => log.message.startsWith('Startup complete:')));
  platform.client.fetchTemperatureSensors = async () => [reading];
  await platform.syncSensors();
  await platform.syncSensors();
  assert.deepEqual(updates, [accessory, accessory]);
  assert.equal(logs.filter(log => log.message.startsWith('Startup complete:')).length, 1);
  assert.equal(captured[1][0].temperatureC, 20);
});

test('startup retries three times then returns to the saved interval; full-restart hint logs once', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { platform, events, logs, accessory, removed } = setup({ sensors: [{ sourceName: 'Kitchen Temp' }], pollIntervalSeconds: 120 });
  let calls = 0;
  platform.client.fetchTemperatureSensors = async () => { calls++; return []; };
  const advance = async ms => {
    t.mock.timers.tick(ms);
    await new Promise(resolve => setImmediate(resolve));
  };
  events.get('didFinishLaunching')();
  await advance(3000);
  assert.equal(calls, 1);
  for (let i = 0; i < 3; i++) await advance(10000);
  assert.equal(calls, 4);
  assert.equal(logs.filter(log => log.message.includes('restart the entire Homebridge service')).length, 1);
  assert.equal(removed.length, 0);
  assert.equal(platform.cachedAccessories.get(accessory.UUID), accessory);
  await advance(119999);
  assert.equal(calls, 4);
  await advance(1);
  assert.equal(calls, 5);
  assert.equal(logs.filter(log => log.message.includes('restart the entire Homebridge service')).length, 1);
  events.get('shutdown')();
  await advance(240000);
  assert.equal(calls, 5);
});

test('startup recovery stops fast retries on success and cancels pending retry on shutdown', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { platform, events, logs, updates } = setup({ sensors: [{ sourceName: 'Kitchen Temp' }] });
  let calls = 0;
  platform.client.fetchTemperatureSensors = async () => ++calls === 1 ? [] : [reading];
  const advance = async ms => {
    t.mock.timers.tick(ms);
    await new Promise(resolve => setImmediate(resolve));
  };
  events.get('didFinishLaunching')();
  await advance(3000);
  await advance(10000);
  assert.equal(calls, 2);
  assert.equal(updates.length, 1);
  assert.ok(logs.some(log => log.message.startsWith('Startup complete: 1 active')));
  await advance(10000);
  assert.equal(calls, 2);
  events.get('shutdown')();
  await advance(240000);
  assert.equal(calls, 2);
  const retry = setup({ sensors: [{ sourceName: 'Kitchen Temp' }] });
  retry.platform.client.fetchTemperatureSensors = async () => { calls++; return []; };
  retry.events.get('didFinishLaunching')();
  await advance(3000);
  assert.equal(calls, 3);
  retry.events.get('shutdown')();
  await advance(10000);
  assert.equal(calls, 3);
});

test('shutdown while startup poll is in flight does not schedule another poll', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { platform, events } = setup({ sensors: [{ sourceName: 'Kitchen Temp' }] });
  let finish, calls = 0;
  platform.client.fetchTemperatureSensors = async () => { calls++; return new Promise(resolve => { finish = resolve; }); };
  events.get('didFinishLaunching')();
  t.mock.timers.tick(3000);
  assert.equal(calls, 1);
  events.get('shutdown')();
  finish([]);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(240000);
  assert.equal(calls, 1);
  assert.equal(platform.startupTimer, undefined);
  assert.equal(platform.pollTimer, undefined);
});
