const { test } = require('node:test');
const assert = require('node:assert/strict');
const { format } = require('node:util');
const { PlatformAccessory, hap } = require('./homebridge-fixture.cjs');
const { TempTilePlatform } = require('../dist/platform');

const { Characteristic, Service } = hap;
const sensor = {
  id: 'a', uniqueId: 'sensor-a', sourceName: 'Kitchen Temp',
  accessoryName: 'Kitchen', temperatureC: 21.4, humidity: 55, source: 'ui_api'
};
const selection = [{ sourceName: 'Kitchen', displayName: 'Kitchen', enabled: true }];

function platform(mode, sensors = selection, includeHumidity = true, legacyOptions = {}) {
  const registered = [], removed = [], updated = [], logs = [];
  const api = {
    hap, on() {}, platformAccessory: PlatformAccessory,
    registerPlatformAccessories(plugin, name, accessories) {
      for (const a of accessories) {
        a._associatedPlugin = plugin;
        a._associatedPlatform = name;
        registered.push(a);
      }
    },
    unregisterPlatformAccessories(_plugin, _name, accessories) { removed.push(...accessories); },
    updatePlatformAccessories(accessories) { updated.push(...accessories); },
  };
  const log = Object.fromEntries(['info','warn','debug','error'].map(level => [level, (...args) => logs.push({ level, message: format(...args) })]));
  const instance = new TempTilePlatform(log, {
    name: 'TempTile', platform: 'TempTile', tileServiceType: mode,
    includeHumidity, markOfflineOnStale: true, sensors, ...legacyOptions,
  }, api);
  instance.client.fetchTemperatureSensors = async () => [sensor];
  return { instance, registered, removed, updated, logs };
}
function restore(accessory) {
  // Match Homebridge's on-disk cached platform accessory round trip.
  return PlatformAccessory.deserialize(JSON.parse(JSON.stringify(PlatformAccessory.serialize(accessory))));
}
function approx(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `Expected ${expected}, got ${actual}`);
}

// Create a realistic cached accessory from an older Heater-Cooler release without
// relying on that now-removed production mode to generate it.
async function legacyHeaterCooler() {
  const old = platform('Thermostat');
  await old.instance.syncSensors();
  const accessory = old.registered[0];
  const thermostat = accessory.getService(Service.Thermostat);
  const heater = accessory.addService(Service.HeaterCooler, accessory.context.displayName);
  heater.updateCharacteristic(Characteristic.CurrentTemperature, accessory.context.lastTempC);
  heater.updateCharacteristic(Characteristic.Active, Characteristic.Active.INACTIVE);
  heater.setPrimaryService(true);
  accessory.removeService(thermostat);
  accessory.addService(Service.HumiditySensor, 'Kitchen Humidity')
    .updateCharacteristic(Characteristic.CurrentRelativeHumidity, accessory.context.lastHumidity);
  return accessory;
}

test('even a legacy Heater-Cooler config creates only a Thermostat', async () => {
  const next = platform('HeaterCooler');
  await next.instance.syncSensors();
  const accessory = next.registered[0];
  assert.ok(accessory.getService(Service.Thermostat).isPrimaryService);
  assert.equal(accessory.getService(Service.HeaterCooler), undefined);
});

