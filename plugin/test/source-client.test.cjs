const { test } = require('node:test');
const assert = require('node:assert/strict');
const { HomebridgeSourceClient } = require('../dist/homebridgeClient');
const { MANUFACTURER_TAG } = require('../dist/settings');

const log = { info() {}, warn() {}, error() {}, debug() {} };
const info = { Name: 'Example Room', 'Serial Number': 'example-sensor', Manufacturer: 'Example Manufacturer' };
const services = [
  { uniqueId: 'example-temp', type: 'TemperatureSensor', serviceName: 'Example Temperature', accessoryInformation: info, values: { CurrentTemperature: 21.5 } },
  { type: 'HumiditySensor', accessoryInformation: info, values: { CurrentRelativeHumidity: 51 } },
  { uniqueId: 'own-tile', type: 'TemperatureSensor', accessoryInformation: { Manufacturer: MANUFACTURER_TAG }, values: { CurrentTemperature: 30 } },
];
const hap = { accessories: [{ aid: 1, services: [
  { type: '3E', characteristics: [{ type: '23', value: 'Example Room' }] },
  { iid: 2, type: '8A', characteristics: [{ type: '11', value: 21.5 }] },
  { type: '82', characteristics: [{ type: '10', value: 51 }] },
] }] };

test('standard UI API uses local authenticated read-only requests, reuses the token and excludes mirrored tiles', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options });
    return url.endsWith('/api/auth/login') ? Response.json({ access_token: 'example-session', expires_in: 3600 }) : Response.json(services);
  });
  const client = new HomebridgeSourceClient(log, { connectionMode: 'ui_api', ui: {
    host: '127.0.0.1', authMode: 'credentials', username: 'example-user', password: 'example-password',
  } });
  for (let i = 0; i < 2; i++) {
    const rows = await client.fetchTemperatureSensors();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].uniqueId, 'example-temp');
    assert.equal(rows[0].temperatureC, 21.5);
    assert.equal(rows[0].humidity, 51);
  }
  assert.deepEqual(requests.map(r => r.url), [
    'http://127.0.0.1:8581/api/auth/login',
    'http://127.0.0.1:8581/api/accessories',
    'http://127.0.0.1:8581/api/accessories',
  ]);
  assert.equal(requests[0].options.method, 'POST');
  assert.equal(requests[1].options.headers.Authorization, 'Bearer example-session');
  assert.equal(requests[1].options.method, undefined);
  assert.equal(requests[1].options.headers['Cache-Control'], 'no-cache, no-store');
  assert.equal(requests[2].options.headers['Cache-Control'], 'no-cache, no-store');
});

test('No Auth uses the UI endpoint and does not require direct accessory access', async t => {
  const endpoints = [];
  t.mock.method(globalThis, 'fetch', async url => {
    endpoints.push(url);
    return url.endsWith('/api/auth/noauth') ? Response.json({ access_token: 'example-session' }) : Response.json(services);
  });
  const client = new HomebridgeSourceClient(log, { connectionMode: 'ui_api' });
  assert.equal((await client.fetchTemperatureSensors()).length, 1);
  assert.deepEqual(endpoints, ['http://127.0.0.1:8581/api/auth/noauth', 'http://127.0.0.1:8581/api/accessories']);
});

test('explicit legacy insecure and hybrid fallback still read temperature and humidity without writes', async t => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options });
    return url.includes(':8581/') ? new Response('', { status: 503 }) : Response.json(hap);
  });
  for (const connectionMode of ['insecure_api', 'hybrid']) {
    const client = new HomebridgeSourceClient(log, { connectionMode, insecure: { pin: 'example-pin' } });
    const rows = await client.fetchTemperatureSensors();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source, 'insecure_api');
    assert.equal(rows[0].temperatureC, 21.5);
    assert.equal(rows[0].humidity, 51);
  }
  assert.deepEqual(requests.map(r => r.url), ['http://127.0.0.1:51826/accessories', 'http://127.0.0.1:8581/api/auth/noauth', 'http://127.0.0.1:51826/accessories']);
  for (const r of requests.filter(r => r.url.includes(':51826/'))) {
    assert.equal(r.options.method, undefined);
    assert.equal(r.options.headers.Authorization, 'example-pin');
  }
});
