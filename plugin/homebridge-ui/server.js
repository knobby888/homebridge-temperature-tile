// Runs only as Homebridge UI's local settings child process.
const { HomebridgeSourceClient } = require('../dist/homebridgeClient.js');
const noop = () => {};
const quietLog = { info: noop, warn: noop, error: noop, debug: noop };

async function start() {
  const { HomebridgePluginUiServer, RequestError } = await import('@homebridge/plugin-ui-utils');
  class SensorSettingsServer extends HomebridgePluginUiServer {
    constructor() {
      super();
      this.onRequest('/sensors', this.readSensors.bind(this));
      this.ready();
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
