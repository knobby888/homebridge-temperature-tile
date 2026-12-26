(function () {
  'use strict';
  const hb = window.homebridge;
  const model = window.TempTileSensorModel;
  if (!model) { hb.showSchemaForm(); document.getElementById('tt-message').textContent = 'Sensor picker could not load. Use the manual settings below.'; return; }
  const $ = id => document.getElementById('tt-' + id);
  let blocks = [], sensors = [], snapshotKey = '', checkedAt, failed = false;
  let busy = false, adding = false, timer, disposed = false, draftReady = false;
  let candidates = [];
  const selectedIds = new Set();
  let setupForm, setupSchema, setupGeneration = 0;
  let staged = Promise.resolve(), stageError = false, stageRevision = 0;
  const waitForEdits = () => new Promise(resolve => setTimeout(resolve, 300));
  // The standalone first-run form does not depend on Homebridge having a saved
  // platform block. Its changes must be explicitly staged, never saved here.
  function stageSetup(next) {
    blocks = next;
    const revision = ++stageRevision;
    hb.disableSaveButton();
    staged = staged.catch(() => {}).then(async () => {
      await hb.updatePluginConfig(next);
      if (revision === stageRevision) {
        stageError = false;
        hb.enableSaveButton();
      }
    }).catch(() => {
      if (revision === stageRevision) { stageError = true; render(); }
    });
    return staged;
  }
  function showSetupForm() {
    const generation = ++setupGeneration;
    if (setupForm) setupForm.end();
    hb.hideSchemaForm();
    setupForm = hb.createForm(setupSchema, config());
    setupForm.onChange(data => {
      if (disposed || generation !== setupGeneration || !data || typeof data !== 'object' || Array.isArray(data)) return;
      // Standalone form data is the full schema object, not a platform array.
      const next = [{ ...config(), ...data, platform: 'TempTile' }];
      if (JSON.stringify(next) === JSON.stringify(blocks)) return;
      stageSetup(next);
      if (snapshotKey !== connectionKey()) { sensors = []; checkedAt = undefined; failed = false; }
      render();
      schedule();
    });
  }
  async function initialize() {
    const existing = await hb.getPluginConfig();
    if (!Array.isArray(existing)) throw new Error('Invalid configuration');
    if ((!existing.length || setupSchema) && typeof hb.createForm === 'function' &&
        typeof hb.getPluginConfigSchema === 'function' && typeof hb.hideSchemaForm === 'function' &&
        typeof hb.disableSaveButton === 'function' && typeof hb.enableSaveButton === 'function') {
      // Stage the default and create the form independently of the native singular form.
      setupSchema = await hb.getPluginConfigSchema();
      if (!setupSchema?.schema) throw new Error('Missing configuration schema');
      await stageSetup(existing.length ? existing : [model.initialConfig()]);
      if (stageError) throw new Error('Cannot initialize configuration');
      showSetupForm();
    } else {
      if (existing.length) { blocks = existing; hb.showSchemaForm(); }
      else blocks = await model.ensureDraft(hb);
    }
  }
  async function readDraft() {
    if (setupForm) {
      // A newer change can arrive while a previous draft update is in flight.
      let pending;
      do { pending = staged; await pending; } while (pending !== staged);
      if (stageError) {
        await stageSetup(blocks);
        if (stageError) throw new Error('Could not update the configuration draft');
      }
    } else {
      blocks = await hb.getPluginConfig();
    }
  }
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
    $('open').disabled = busy || adding || model.missingCredentials(config());
    $('message').textContent = busy ? 'Checking Homebridge…' :
      !draftReady ? 'Configuration could not be initialized. Click Refresh to retry.' :
      stageError ? 'Could not update the configuration draft. Click Refresh to retry.' :
      blocks.length > 1 ? 'Multiple platform configurations: use the manual form below.' :
      model.missingCredentials(config()) ? 'Enter BOTH your Homebridge username and password in Connection below before finding sensors.' :
      failed ? 'Connection unavailable. Check the connection settings below and refresh.' :
      !rows.length ? 'No configured sensors. Set up Connection below, then use Find sensors or manual entry.' :
      current && checkedAt ? 'Checked at ' + new Date(checkedAt).toLocaleTimeString() + ' · Refreshes every 30 seconds while visible.' :
      'Waiting for the next sensor check.';
    if (!pickerOpen()) return;
    if (!current || failed) selectedIds.clear();
    for (const id of selectedIds) {
      const sensor = sensors.find(item => item.id === id);
      if (!sensor || model.selection(config(), sensor, sensors).reason) selectedIds.delete(id);
    }
    const search = $('search').value.trim().toLowerCase();
    candidates = (current && !failed ? sensors : []).filter(sensor =>
      [sensor.sourceName, sensor.accessoryName, sensor.uniqueId].some(value => String(value || '').toLowerCase().includes(search)));
    $('choice').replaceChildren();
    for (const sensor of candidates) {
      const result = model.selection(config(), sensor, sensors);
      const label = document.createElement('label');
      label.className = 'd-flex align-items-center gap-2 py-2 border-bottom';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.disabled = busy || adding || Boolean(result.reason);
      input.checked = selectedIds.has(sensor.id);
      input.addEventListener('change', () => {
        if (input.checked) selectedIds.add(sensor.id); else selectedIds.delete(sensor.id);
        updateAdd();
      });
      label.appendChild(input);
      const accessory = sensor.accessoryName && sensor.accessoryName !== sensor.sourceName ? ' · ' + sensor.accessoryName : '';
      cardText(label, sensor.sourceName + accessory + ' · ' + temperature(sensor.temperatureC) +
        (result.reason ? ' (' + result.reason + ')' : ''), 'small');
      $('choice').appendChild(label);
    }
    updateAdd();
  }
  function updateAdd() {
    const eligible = candidates.filter(sensor => !model.selection(config(), sensor, sensors).reason);
    const blocked = busy || adding || stageError || failed || blocks.length > 1 || model.missingCredentials(config());
    $('all').disabled = blocked || !eligible.length;
    $('none').disabled = blocked || !selectedIds.size;
    $('add').disabled = blocked || !selectedIds.size;
    $('picker-message').textContent = busy ? 'Checking available sensors…' :
      model.missingCredentials(config()) ? 'Enter your Homebridge username and password first.' :
      failed ? 'Cannot read sensors. Check your Homebridge login, host and port, then Refresh.' :
      selectedIds.size ? selectedIds.size + ' selected (including hidden search results). Click Add Selected Devices.' :
      candidates.length ? 'Tick the sensors you want to add.' : 'No matching temperature sensors.';
  }
  function schedule() {
    clearTimeout(timer);
    if (isActive() && (model.entries(config()).length || pickerOpen())) timer = setTimeout(refresh, 30000);
  }
  async function refresh(waitForConnection = false) {
    if (!isActive() || busy || adding) return;
    busy = true;
    clearTimeout(timer);
    render();
    try {
      // Explicit scans must wait for the host's debounced connection edits.
      if (waitForConnection === true) await waitForEdits();
      if (!draftReady) { await initialize(); draftReady = true; }
      else await readDraft();
      // The tab may have been hidden or closed during the asynchronous config read.
      if (!isActive()) return;
      const key = connectionKey();
      if (blocks.length > 1 || (!model.entries(config()).length && !pickerOpen())) {
        sensors = []; checkedAt = undefined; failed = false; snapshotKey = key;
        return;
      }
      if (model.missingCredentials(config())) { sensors = []; checkedAt = undefined; failed = false; snapshotKey = key; return; }
      const response = await hb.request('/sensors', model.connection(config()));
      // Never show readings from an old connection after the settings change.
      if (connectionKey() !== key) return;
      sensors = Array.isArray(response.sensors) ? response.sensors : [];
      snapshotKey = key;
      checkedAt = response.checkedAt;
      failed = false;
    } catch {
      if (!draftReady && !setupSchema) hb.showSchemaForm();
      sensors = []; checkedAt = undefined; failed = true;
    } finally {
      busy = false;
      render();
      schedule();
    }
  }
  async function addSensor() {
    const chosen = sensors.filter(sensor => selectedIds.has(sensor.id));
    if (!chosen.length || busy || adding) return;
    adding = true;
    render();
    let resultMessage;
    try {
      // Let the schema form's documented 250ms change debounce finish, then read the full latest draft.
      await waitForEdits();
      await readDraft();
      if (connectionKey() !== snapshotKey || failed) throw new Error('Connection settings changed. Refresh before adding.');
      const next = model.addMany(blocks, chosen, sensors);
      // Stage changes only. Do not save, restart or touch the accessory cache.
      if (setupForm) {
        // Recreate the same schema with the added sensor so manual edits see it too.
        // Invalidate callbacks from the old form before staging the replacement.
        const pending = stageSetup(next);
        showSetupForm();
        await pending;
        if (stageError) throw new Error('Could not update the configuration draft. Click Refresh to retry.');
      } else {
        await hb.updatePluginConfig(next);
        blocks = await hb.getPluginConfig();
      }
      selectedIds.clear();
      resultMessage = chosen.length + ' device(s) added. Click Homebridge Save, then restart when prompted.';
    } catch (error) {
      resultMessage = error instanceof Error ? error.message : 'Could not add the sensor. Refresh and try again.';
    } finally {
      adding = false;
      render();
      $('picker-message').textContent = resultMessage;
      schedule();
    }
  }
  $('refresh').addEventListener('click', () => refresh(draftReady));
  $('open').addEventListener('click', () => {
    $('picker').hidden = false;
    render();
    return refresh(true);
  });
  $('close').addEventListener('click', () => { $('picker').hidden = true; schedule(); });
  $('search').addEventListener('input', render);
  $('all').addEventListener('click', () => {
    for (const sensor of candidates) if (!model.selection(config(), sensor, sensors).reason) selectedIds.add(sensor.id);
    render();
  });
  $('none').addEventListener('click', () => { selectedIds.clear(); render(); });
  $('add').addEventListener('click', addSensor);
  hb.addEventListener('configChanged', event => {
    if (!setupForm && !setupSchema && Array.isArray(event.data)) {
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
