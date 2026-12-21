// Resolve the installed Homebridge API implementation instead of importing a
// version-specific internal path or accidentally using a different HAP library.
const path = require('node:path');
const { HomebridgeAPI } = require(path.join(path.dirname(require.resolve('homebridge')), 'api.js'));
const api = new HomebridgeAPI();
module.exports = { PlatformAccessory: api.platformAccessory, hap: api.hap, HomebridgeAPI };
