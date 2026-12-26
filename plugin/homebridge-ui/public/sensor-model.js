/* Shared by the settings UI and its regression tests. No accessory writes. */
(function (root, factory) {
  const model = factory();
  if (typeof module === 'object' && module.exports) module.exports = model;
  else root.TempTileSensorModel = model;
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';
  const name = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
  const entries = config => Array.isArray(config?.sensors) ? config.sensors : [];
  // Match the existing platform's selection semantics, including accessory-name fallback.
  function matches(entry, sensor) {
    if (!entry || !sensor) return false;
    if (entry.uniqueId && sensor.uniqueId && entry.uniqueId === sensor.uniqueId) return true;
    const target = name(entry.sourceName);
    return Boolean(target && (target === name(sensor.sourceName) || target === name(sensor.accessoryName)));
  }
  function selection(config, sensor, sensors) {
    if (entries(config).some(entry => matches(entry, sensor))) return { reason: 'Already configured' };
    const entry = { sourceName: sensor.sourceName, enabled: true, offsetC: 0 };
    if (sensor.uniqueId) entry.uniqueId = sensor.uniqueId;
    // Existing runtime also matches by name; don't add a selector which would mirror another sensor.
    if (!name(entry.sourceName) || sensors.filter(other => matches(entry, other)).length !== 1) {
      return { reason: 'Ambiguous sensor name — rename the source before adding' };
    }
    return { entry };
  }
  function initialConfig() {
    return {
      platform: 'TempTile', name: 'Temperature Tile', connectionMode: 'ui_api', pollIntervalSeconds: 120,
      temperatureUnit: 'C',
      ui: { host: '127.0.0.1', port: 8581, https: false, authMode: 'credentials' },
      sensors: [],
    };
  }
  // Custom UI hosts hide the singular schema form until a config block exists.
  // Seed only an empty draft; never save it or change an existing config.
  async function ensureDraft(homebridge) {
    let blocks = await homebridge.getPluginConfig();
    if (!Array.isArray(blocks)) throw new Error('Homebridge returned an invalid configuration.');
    if (blocks.length === 0) {
      await homebridge.updatePluginConfig([initialConfig()]);
      blocks = await homebridge.getPluginConfig();
      if (!Array.isArray(blocks) || !blocks.length) throw new Error('Homebridge did not initialize the draft.');
    }
    // Re-show after the draft exists so the native schema form can render.
    homebridge.showSchemaForm();
    return blocks;
  }
  function add(blocks, sensor, sensors) {
    if (!Array.isArray(blocks) || blocks.length > 1) throw new Error('Use manual settings for multiple platform configurations.');
    const config = blocks[0] || initialConfig();
    const result = selection(config, sensor, sensors);
    if (!result.entry) throw new Error(result.reason);
    return [{ ...config, sensors: [...entries(config).filter(entry => name(entry?.sourceName) || name(entry?.uniqueId)), result.entry] }];
  }
  function missingCredentials(config) {
    return config?.connectionMode !== 'insecure_api' && config?.ui?.authMode === 'credentials' &&
      (!String(config.ui.username || '').trim() || !String(config.ui.password || '').trim());
  }
  function addMany(blocks, selected, sensors) {
    return selected.reduce((draft, sensor) => add(draft, sensor, sensors), blocks);
  }
  function configuredStatus(config, sensors, failure) {
    return entries(config).map(entry => {
      const title = entry?.displayName || entry?.sourceName || 'Unnamed sensor';
      const candidates = sensors.filter(sensor => matches(entry, sensor));
      const base = { title, sourceName: entry?.sourceName || '', uniqueId: entry?.uniqueId || '' };
      if (entry?.enabled === false) return { ...base, status: 'Disabled' };
      if (failure) return { ...base, status: 'Connection unavailable' };
      if (!candidates.length) return { ...base, status: 'Not reporting' };
      if (candidates.length > 1) return { ...base, status: 'Multiple matches' };
      const reading = candidates[0];
      // First configured match wins at runtime.
      if (entries(config).find(other => matches(other, reading)) !== entry) {
        return { ...base, status: 'Duplicate configuration' };
      }
      const offset = Number(entry?.offsetC);
      const temperatureC = reading.temperatureC + (Number.isFinite(offset) ? offset : 0);
      return { ...base, status: 'Available', temperatureC, humidity: reading.humidity, source: reading.source };
    });
  }
  function connection(config) {
    return { connectionMode: config?.connectionMode || 'ui_api', ui: config?.ui, insecure: config?.insecure };
  }
  return { matches, selection, add, addMany, missingCredentials, configuredStatus, entries, connection, initialConfig, ensureDraft };
});
