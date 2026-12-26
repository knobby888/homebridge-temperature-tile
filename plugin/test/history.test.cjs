const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { HistoryRecorder, readHistory, HISTORY_INTERVAL } = require('../dist/history');
const { TempTilePlatform } = require('../dist/platform');
const { PlatformAccessory, hap } = require('./homebridge-fixture.cjs');

const now = Date.UTC(2026, 11, 20, 12), day = 86_400_000;
const config = { historyEnabled: true, connectionMode: 'ui_api', ui: { host: 'pi.local', password: 'secret' },
  sensors: [{ sourceName: 'Kitchen', uniqueId: 'sensor-a' }, { sourceName: 'Bedroom' }] };
const kitchen = { uniqueId: 'sensor-a', sourceName: 'Kitchen', displayName: 'Kitchen tile', temperatureC: 21.42, humidity: 45 };
const bedroom = { sourceName: 'Bedroom', displayName: 'Bedroom', temperatureC: 18 };
const journal = dir => path.join(dir, 'temperature-tile-history-v1');
const fixture = async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tt-history-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
};
const recorder = (dir, overrides = {}) => new HistoryRecorder(dir, { ...config, ...overrides }, () => assert.fail('unexpected history failure'));

test('one live record per five-minute bucket survives a new recorder after restart', async t => {
  const dir = await fixture(t);
  const a = recorder(dir);
  await a.capture([kitchen, bedroom], now);
  await a.capture([{ ...kitchen, temperatureC: 30 }], now + 60_000);
  const b = recorder(dir);
  await b.capture([{ ...kitchen, temperatureC: 40 }], now + 120_000);
  await b.capture([{ ...kitchen, temperatureC: 22.5 }], now + HISTORY_INTERVAL);
  const overview = await readHistory(dir, config, 24, '', now + 2 * HISTORY_INTERVAL);
  assert.equal(overview.sensors.length, 2);
  const key = overview.sensors.find(s => s.label === 'Kitchen tile').key;
  const result = await readHistory(dir, config, 24, key, now + 2 * HISTORY_INTERVAL);
  assert.equal(result.selectedKey, key);
  assert.deepEqual(result.points.map(p => [p.temperatureC, p.humidity]), [[21.42, 45], [22.5, 45]]);
  const raw = await fs.readFile(path.join(journal(dir), '2026-12-20.jsonl'), 'utf8');
  assert.doesNotMatch(raw, /secret|pi\.local|password/);
});

test('disabled history does not read saved data, alternate endpoints cannot mix, selection and rename use saved config', async t => {
  const dir = await fixture(t);
  await recorder(dir).capture([kitchen, bedroom], now);
  const disabled = await readHistory(dir, { ...config, historyEnabled: false }, 24, '', now + 1000);
  assert.deepEqual(disabled.points, []);
  assert.equal(disabled.enabled, false);
  const other = await readHistory(dir, { ...config, ui: { host: 'another.local' } }, 24, '', now + 1000);
  assert.deepEqual(other.sensors, []);
  const filtered = await readHistory(dir, { ...config, ui: { ...config.ui, password: 'new' },
    sensors: [{ sourceName: 'Old name', uniqueId: 'sensor-a', displayName: 'Renamed' }] }, 24, '', now + 1000);
  assert.equal(filtered.sensors.length, 1);
  assert.equal(filtered.sensors[0].label, 'Renamed');
  assert.equal(filtered.points[0].temperatureC, 21.42);
  const deselected = await readHistory(dir, { ...config, sensors: [{ sourceName: 'Kitchen', enabled: false }] }, 24, '', now + 1000);
  assert.equal(deselected.sensors.length, 0);
});

test('24-hour, 7-day and 30-day windows retain gaps and prune expired daily files', async t => {
  const dir = await fixture(t);
  const a = recorder(dir);
  await a.capture([kitchen], now - 31 * day);
  await a.capture([kitchen], now - 29 * day);
  await a.capture([kitchen], now - 3 * day);
  await a.capture([], now - 2 * day); // outage
  await a.capture([{ ...kitchen, humidity: undefined }], now);
  const end = now + 1000;
  assert.equal((await readHistory(dir, config, 24, '', end)).points.length, 1);
  assert.equal((await readHistory(dir, config, 168, '', end)).points.length, 2);
  const month = await readHistory(dir, config, 720, '', end);
  assert.equal(month.points.length, 3);
  assert.equal(month.points[2].humidity, undefined);
  assert.equal(month.points[2].at, now);
  assert.equal((await fs.readdir(journal(dir))).length, 3);
});

