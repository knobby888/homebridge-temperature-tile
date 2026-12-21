const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../homebridge-ui/public/history.js'), 'utf8');
const schema = require('../config.schema.json');

function harness(response) {
  const elements = new Map(), requests = [];
  const draw = [];
  const ctx = Object.fromEntries(['scale', 'fillText', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'fillRect'].map(key =>
    [key, (...args) => draw.push([key, ...args])]));
  const el = () => ({
    open: false, value: '', clientWidth: 400, hidden: false, disabled: false, textContent: '', children: [], events: {},
    appendChild(child) { this.children.push(child); }, append(...children) { this.children.push(...children); },
    replaceChildren() { this.children = []; },
    addEventListener(event, callback) { this.events[event] = callback; },
    getContext() { return ctx; }, setAttribute() {},
  });
  const get = id => {
    if (!elements.has(id)) elements.set(id, el());
    return elements.get(id);
  };
  const hb = { request: async (route, body) => { requests.push({ route, ...body }); return response(body); } };
  const window = { homebridge: hb, addEventListener() {} };
  vm.runInNewContext(source, { window, document: { getElementById: get, createElement: el }, getComputedStyle: () => ({ color: '#222' }) });
  const panel = get('tt-history');
  const item = id => get('tt-history-' + id);
  item('period').value = '24';
  const open = () => { panel.open = true; return panel.events.toggle(); };
  const settle = () => new Promise(resolve => setImmediate(resolve));
  return { requests, draw, open, settle, item, panel };
}

test('history is opt-in and collapsed until requested; off state explains where to enable it', async () => {
  const ui = harness(() => ({ enabled: false, sensors: [], points: [] }));
  assert.equal(schema.schema.properties.historyEnabled.default, false);
  assert.ok(schema.layout.find(f => f.title === 'Advanced').items.includes('historyEnabled'));
  assert.equal(ui.requests.length, 0);
  ui.open(); await ui.settle();
  assert.equal(ui.requests[0].route, '/history');
  assert.match(ui.item('message').textContent, /Enable recording under Advanced/);
  assert.equal(ui.item('charts').hidden, true);
});

test('range and sensor controls request saved data and render temperature and humidity with gaps', async () => {
  const start = Date.UTC(2026, 11, 20);
  const ui = harness(body => ({
    enabled: true, hours: body.hours, unit: 'F', start, end: start + 24*3600000, gapMs: 600000,
    sensors: [{ key: 'a', label: 'Kitchen' }, { key: 'b', label: 'Bedroom' }], selectedKey: body.sensorKey || 'a',
    points: [{ at: start+1000, temperatureC: 20, humidity: 50 }, { at: start+3600000, temperatureC: 22, humidity: 60 }],
  }));
  ui.open(); await ui.settle();
  assert.equal(ui.item('charts').hidden, false);
  assert.equal(ui.item('humidity-section').hidden, false);
  assert.equal(ui.item('temp-stats').children[0].children[1].textContent, '68.0°F');
  assert.equal(ui.item('temp-stats').children[1].children[1].textContent, '69.8°F');
  assert.equal(ui.item('humidity-stats').children[2].children[1].textContent, '60.0%');
  ui.item('period').value = '168';
  await ui.item('period').events.change();
  ui.item('sensor').value = 'b';
  await ui.item('sensor').events.change();
  assert.deepEqual(ui.requests.at(-1), { route: '/history', hours: 168, sensorKey: 'b' });
});

test('a history read failure remains confined to the panel and can be retried', async () => {
  let count = 0;
  const ui = harness(() => {
    if (++count === 1) throw Error('storage failure');
    return { enabled: true, sensors: [], points: [] };
  });
  ui.open(); await ui.settle();
  assert.match(ui.item('message').textContent, /live sensor tiles are unaffected/);
  assert.equal(ui.item('refresh').disabled, false);
  await ui.item('refresh').events.click();
  assert.match(ui.item('message').textContent, /Waiting for the first recorded reading/);
});