for (const legacyConfig of ['Thermostat', 'HeaterCooler']) {
  test(`cached Heater-Cooler migrates before the first poll with old ${legacyConfig} config`, async () => {
    const saved = await legacyHeaterCooler();
    const previousTime = Date.now() - 60_000;
    saved.context.lastUpdatedAt = previousTime;
    const accessory = restore(saved);
    const next = platform(legacyConfig);

    let pollCalls = 0;
    next.instance.client.fetchTemperatureSensors = async () => {
      pollCalls++;
      return [{ ...sensor, temperatureC: 23.2, humidity: 58 }];
    };
    next.instance.configureAccessory(accessory);
    assert.equal(pollCalls, 0, 'Migration must happen before any network poll');
    assert.equal(accessory.UUID, saved.UUID);
    assert.equal(accessory.context.lastUpdatedAt, previousTime);
    assert.equal(accessory.getService(Service.HeaterCooler), undefined);
    assert.equal(accessory.getService(Service.HumiditySensor), undefined);
    const tile = accessory.getService(Service.Thermostat);
    assert.ok(tile, 'Thermostat exists before bridge publication');
    assert.equal(tile.isPrimaryService, true);
    approx(await tile.getCharacteristic(Characteristic.CurrentTemperature).handleGetRequest(), 21.4);
    approx(await tile.getCharacteristic(Characteristic.TargetTemperature).handleGetRequest(), 21.4);
    assert.equal(tile.getCharacteristic(Characteristic.CurrentRelativeHumidity).value, 55);
    assert.equal(next.registered.length, 0);
    assert.equal(next.removed.length, 0);
    const handler = next.instance.handlers.get(accessory.UUID);
    assert.ok(handler);
    await next.instance.syncSensors();
    assert.equal(next.instance.handlers.get(accessory.UUID), handler);
    assert.equal(accessory.getService(Service.Thermostat), tile);
    assert.equal(next.registered.length, 0);
    assert.equal(next.removed.length, 0);
    assert.deepEqual(next.updated, [accessory]);
    approx(await tile.getCharacteristic(Characteristic.CurrentTemperature).handleGetRequest(), 23.2);
    assert.equal(tile.getCharacteristic(Characteristic.CurrentRelativeHumidity).value, 58);
    assert.ok(accessory.context.lastUpdatedAt > previousTime);
  });
}

test('same-mode cached accessory keeps its temperature service and drops obsolete humidity when disabled', async () => {
  const old = platform('Thermostat');
  await old.instance.syncSensors();
  const accessory = restore(old.registered[0]);
  const original = accessory.getService(Service.Thermostat);
  const next = platform('HeaterCooler', selection, false);
  next.instance.configureAccessory(accessory);
  assert.equal(accessory.getService(Service.Thermostat), original);
  assert.equal(original.isPrimaryService, true);
  assert.equal(original.testCharacteristic(Characteristic.CurrentRelativeHumidity), false);
  assert.equal(accessory.getService(Service.HumiditySensor), undefined);
  await next.instance.syncSensors();
  assert.equal(accessory.getService(Service.HumiditySensor), undefined);
  assert.equal(next.registered.length, 0);
  assert.equal(next.removed.length, 0);
});

test('a selected but offline cached sensor stays registered and keeps last reading timestamp', async () => {
  const old = platform('Thermostat');
  await old.instance.syncSensors();
  const accessory = restore(old.registered[0]);
  const previousTime = Date.now() - 30_000;
  accessory.context.lastUpdatedAt = previousTime;
  const next = platform('HeaterCooler');
  next.instance.configureAccessory(accessory);
  next.instance.client.fetchTemperatureSensors = async () => [];
  await next.instance.syncSensors();
  assert.equal(next.removed.length, 0);
  assert.equal(accessory.context.lastUpdatedAt, previousTime);
  assert.equal(accessory.getService(Service.Thermostat).isPrimaryService, true);
});

test('a restored but deselected sensor is removed on a successful poll', async () => {
  const old = platform('Thermostat');
  await old.instance.syncSensors();
  const accessory = restore(old.registered[0]);
  const next = platform('HeaterCooler', []);
  next.instance.configureAccessory(accessory);
  await next.instance.syncSensors();
  assert.deepEqual(next.removed, [accessory]);
  assert.equal(next.registered.length, 0);
});

test('a legacy cached alias is not removed just because the source is temporarily unavailable', async () => {
  const old = platform('Thermostat');
  await old.instance.syncSensors();
  const accessory = restore(old.registered[0]);
  delete accessory.context.accessoryName;
  const next = platform('HeaterCooler');
  next.instance.configureAccessory(accessory);
  next.instance.client.fetchTemperatureSensors = async () => [];
  await next.instance.syncSensors();
  assert.equal(next.removed.length, 0);
  next.instance.client.fetchTemperatureSensors = async () => [sensor];
  await next.instance.syncSensors();
  assert.equal(accessory.context.accessoryName, 'Kitchen');
  assert.deepEqual(next.updated, [accessory]);
});

