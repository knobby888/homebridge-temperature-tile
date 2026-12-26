// Runs only as Homebridge UI's local settings child process.
const { HomebridgeSourceClient } = require('../dist/homebridgeClient.js');
const { readHistory } = require('../dist/history.js');
const { readFile } = require('node:fs/promises');
const noop = () => {};
const quietLog = { info: noop, warn: noop, error: noop, debug: noop };

async function start() {
  const { HomebridgePluginUiServer, RequestError } = await import('@homebridge/plugin-ui-utils');
  class SensorSettingsServer extends HomebridgePluginUiServer {
    constructor() {
      super();
      this.onRequest('/sensors', this.readSensors.bind(this));
      this.onRequest('/history', this.getHistory.bind(this));
      this.ready();
    }

    async getHistory(payload) {
      try {
        // Use the saved local configuration, not the unsaved sensor picker draft.
        if (!this.homebridgeStoragePath || !this.homebridgeConfigPath) throw new Error('Missing Homebridge paths');
        const saved = JSON.parse(await readFile(this.homebridgeConfigPath, 'utf8'));
        const platforms = (saved.platforms || []).filter(block => block.platform === 'TempTile');
        if (platforms.length > 1) throw new Error('History requires a single Temperature Tile configuration');
        return await readHistory(this.homebridgeStoragePath, platforms[0] || {}, payload?.hours, payload?.sensorKey);
      } catch {
        throw new RequestError('Cannot read local temperature history. Check the saved settings and storage permissions.');
      }
    }

    async readSensors(payload) {
      const config = payload || {};
      const connectionMode = config.connectionMode || 'ui_api';
      if (!['ui_api', 'insecure_api', 'hybrid'].includes(connectionMode)) {
        throw new RequestError('Choose a valid sensor connection in the settings below.');
      }
      const options = { connectionMode, ui: config.ui, insecure: config.insecure, debugLogging: false };
      // Reuse the API token across refreshes, but never log or return credentials.
      const key = JSON.stringify(options);
      if (key !== this.connectionKey) {
        this.connectionKey = key;
        this.client = new HomebridgeSourceClient(quietLog, options);
      }
      const client = this.client;
      try {
        const sensors = await client.fetchTemperatureSensors();
        return { sensors, checkedAt: Date.now() };
      } catch {
        throw new RequestError('Cannot read sensors. Check the Homebridge connection and authentication below.');
      }
    }
  }
  new SensorSettingsServer();
}

start().catch(() => {
  console.error('TempTile sensor settings server could not start.');
  process.exitCode = 1;
});
