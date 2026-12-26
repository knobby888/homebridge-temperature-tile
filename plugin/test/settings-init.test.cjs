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
  const documentEvents = {}, windowEvents = {}, hbEvents = {};
  const timers = new Map();
  let timerId = 0;
  let pendingRequest, pendingRead;
  let forms = [], saveDisabled = false;

  function element() {
    return {
      hidden: false, disabled: false, value: '', selectedIndex: -1, children: [], textContent: '', events: {},
      replaceChildren() { this.children = []; this.selectedIndex = -1; },
      appendChild(child) { this.children.push(child); },
      addEventListener(name, fn) { this.events[name] = fn; },
    };
  }
  const document = {
    hidden: Boolean(options.hidden),
    addEventListener(name, fn) { documentEvents[name] = fn; },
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
    async getPluginConfig() {
      if (options.deferRead && !pendingRead) await new Promise(resolve => { pendingRead = resolve; });
      return structuredClone(blocks);
    },
    async updatePluginConfig(next) {
      writes.push(structuredClone(next));
      if (options.failFirstUpdate && writes.length === 1) throw new Error('Temporary failure');
      blocks = structuredClone(next);
      return structuredClone(blocks);
    },
    showSchemaForm() { shows.push(blocks.length); },
    async request(endpoint, payload) {
      requests.push({ endpoint, payload: structuredClone(payload) });
      if (options.deferRequest && !pendingRequest) await new Promise(resolve => { pendingRequest = resolve; });
      return { sensors: options.sensors || [], checkedAt: Date.now() };
    },
    async savePluginConfig() { saves++; throw new Error('Must not save automatically'); },
    addEventListener(name, fn) { hbEvents[name] = fn; },
  };
  if (options.standalone) Object.assign(hb, {
    async getPluginConfigSchema() { return structuredClone(schema); },
    hideSchemaForm() {},
    disableSaveButton() { saveDisabled = true; },
    enableSaveButton() { saveDisabled = false; },
    createForm(formSchema, data) {
      const form = {
        schema: structuredClone(formSchema), data: structuredClone(data),
        onChange(fn) { this.change = fn; },
        end() { this.ended = true; },
      };
      forms.push(form);
      return form;
    },
  });
  const window = { homebridge: hb, TempTileSensorModel: model, addEventListener(name, fn) { windowEvents[name] = fn; } };
  vm.runInNewContext(source, {
    window, document,
    setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return {
    hb, writes, shows, requests, settle, forms, get saveDisabled() { return saveDisabled; }, element: id => document.getElementById('tt-' + id),
    timers, documentEvents, windowEvents, hbEvents,
    visibility(hidden) { document.hidden = hidden; documentEvents.visibilitychange(); },
    fireTimer() { const [id, timer] = timers.entries().next().value; timers.delete(id); return timer.fn(); },
    async click(id) {
      const pending = document.getElementById('tt-' + id).events.click();
      const debounce = [...timers.entries()].find(([, timer]) => timer.delay === 300);
      if (debounce) { timers.delete(debounce[0]); debounce[1].fn(); }
      await pending;
      await settle();
    },
    finishRequest() { pendingRequest?.(); },
    finishRead() { pendingRead?.(); },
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
  assert.match(ui.element('message').textContent, /Enter BOTH/);
  assert.equal(ui.element('open').disabled, true);
  assert.equal(schema.layout[0].title, 'Connection');
  assert.equal(schema.layout[0].expanded, true);
  assert.equal(schema.layout[0].items[0].key, 'connectionMode');
  await ui.click('open');
  assert.equal(ui.requests.length, 0, 'missing credentials prevent discovery');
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
    assert.equal(Object.hasOwn(props[key], 'required'), false);
    assert.ok(props[key].oneOf.some(option => option.enum.includes(props[key].default)));
    assert.ok(props[key].oneOf.every(option => option.enum.every(value => value !== '' && value !== null && value !== 'none')));
  }
  assert.ok(props.ui.required.includes('authMode'));
  assert.equal(Object.hasOwn(props.ui.properties.authMode, 'required'), false);
  assert.deepEqual(props.ui.properties.authMode.oneOf.map(option => option.enum[0]), ['noauth', 'credentials']);
  assert.equal(model.initialConfig().ui.authMode, 'credentials');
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

const configured = () => [{ ...model.initialConfig(), ui: { ...model.initialConfig().ui, authMode: 'noauth' }, sensors: [{ sourceName: 'Kitchen' }] }];

test('visible settings refresh every 30 seconds; a hidden tab cancels the timer and resumes immediately', async () => {
  const ui = settingsHarness(configured());
  await ui.settle();
  assert.equal(ui.requests.length, 1);
  assert.deepEqual([...ui.timers.values()].map(timer => timer.delay), [30000]);
  await ui.fireTimer();
  assert.equal(ui.requests.length, 2);
  const queued = [...ui.timers.values()][0].fn;
  ui.visibility(true);
  assert.equal(ui.timers.size, 0);
  await queued(); // A queued timer callback cannot initiate a hidden-tab request.
  ui.hbEvents.configChanged({ data: ui.blocks });
  await ui.settle();
  assert.equal(ui.requests.length, 2);
  assert.equal(ui.timers.size, 0);
  ui.visibility(false);
  await ui.settle();
  assert.equal(ui.requests.length, 3);
  assert.deepEqual([...ui.timers.values()].map(timer => timer.delay), [30000]);
  assert.equal(ui.writes.length, 0);
  assert.equal(ui.saves, 0);
});

test('initially hidden settings wait until visible and fresh installs still do not discover automatically', async () => {
  const ui = settingsHarness(configured(), { hidden: true });
  await ui.settle();
  assert.equal(ui.requests.length, 0);
  assert.equal(ui.timers.size, 0);
  ui.visibility(false);
  await ui.settle();
  assert.equal(ui.requests.length, 1);

  const fresh = settingsHarness([], { hidden: true });
  await fresh.settle();
  assert.equal(fresh.writes.length, 0);
  fresh.visibility(false);
  await fresh.settle();
  assert.equal(fresh.writes.length, 1);
  assert.equal(fresh.requests.length, 0);
  assert.equal(fresh.timers.size, 0);
});

test('hiding settings during config lookup prevents the new sensor request', async () => {
  const ui = settingsHarness(configured(), { deferRead: true });
  ui.visibility(true);
  ui.finishRead();
  await ui.settle();
  assert.equal(ui.requests.length, 0);
  assert.equal(ui.timers.size, 0);
  ui.visibility(false);
  await ui.settle();
  assert.equal(ui.requests.length, 1);
  assert.equal(ui.timers.size, 1);
});

test('in-flight sensor requests do not overlap and do not reschedule after hiding', async () => {
  const ui = settingsHarness(configured(), { deferRequest: true });
  await ui.settle();
  assert.equal(ui.requests.length, 1);
  ui.visibility(true);
  ui.visibility(false);
  await ui.settle();
  assert.equal(ui.requests.length, 1, 'do not duplicate a request already in flight');
  ui.visibility(true);
  ui.finishRequest();
  await ui.settle();
  assert.equal(ui.timers.size, 0);
  ui.visibility(false);
  await ui.settle();
  assert.equal(ui.requests.length, 2);
  assert.equal(ui.timers.size, 1);
});

test('closing settings cancels timers and prevents later refreshes; a cached page resumes safely', async () => {
  const ui = settingsHarness(configured(), { deferRequest: true });
  await ui.settle();
  ui.windowEvents.pagehide();
  ui.finishRequest();
  await ui.settle();
  assert.equal(ui.timers.size, 0);
  ui.visibility(true);
  ui.visibility(false);
  await ui.element('refresh').events.click();
  assert.equal(ui.requests.length, 1);
  ui.windowEvents.pageshow({ persisted: true });
  await ui.settle();
  assert.equal(ui.requests.length, 2);
  assert.equal(ui.timers.size, 1);
  ui.windowEvents.pagehide();
  assert.equal(ui.timers.size, 0);
});

test('JSON Schema uses required arrays at object level and preserves layout requirements', () => {
  function validate(node) {
    if (!node || typeof node !== 'object') return;
    if (Object.hasOwn(node, 'required')) {
      assert.ok(Array.isArray(node.required), 'required must be an array in JSON Schema');
      for (const key of node.required) assert.ok(Object.hasOwn(node.properties, key), key);
    }
    for (const value of Object.values(node)) validate(value);
  }
  validate(schema.schema);
  assert.deepEqual(schema.schema.properties.sensors.items.required, ['sourceName']);
  assert.equal(schema.layout[0].items[0].required, true);
  assert.equal(schema.schema.properties.sensors.items.properties.sourceName.type, 'string');
  assert.deepEqual(schema.layout[1].items[0].items[0], { key: 'sensors[].sourceName', required: true });
});

test('fresh install uses a standalone schema form and scans the unsaved connection in the same modal', async () => {
  const available = { id: 'k', sourceName: 'Kitchen', uniqueId: 'k', temperatureC: 21 };
  const ui = settingsHarness([], { standalone: true, sensors: [available, { id: 'b', sourceName: 'Bedroom', uniqueId: 'b', temperatureC: 19 }] });
  await ui.settle();
  assert.equal(ui.forms.length, 1);
  assert.equal(ui.shows.length, 0, 'do not depend on the native form being visible on a new install');
  assert.deepEqual(ui.forms[0].schema.layout, schema.layout);
  assert.deepEqual(ui.forms[0].data, model.initialConfig());
  assert.equal(ui.requests.length, 0);
  const connection = { host: '192.0.2.10', port: 8581, authMode: 'credentials', username: 'test', password: 'example' };
  const scan = ui.element('open').events.click();
  // Model the connection edit arriving during the native form debounce.
  ui.forms[0].change({ ...ui.forms[0].data, ui: connection, pollIntervalSeconds: 240, sensors: [{ enabled: true, offsetC: 0 }] });
  assert.equal(ui.saveDisabled, true);
  await ui.fireTimer();
  await scan;
  await ui.settle();
  assert.deepEqual(ui.requests[0].payload.ui, connection);
  assert.equal(ui.saveDisabled, false);
  assert.equal(ui.element('choice').children.length, 2);
  ui.element('all').events.click();
  await ui.click('add');
  assert.equal(ui.forms.length, 2);
  assert.equal(ui.forms[0].ended, true);
  assert.equal(ui.forms[1].data.sensors[0].sourceName, 'Kitchen');
  assert.equal(ui.blocks[0].pollIntervalSeconds, 240);
  assert.deepEqual(ui.blocks[0].ui, connection);
  assert.equal(ui.saves, 0);
  assert.equal(ui.saveDisabled, false);
  // A stale event from the retired form cannot remove the just-added sensor.
  ui.forms[0].change({ ...model.initialConfig(), ui: connection });
  await ui.settle();
  assert.equal(ui.blocks[0].sensors.length, 2);
});

test('existing configuration still uses the native schema even when standalone forms are supported', async () => {
  const original = configured();
  const ui = settingsHarness(original, { standalone: true });
  await ui.settle();
  assert.equal(ui.forms.length, 0);
  assert.equal(ui.shows.at(-1), 1);
  assert.deepEqual(ui.blocks, original);
  assert.equal(ui.writes.length, 0);
});

test('new setup retries a failed draft update without creating a saved configuration', async () => {
  const ui = settingsHarness([], { standalone: true, failFirstUpdate: true });
  await ui.settle();
  assert.equal(ui.forms.length, 0);
  assert.equal(ui.saveDisabled, true);
  await ui.click('refresh');
  assert.equal(ui.forms.length, 1);
  assert.equal(ui.saveDisabled, false);
  assert.equal(ui.saves, 0);
});

test('bulk selection skips configured sensors and deselects all without saving', async () => {
  const ui = settingsHarness(configured(), { sensors: [
    { id: 'k', sourceName: 'Kitchen', temperatureC: 21 },
    { id: 'b', sourceName: 'Bedroom', temperatureC: 19 },
    { id: 'l', sourceName: 'Lounge', temperatureC: 20 },
  ] });
  await ui.settle();
  await ui.click('open');
  assert.equal(ui.element('choice').children[0].children[0].disabled, true);
  ui.element('all').events.click();
  assert.equal(ui.element('add').disabled, false);
  ui.element('none').events.click();
  assert.equal(ui.element('add').disabled, true);
  ui.element('all').events.click();
  await ui.click('add');
  assert.deepEqual(ui.blocks[0].sensors.map(s => s.sourceName), ['Kitchen', 'Bedroom', 'Lounge']);
  assert.equal(ui.saves, 0);
});

 test('adding sensors removes empty placeholders but preserves existing selectors', () => {
  const existing = [{ sourceName: 'Existing', enabled: false, offsetC: 2 }, { uniqueId: 'legacy' }];
  const sensor = { id: 'k', sourceName: 'Kitchen', uniqueId: 'k' };
  const [next] = model.addMany([{ sensors: [{}, { sourceName: '  ', enabled: true }, ...existing] }], [sensor], [sensor]);
  assert.deepEqual(next.sensors, [...existing, { sourceName: 'Kitchen', uniqueId: 'k', enabled: true, offsetC: 0 }]);
});