test('migration log appears only when a cached Heater-Cooler service is actually removed', async () => {
  const legacy = restore(await legacyHeaterCooler());
  const next = platform('HeaterCooler');
  const id = legacy.UUID;
  next.instance.configureAccessory(legacy);
  assert.equal(legacy.UUID, id);
  assert.equal(legacy.getService(Service.HeaterCooler), undefined);
  assert.ok(legacy.getService(Service.Thermostat).isPrimaryService);
  assert.deepEqual(next.logs.filter(log => log.message.startsWith('Migrated cached')), [
    { level: 'info', message: 'Migrated cached Heater-Cooler tile to read-only Thermostat: Kitchen' },
  ]);
  await next.instance.syncSensors();
  assert.equal(next.logs.filter(log => log.message.startsWith('Migrated cached')).length, 1);
  const restart = platform('HeaterCooler');
  const cached = restore(legacy);
  restart.instance.configureAccessory(cached);
  await restart.instance.syncSensors();
  assert.equal(cached.UUID, id);
  assert.ok(cached.getService(Service.Thermostat).isPrimaryService);
  assert.equal(restart.logs.filter(log => log.message.startsWith('Migrated cached')).length, 0);
  assert.equal(restart.registered.length, 0);
  assert.equal(restart.removed.length, 0);
});

test('newly registered accessories belong to the renamed npm package', async () => {
  const trial = platform('Thermostat');
  await trial.instance.syncSensors();
  assert.equal(trial.registered.length, 1);
  assert.equal(trial.registered[0]._associatedPlugin, 'homebridge-temperature-tile');
  assert.equal(trial.registered[0]._associatedPlatform, 'TempTile');
  assert.equal(trial.registered[0].getService(Service.Thermostat).isPrimaryService, true);
});

test('cached fixed-setpoint thermostat switches to mirror without replacing its service or UUID', async () => {
  const old = platform('Thermostat');
  await old.instance.syncSensors();
  const saved = old.registered[0];
  // Reproduce the cached value from the removed fixed-target mode.
  saved.getService(Service.Thermostat).updateCharacteristic(Characteristic.TargetTemperature, 18.5);
  const accessory = restore(saved);
  const thermostat = accessory.getService(Service.Thermostat);
  const timestamp = accessory.context.lastUpdatedAt;
  const next = platform('Thermostat', selection, true, { lockBehavior: 'fixed', fixedTargetTempC: 18.5 });
  next.instance.configureAccessory(accessory);
  assert.equal(accessory.UUID, saved.UUID);
  assert.equal(accessory.context.lastUpdatedAt, timestamp);
  assert.equal(accessory.getService(Service.Thermostat), thermostat);
  approx(await thermostat.getCharacteristic(Characteristic.TargetTemperature).handleGetRequest(), 21.4);
  next.instance.client.fetchTemperatureSensors = async () => [{ ...sensor, temperatureC: 23.2 }];
  await next.instance.syncSensors();
  approx(await thermostat.getCharacteristic(Characteristic.TargetTemperature).handleGetRequest(), 23.2);
  assert.equal(next.registered.length, 0);
  assert.equal(next.removed.length, 0);
  assert.equal(accessory.getService(Service.Thermostat), thermostat);
});

test('a new tile ignores a saved automatic suffix and preserves a genuine Temp name', async () => {
  const next = platform('Thermostat', [{ sourceName: 'Kitchen', displayName: 'Kitchen Temp' }], true, { nameSuffix: ' Temp' });
  await next.instance.syncSensors();
  const accessory = next.registered[0];
  const tile = accessory.getService(Service.Thermostat);
  assert.equal(accessory.displayName, 'Kitchen Temp');
  assert.equal(accessory.context.displayName, 'Kitchen Temp');
  assert.equal(tile.getCharacteristic(Characteristic.Name).value, 'Kitchen Temp');
  assert.equal(accessory.getService(Service.AccessoryInformation).getCharacteristic(Characteristic.Name).value, 'Kitchen Temp');
});
test('a cached automatically suffixed name is corrected in place, including after cache serialization', async () => {
  // Generate a legacy cached name using an explicit name, then restore with the
  // actual saved sensor alias and obsolete suffix, as on a real upgrade.
  const old = platform('Thermostat', [{ sourceName: 'Kitchen', displayName: 'Kitchen Temp' }]);
  await old.instance.syncSensors();
  const accessory = restore(old.registered[0]);
  const service = accessory.getService(Service.Thermostat);
  const timestamp = accessory.context.lastUpdatedAt;
  const next = platform('Thermostat', selection, true, { nameSuffix: ' Temp' });
  next.instance.configureAccessory(accessory);
  assert.equal(accessory.UUID, old.registered[0].UUID);
  assert.equal(accessory.getService(Service.Thermostat), service);
  assert.equal(accessory.context.lastUpdatedAt, timestamp);
  assert.equal(accessory.displayName, 'Kitchen');
  assert.equal(accessory.context.displayName, 'Kitchen');
  assert.equal(service.getCharacteristic(Characteristic.Name).value, 'Kitchen');
  assert.equal(accessory.getService(Service.AccessoryInformation).getCharacteristic(Characteristic.Name).value, 'Kitchen');
  assert.equal(restore(accessory).displayName, 'Kitchen');
  await next.instance.syncSensors();
  assert.equal(next.registered.length, 0);
  assert.equal(next.removed.length, 0);
  assert.equal(accessory.getService(Service.Thermostat), service);
  approx(service.getCharacteristic(Characteristic.CurrentTemperature).value, 21.4);
  assert.equal(service.getCharacteristic(Characteristic.CurrentRelativeHumidity).value, 55);
});