test('partial writes and malformed lines do not prevent later readings', async t => {
  const dir = await fixture(t);
  await recorder(dir).capture([kitchen], now);
  await fs.appendFile(path.join(journal(dir), '2026-12-20.jsonl'), '{"at":');
  const b = recorder(dir);
  await b.capture([{ ...kitchen, humidity: 120 }], now + HISTORY_INTERVAL);
  const result = await readHistory(dir, config, 24, '', now + 2 * HISTORY_INTERVAL);
  assert.equal(result.points.length, 2);
  assert.equal(result.points[1].humidity, undefined);
});

test('missing readings never create a history file or zero values', async t => {
  const dir = await fixture(t);
  const a = recorder(dir);
  await a.capture([], now);
  await a.capture([{ ...kitchen, temperatureC: NaN }], now);
  assert.deepEqual(await fs.readdir(dir), []);
  assert.deepEqual((await readHistory(dir, config, 24, '', now)).points, []);
});

test('storage failure does not reject capture and logs only once until recovery', async t => {
  const dir = await fixture(t);
  let warnings = 0;
  const invalid = path.join(dir, 'not-a-directory');
  await fs.writeFile(invalid, 'x');
  const a = new HistoryRecorder(invalid, config, () => warnings++);
  await a.capture([kitchen], now);
  await a.capture([kitchen], now + HISTORY_INTERVAL);
  assert.equal(warnings, 1);
});

function platform(dir, enabled) {
  const registered = [], updated = [], removed = [], logs = [];
  const log = Object.fromEntries(['info', 'warn', 'error', 'debug'].map(level => [level, (...args) => logs.push([level, ...args])]));
  const instance = new TempTilePlatform(log, {
    ...config, platform: 'TempTile', name: 'Temperature Tile', historyEnabled: enabled,
    sensors: [{ sourceName: 'Kitchen', offsetC: 1.25 }, { sourceName: 'Bedroom', enabled: false }], includeHumidity: true,
  }, { hap, user: { storagePath: () => dir }, on() {}, platformAccessory: PlatformAccessory,
    registerPlatformAccessories(_p, _n, a) { registered.push(...a); },
    updatePlatformAccessories(a) { updated.push(...a); },
    unregisterPlatformAccessories(_p, _n, a) { removed.push(...a); } });
  return { instance, registered, removed, updated, logs };
}

test('recording is opt-in, collects only calibrated selected readings and does not change accessory identities or poll count', async t => {
  const dir = await fixture(t);
  const off = platform(dir, undefined);
  assert.equal(off.instance.history, undefined);
  const on = platform(dir, true), captured = [];
  on.instance.history.capture = async readings => { captured.push(readings); };
  let polls = 0;
  on.instance.client.fetchTemperatureSensors = async () => {
    polls++;
    return [{ ...kitchen, id: 'sensor-a', source: 'ui_api' }, { ...bedroom, id: 'b', source: 'ui_api' }];
  };
  await on.instance.syncSensors();
  const original = on.registered[0];
  await on.instance.syncSensors();
  assert.equal(polls, 2);
  assert.equal(on.registered.length, 1);
  assert.equal(on.removed.length, 0);
  assert.equal(on.updated[0], original);
  assert.ok(original.getService(hap.Service.Thermostat));
  assert.equal(captured[0].length, 1);
  assert.ok(Math.abs(captured[0][0].temperatureC - 22.67) < 1e-9);
  assert.equal(captured[0][0].humidity, 45);
  on.instance.client.fetchTemperatureSensors = async () => { throw Error('offline'); };
  await on.instance.syncSensors();
  assert.deepEqual(captured.at(-1), []);
  assert.equal(on.removed.length, 0);
});
