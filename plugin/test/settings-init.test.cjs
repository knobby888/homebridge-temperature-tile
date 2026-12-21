const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const model = require('../homebridge-ui/public/sensor-model.js');
const schema = require('../config.schema.json');
const source = fs.readFileSync(path.join(__dirname, '../homebridge-ui/public/settings.js'), 'utf8');

function settingsHarness(initial, options = {}) {
  let blocks = structuredClone(initial);
  let writes = [], shows = [], requests = [], saves = 0;
  const elements = new Map();
  function element() {
    return {
      hidden: false, disabled: false, value: '', selectedIndex: -1, children: [], textContent: '', events: {},
      replaceChildren() { this.children = []; this.selectedIndex = -1; },
      appendChild(child) { this.children.push(child); },
      addEventListener(name, fn) { this.events[name] = fn; },
    };
  }
  const document = {
    getElementById(id) {
      if (!elements.has(id)) {
        const el = element();
        if (id === 'tt-picker') el.hidden = true;
        elements.set(id, el);
      }
      return elements.get(id);
    },
    createElement() { return element(); },
  };
  const hb = {
    async getPluginConfig() { return structuredClone(blocks); },
    async updatePluginConfig(next) {
      writes.push(structuredClone(next));
      if (options.failFirstUpdate && writes.length === 1) throw new Error('Temporary failure');
      blocks = structuredClone(next);
      return structuredClone(blocks);
    },
    showSchemaForm() { shows.push(blocks.length); },
    async request(endpoint, payload) {
      requests.push({ endpoint, payload: structuredClone(payload) });
      return { sensors: [], checkedAt: Date.now() };
    },
    async savePluginConfig() { saves++; throw new Error('Must not save automatically'); },
    addEventListener() {},
  };
  const window = { homebridge: hb, TempTileSensorModel: model, addEventListener() {} };
  vm.runInNewContext(source, {
    window, document, setTimeout: () => 1, clearTimeout() {},
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return {
    hb, writes, shows, requests, settle, element: id => document.getElementById('tt-' + id),
    get blocks() { return blocks; }, get saves() { return saves; },
  };
}

test('fresh custom settings mount seeds only an unsaved empty sensor draft and reveals the form', async () => {
  const ui = settingsHarness([]);
  await ui.settle();
  assert.equal(ui.writes.length, 1);
  assert.deepEqual(ui.blocks, [model.initialConfig()]);
  assert.deepEqual(ui.blocks[0].sensors, []);
  assert.equal(ui.blocks[0].name, 'Temperature Tile');
  assert.equal(ui.blocks[0].pollIntervalSeconds, 120);
  assert.equal(ui.shows.at(-1), 1, 'native form is shown after the platform block exists');
  assert.equal(ui.requests.length, 0, 'no automatic discovery on a fresh install');
  assert.equal(ui.saves, 0);
  assert.match(ui.element('message').textContent, /Set up Connection below/);
  assert.equal(schema.layout[0].title, 'Connection');
  assert.equal(schema.layout[0].expanded, true);
  assert.equal(schema.layout[0].items[0].key, 'connectionMode');
  await ui.element('open').events.click();
  await ui.settle();
  assert.equal(ui.requests.length, 1, 'discovery occurs only after clicking Find sensors');
  assert.deepEqual(ui.requests[0].payload.ui, model.initialConfig().ui);
  assert.equal(ui.writes.length, 1, 'refresh must not rewrite the draft');
  assert.equal(ui.saves, 0);
});

test('opening settings with an existing configuration preserves all options and custom connection', async () => {
  const old = [{ platform: 'TempTile', name: 'My platform', namePrefix: 'Home ', nameSuffix: ' Temp', pollIntervalSeconds: 30, staleAfterMinutes: 25, lockBehavior: 'fixed', fixedTargetTempC: 18.5, ui: { host: '192.168.1.10', port: 8581, authMode: 'credentials', username: 'test', password: 'secret' }, sensors: [{ sourceName: 'Kitchen', offsetC: 1.25 }], _bridge: { username: 'AA' }, debugLogging: true }];
  const ui = settingsHarness(old);
  await ui.settle();
  assert.deepEqual(ui.blocks, old);
  assert.equal(ui.writes.length, 0);
  assert.equal(ui.saves, 0);
  assert.equal(ui.shows.at(-1), 1);
  assert.equal(ui.requests[0].payload.ui.host, '192.168.1.10');
});

test('initialization failure remains recoverable without saving or finding sensors', async () => {
  const ui = settingsHarness([], { failFirstUpdate: true });
  await ui.settle();
  assert.match(ui.element('message').textContent, /Configuration could not be initialized/);
  assert.equal(ui.requests.length, 0);
  await ui.element('refresh').events.click();
  await ui.settle();
  assert.equal(ui.writes.length, 2);
  assert.equal(ui.saves, 0);
  assert.equal(ui.shows.at(-1), 1);
  assert.deepEqual(ui.blocks[0].sensors, []);
});

test('multiple platform blocks are not replaced by initialization', async () => {
  const blocks = [{ platform: 'TempTile', name: 'One' }, { platform: 'TempTile', name: 'Two' }];
  const ui = settingsHarness(blocks);
  await ui.settle();
  assert.deepEqual(ui.blocks, blocks);
  assert.equal(ui.writes.length, 0);
  assert.match(ui.element('message').textContent, /Multiple platform configurations/);
});


test('connection is first and obsolete global naming inputs are hidden without new defaults', () => {
  assert.equal(schema.layout[0].title, 'Connection');
  assert.equal(schema.layout[0].items[0].key, 'connectionMode');
  assert.equal(schema.layout[0].expanded, true);
  const advanced = schema.layout.find(section => section.title === 'Advanced');
  for (const key of ['namePrefix', 'nameSuffix']) {
    assert.equal(advanced.items.includes(key), false);
    assert.deepEqual(schema.layout.find(item => item?.key === key), {
      key, type: 'hidden', notitle: true, condition: { functionBody: 'return false;' },
    });
    assert.deepEqual(schema.schema.properties[key], { type: 'string' });
    assert.equal(Object.hasOwn(model.initialConfig(), key), false);
  }
  assert.ok(schema.layout.find(section => section.key === 'sensors').items[0].items.includes('sensors[].displayName'));
  assert.equal(schema.schema.properties.pollIntervalSeconds.default, 120);
  assert.equal(model.initialConfig().pollIntervalSeconds, 120);
});


test('dropdowns require a valid choice and retain the real No Auth mode', () => {
  const props = schema.schema.properties;
  const fields = ['connectionMode', 'temperatureUnit'];
  for (const key of fields) {
    assert.ok(schema.schema.required.includes(key));
    assert.equal(props[key].required, true);
    assert.ok(props[key].oneOf.some(option => option.enum.includes(props[key].default)));
    assert.ok(props[key].oneOf.every(option => option.enum.every(value => value !== '' && value !== null && value !== 'none')));
  }
  assert.ok(props.ui.required.includes('authMode'));
  assert.equal(props.ui.properties.authMode.required, true);
  assert.deepEqual(props.ui.properties.authMode.oneOf.map(option => option.enum[0]), ['noauth', 'credentials']);
  assert.equal(model.initialConfig().ui.authMode, 'noauth');
  for (const key of fields) assert.equal(model.initialConfig()[key], props[key].default);
  const connection = schema.layout[0];
  const ui = connection.items.find(item => item.title === 'Homebridge UI API');
  const advanced = schema.layout.find(item => item.title === 'Advanced');
  for (const [key, items] of [['connectionMode', connection.items], ['ui.authMode', ui.items], ['temperatureUnit', advanced.items]]) {
    const field = items.find(item => item.key === key);
    assert.equal(field.type, 'select');
    assert.equal(field.required, true);
  }
});

test('timing uses exactly one native slider per original bounded key in the bottom Advanced section', () => {
  const advanced = schema.layout.find(section => section.title === 'Advanced');
  assert.equal(schema.layout.filter(item => item.type === 'fieldset' || typeof item === 'string' || item.type === 'array').at(-1), advanced);
  for (const [key, minimum, maximum, defaultValue] of [
    ['pollIntervalSeconds', 5, 3600, 120], ['staleAfterMinutes', 1, 1440, 10],
  ]) {
    const fields = advanced.items.filter(item => item === key || item?.key === key);
    assert.deepEqual(fields, [{ key, type: 'range', step: 1 }]);
    assert.equal(schema.layout.some(item => item?.key === key), false);
    const prop = schema.schema.properties[key];
    assert.equal(prop.type, 'integer');
    assert.deepEqual([prop.minimum, prop.maximum, prop.default], [minimum, maximum, defaultValue]);
  }
  const html = fs.readFileSync(path.join(__dirname, '../homebridge-ui/public/index.html'), 'utf8');
  assert.doesNotMatch(html, /tt-timing|tt-pollIntervalSeconds|tt-staleAfterMinutes/);
  assert.equal(model.initialConfig().pollIntervalSeconds, 120);
});

test('obsolete target behavior and setpoint are hidden and never required or seeded', () => {
  const advanced = schema.layout.find(section => section.title === 'Advanced');
  for (const [key, type] of [['lockBehavior', 'string'], ['fixedTargetTempC', 'number']]) {
    assert.equal(advanced.items.some(item => item === key || item?.key === key), false);
    assert.deepEqual(schema.layout.find(item => item?.key === key), {
      key, type: 'hidden', notitle: true, condition: { functionBody: 'return false;' },
    });
    assert.deepEqual(schema.schema.properties[key], { type });
    assert.equal(schema.schema.required.includes(key), false);
    assert.equal(Object.hasOwn(model.initialConfig(), key), false);
  }
});

test('platform name is hidden, defaults to Temperature Tile, and does not block unnamed legacy blocks', async () => {
  assert.deepEqual(schema.schema.properties.name, { type: 'string', default: 'Temperature Tile' });
  assert.equal(schema.schema.required.includes('name'), false);
  assert.equal(schema.layout.some(item => item === 'name'), false);
  assert.deepEqual(schema.layout.find(item => item?.key === 'name'), {
    key: 'name', type: 'hidden', notitle: true, condition: { functionBody: 'return false;' },
  });
  assert.equal(model.initialConfig().name, 'Temperature Tile');
  for (const block of [
    { platform: 'TempTile', name: 'My existing platform', sensors: [] },
    { platform: 'TempTile', sensors: [] },
  ]) {
    const ui = settingsHarness([block]);
    await ui.settle();
    assert.deepEqual(ui.blocks, [block]);
    assert.equal(ui.writes.length, 0);
    assert.equal(ui.saves, 0);
    assert.equal(ui.shows.at(-1), 1);
  }
});