test('failed registration is retried without keeping a phantom accessory', async () => {
  const next = platform('Thermostat');
  const register = next.instance.api.registerPlatformAccessories;
  next.instance.api.registerPlatformAccessories = () => { throw new Error('temporary registration failure'); };
  await assert.doesNotReject(() => next.instance.syncSensors());
  assert.equal(next.instance.cachedAccessories.size, 0);
  assert.equal(next.instance.handlers.size, 0);
  next.instance.api.registerPlatformAccessories = register;
  await next.instance.syncSensors();
  assert.equal(next.registered.length, 1);
  assert.equal(next.instance.cachedAccessories.size, 1);
  assert.equal(next.instance.handlers.size, 1);
  assert.ok(next.registered[0].getService(Service.Thermostat));
});

test('switching tile background across restarts preserves cached UUID, thermostat and readings', async () => {
  const old = platform('Thermostat');
  await old.instance.syncSensors();
  const cached = restore(old.registered[0]);
  const service = cached.getService(Service.Thermostat);
  const uuid = cached.UUID, timestamp = cached.context.lastUpdatedAt;
  const light = platform('Thermostat', [{ ...selection[0], tileBackground: 'light' }]);
  light.instance.configureAccessory(cached);
  assert.equal(cached.UUID, uuid);
  assert.equal(cached.getService(Service.Thermostat), service);
  assert.equal(cached.context.lastUpdatedAt, timestamp);
  assert.equal(service.getCharacteristic(Characteristic.TargetHeatingCoolingState).value, Characteristic.TargetHeatingCoolingState.HEAT);
  assert.equal(service.getCharacteristic(Characteristic.CurrentHeatingCoolingState).value, Characteristic.CurrentHeatingCoolingState.OFF);
  await light.instance.syncSensors();
  assert.deepEqual(light.updated, [cached]);
  assert.equal(light.registered.length, 0);
  assert.equal(light.removed.length, 0);
  const restored = restore(cached);
  const darkService = restored.getService(Service.Thermostat);
  const dark = platform('Thermostat', selection);
  dark.instance.configureAccessory(restored);
  assert.equal(restored.UUID, uuid);
  assert.equal(restored.getService(Service.Thermostat), darkService);
  assert.equal(darkService.getCharacteristic(Characteristic.TargetHeatingCoolingState).value, Characteristic.TargetHeatingCoolingState.OFF);
  approx(darkService.getCharacteristic(Characteristic.CurrentTemperature).value, 21.4);
  assert.equal(darkService.getCharacteristic(Characteristic.CurrentRelativeHumidity).value, 55);
});

test('new light tile and default dark tile use only the thermostat service', async () => {
  for (const [tileBackground, expected] of [['light', Characteristic.TargetHeatingCoolingState.HEAT], [undefined, Characteristic.TargetHeatingCoolingState.OFF], ['invalid', Characteristic.TargetHeatingCoolingState.OFF]]) {
    const next = platform('Thermostat', [{ ...selection[0], tileBackground }]);
    await next.instance.syncSensors();
    const accessory = next.registered[0];
    const service = accessory.getService(Service.Thermostat);
    assert.equal(service.getCharacteristic(Characteristic.TargetHeatingCoolingState).value, expected);
    assert.equal(accessory.getService(Service.HeaterCooler), undefined);
    assert.equal(service.isPrimaryService, true);
  }
});
