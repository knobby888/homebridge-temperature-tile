(function () {
  'use strict';
  const hb = window.homebridge;
  // Always restore the normal Homebridge form, even if the enhanced UI fails.
  hb.showSchemaForm();
  const model = window.TempTileSensorModel;
  if (!model) { document.getElementById('tt-message').textContent = 'Sensor picker could not load. Use the manual settings below.'; return; }
  const $ = id => document.getElementById('tt-' + id);
  let blocks = [], sensors = [], snapshotKey = '', checkedAt, failed = false;
  let busy = false, adding = false, timer, disposed = false, draftReady = false;
  let candidates = [];
  const isActive = () => !disposed && !document.hidden;
  const config = () => blocks[0] || {};
  const connectionKey = () => JSON.stringify(model.connection(config()));
  const pickerOpen = () => !$('picker').hidden;
  const temperature = value => {
    if (!Number.isFinite(value)) return '—';
    const fahrenheit = config().temperatureUnit === 'F';
    return (fahrenheit ? value * 9 / 5 + 32 : value).toFixed(1) + '°' + (fahrenheit ? 'F' : 'C');
  };
  function cardText(parent, text, className) {
    const element = document.createElement('div');
    element.className = className;
    element.textContent = text;
    parent.appendChild(element);
    return element;
  }
  function render() {
    const current = snapshotKey === connectionKey();
    const rows = model.configuredStatus(config(), current ? sensors : [], failed || !current);
    $('cards').replaceChildren();
    for (const row of rows) {
      const card = cardText($('cards'), '', 'card');
      const body = cardText(card, '', 'card-body');
      const heading = cardText(body, '', 'tt-heading');
      cardText(heading, row.title, 'fw-semibold tt-name');
      if (row.status === 'Available' && Number.isFinite(row.humidity)) {
        cardText(heading, row.humidity.toFixed(0) + '% RH', 'small text-muted');
      }
      if (row.status === 'Available') cardText(body, temperature(row.temperatureC), 'tt-reading');
      cardText(body, row.status, 'small ' + (row.status === 'Available' ? 'text-success' : 'text-muted'));
    }
    $('refresh').disabled = busy || adding;
    $('open').disabled = busy || adding;
    $('message').textContent = busy ? 'Checking Homebridge…' :
      !draftReady ? 'Configuration could not be initialized. Click Refresh to retry.' :
      blocks.length > 1 ? 'Multiple platform configurations: use the manual form below.' :
      failed ? 'Connection unavailable. Check the connection settings below and refresh.' :
      !rows.length ? 'No configured sensors. Set up Connection below, then use Find sensors or manual entry.' :
      current && checkedAt ? 'Checked at ' + new Date(checkedAt).toLocaleTimeString() + ' · Refreshes every 30 seconds while visible.' :
      'Waiting for the next sensor check.';
    if (!pickerOpen()) return;
    const selected = candidates[$('choice').selectedIndex]?.id;
    const search = $('search').value.trim().toLowerCase();
    candidates = (current && !failed ? sensors : []).filter(sensor =>
      [sensor.sourceName, sensor.accessoryName, sensor.uniqueId].some(value => String(value || '').toLowerCase().includes(search)));
    $('choice').replaceChildren();
    for (const [i, sensor] of candidates.entries()) {
      const result = model.selection(config(), sensor, sensors);
      const option = document.createElement('option');
      option.value = String(i);
      const accessory = sensor.accessoryName && sensor.accessoryName !== sensor.sourceName ? ' · ' + sensor.accessoryName : '';
      option.textContent = sensor.sourceName + accessory + ' · ' + temperature(sensor.temperatureC) +
        (result.reason ? ' (' + result.reason + ')' : '');
      option.disabled = Boolean(result.reason);
      option.selected = !option.disabled && sensor.id === selected;
      $('choice').appendChild(option);
    }
    $('picker-message').textContent = busy ? 'Checking available sensors…' :
      failed ? 'Cannot read sensors. Check the connection settings.' :
      candidates.length ? 'Choose one source, then select Add.' : 'No matching temperature sensors.';
    updateAdd();
  }
  function updateAdd() {
    const sensor = candidates[$('choice').selectedIndex];
    $('add').disabled = busy || adding || blocks.length > 1 || !sensor || Boolean(model.selection(config(), sensor, sensors).reason);
  }
  function schedule() {
    clearTimeout(timer);
    if (isActive() && (model.entries(config()).length || pickerOpen())) timer = setTimeout(refresh, 30000);
  }
  async function refresh() {
    if (!isActive() || busy || adding) return;
    busy = true;
    clearTimeout(timer);
    render();
    try {
      // A new installation has no platform block, so Homebridge otherwise hides its schema form.
      blocks = draftReady ? await hb.getPluginConfig() : await model.ensureDraft(hb);
      draftReady = true;
      // The tab may have been hidden or closed during the asynchronous config read.
      if (!isActive()) return;
      const key = connectionKey();
      if (blocks.length > 1 || (!model.entries(config()).length && !pickerOpen())) {
        sensors = []; checkedAt = undefined; failed = false; snapshotKey = key;
        return;
      }
      const response = await hb.request('/sensors', model.connection(config()));
      // Never show readings from an old connection after the settings change.
      if (connectionKey() !== key) return;
      sensors = Array.isArray(response.sensors) ? response.sensors : [];
      snapshotKey = key;
      checkedAt = response.checkedAt;
      failed = false;
    } catch {
      sensors = []; checkedAt = undefined; failed = true;
    } finally {
      busy = false;
      render();
      schedule();
    }
  }
  async function addSensor() {
    const sensor = candidates[$('choice').selectedIndex];
    if (!sensor || busy || adding) return;
    adding = true;
    render();
    let resultMessage;
    try {
      // Let the schema form's documented 250ms change debounce finish, then read the full latest draft.
      await new Promise(resolve => setTimeout(resolve, 300));
      blocks = await hb.getPluginConfig();
      if (connectionKey() !== snapshotKey || failed) throw new Error('Connection settings changed. Refresh before adding.');
      const next = model.add(blocks, sensor, sensors);
      // Stage changes only. Do not save, restart or touch the accessory cache.
      await hb.updatePluginConfig(next);
      blocks = await hb.getPluginConfig();
      resultMessage = 'Sensor added to the draft. Select Save to apply it.';
    } catch (error) {
      resultMessage = error instanceof Error ? error.message : 'Could not add the sensor. Refresh and try again.';
    } finally {
      adding = false;
      render();
      $('picker-message').textContent = resultMessage;
      schedule();
    }
  }
  $('refresh').addEventListener('click', refresh);
  $('open').addEventListener('click', () => {
    $('picker').hidden = false;
    refresh();
  });
  $('close').addEventListener('click', () => { $('picker').hidden = true; schedule(); });
  $('search').addEventListener('input', render);
  $('choice').addEventListener('change', updateAdd);
  $('add').addEventListener('click', addSensor);
  hb.addEventListener('configChanged', event => {
    if (Array.isArray(event.data)) {
      blocks = event.data;
      if (snapshotKey !== connectionKey()) { sensors = []; checkedAt = undefined; failed = false; }
      render();
      schedule();
    }
  });
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer);
    if (isActive()) refresh();
  });
  // Closing the settings iframe stops its timer; a cached page may later be restored.
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      disposed = false;
      if (isActive()) refresh();
    }
  });
  window.addEventListener('pagehide', () => { disposed = true; clearTimeout(timer); });
  refresh();
})();
