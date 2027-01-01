const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PlatformAccessory, hap } = require('./homebridge-fixture.cjs');
const { TempTileAccessory } = require('../dist/sensorTileAccessory');
const { PLUGIN_VERSION, HAP_FIRMWARE_VERSION } = require('../dist/settings');
const { Service, Characteristic, uuid } = hap;

function setup(includeHumidity = true, options = {}) {
  const accessory = new PlatformAccessory('Kitchen', uuid.generate('temptile:existing-kitchen'));
  accessory.context = {
    sourceId: 'sensor-a', uniqueId: 'sensor-a', sourceName: 'Kitchen',
    displayName: 'Kitchen', offsetC: 0, lastTempC: 21.4, lastHumidity: 55, lastUpdatedAt: Date.now()
  };
  const platform = {
    Service, Characteristic, api: { hap }, log: { info() {} },
    options: { temperatureUnit: 'C', includeHumidity, allowDecimalTargetStep: true, markOfflineOnStale: true, ...options }
  };
  const originalUuid = accessory.UUID;
  const handler = new TempTileAccessory(platform, accessory);
  const service = accessory.getService(Service.Thermostat);
  assert.equal(accessory.UUID, originalUuid);
  assert.equal(accessory.getService(Service.HeaterCooler), undefined);
  return { accessory, handler, service };
}
function approx(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, `Expected ${expected}, got ${actual}`);
}

test('thermostat is primary and temperature and humidity update together', () => {
  const { accessory, service, handler } = setup();
  assert.equal(service.isPrimaryService, true);
  approx(service.getCharacteristic(Characteristic.CurrentTemperature).value, 21.4);
  handler.applyReading(23.2, 58);
  approx(service.getCharacteristic(Characteristic.CurrentTemperature).value, 23.2);
  assert.equal(service.getCharacteristic(Characteristic.CurrentRelativeHumidity).value, 58);
  assert.equal(accessory.getService(Service.HumiditySensor), undefined);
});

test('legacy Heater-Cooler option cannot cause a different tile type', () => {
  const { service } = setup(true, { tileServiceType: 'HeaterCooler' });
  assert.equal(service.isPrimaryService, true);
  approx(service.getCharacteristic(Characteristic.CurrentTemperature).value, 21.4);
});

test('temperature still works with humidity disabled', () => {
  const { accessory, service } = setup(false);
  assert.equal(service.isPrimaryService, true);
  approx(service.getCharacteristic(Characteristic.CurrentTemperature).value, 21.4);
  assert.equal(service.testCharacteristic(Characteristic.CurrentRelativeHumidity), false);
  assert.equal(accessory.getService(Service.HumiditySensor), undefined);
});

test('HomeKit can read all required thermostat controls without a communication error', async () => {
  const { service } = setup();
  approx(await service.getCharacteristic(Characteristic.CurrentTemperature).handleGetRequest(), 21.4);
  approx(await service.getCharacteristic(Characteristic.TargetTemperature).handleGetRequest(), 21.4);
  assert.equal(await service.getCharacteristic(Characteristic.CurrentHeatingCoolingState).handleGetRequest(), Characteristic.CurrentHeatingCoolingState.OFF);
  assert.equal(await service.getCharacteristic(Characteristic.TargetHeatingCoolingState).handleGetRequest(), Characteristic.TargetHeatingCoolingState.OFF);
  assert.equal(await service.getCharacteristic(Characteristic.TemperatureDisplayUnits).handleGetRequest(), Characteristic.TemperatureDisplayUnits.CELSIUS);
  assert.equal(await service.getCharacteristic(Characteristic.CurrentRelativeHumidity).handleGetRequest(), 55);
});

test('Fahrenheit display works and old fixed targets are ignored', async () => {
  const { service, handler } = setup(true, { temperatureUnit: 'F', lockBehavior: 'fixed', fixedTargetTempC: 18.5 });
  handler.applyReading(23.2, 58);
  approx(await service.getCharacteristic(Characteristic.CurrentTemperature).handleGetRequest(), 23.2);
  approx(await service.getCharacteristic(Characteristic.TargetTemperature).handleGetRequest(), 23.2);
  assert.equal(await service.getCharacteristic(Characteristic.TemperatureDisplayUnits).handleGetRequest(), Characteristic.TemperatureDisplayUnits.FAHRENHEIT);
});

test('HomeKit target temperature writes snap back to the read-only reading', async () => {
  const { service } = setup();
  const target = service.getCharacteristic(Characteristic.TargetTemperature);
  await target.handleSetRequest(25);
  await new Promise(resolve => setTimeout(resolve, 200));
  approx(await target.handleGetRequest(), 21.4);
});

test('HomeKit firmware revision is numeric, not a beta label', () => {
  const { accessory } = setup();
  assert.match(HAP_FIRMWARE_VERSION, /^\d+\.\d+\.\d+$/);
  assert.equal(HAP_FIRMWARE_VERSION, PLUGIN_VERSION.split(/[+-]/)[0]);
  assert.equal(accessory.getService(Service.AccessoryInformation).getCharacteristic(Characteristic.FirmwareRevision).value, HAP_FIRMWARE_VERSION);
});

test('target snap back uses the newest sensor reading if a poll arrives during a write', async () => {
  const { service, handler } = setup();
  const target = service.getCharacteristic(Characteristic.TargetTemperature);
  await target.handleSetRequest(25);
  handler.applyReading(22.3, 56);
  await new Promise(resolve => setTimeout(resolve, 200));
  approx(await target.handleGetRequest(), 22.3);
});

test('light appearance requests an enabled idle thermostat and preserves read-only readings', async () => {
  const { accessory, handler, service } = setup();
  accessory.context.tileBackground = 'light';
  handler.applyReading(24.1, 62);
  const target = service.getCharacteristic(Characteristic.TargetHeatingCoolingState);
  assert.deepEqual(target.props.validValues, [Characteristic.TargetHeatingCoolingState.HEAT]);
  assert.equal(await target.handleGetRequest(), Characteristic.TargetHeatingCoolingState.HEAT);
  assert.equal(await service.getCharacteristic(Characteristic.CurrentHeatingCoolingState).handleGetRequest(), Characteristic.CurrentHeatingCoolingState.OFF);
  approx(await service.getCharacteristic(Characteristic.CurrentTemperature).handleGetRequest(), 24.1);
  approx(await service.getCharacteristic(Characteristic.TargetTemperature).handleGetRequest(), 24.1);
  assert.equal(await service.getCharacteristic(Characteristic.CurrentRelativeHumidity).handleGetRequest(), 62);
  await service.getCharacteristic(Characteristic.TargetTemperature).handleSetRequest(30);
  await new Promise(resolve => setTimeout(resolve, 200));
  approx(await service.getCharacteristic(Characteristic.TargetTemperature).handleGetRequest(), 24.1);
  await target.handleSetRequest(Characteristic.TargetHeatingCoolingState.HEAT);
  accessory.context.tileBackground = 'dark';
  handler.applyReading(24.2, 63);
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(await target.handleGetRequest(), Characteristic.TargetHeatingCoolingState.OFF);
  assert.deepEqual(target.props.validValues, [Characteristic.TargetHeatingCoolingState.OFF]);
});
