export const PLATFORM_NAME = 'TempTile';
// Homebridge associates cached and registered accessories with the installed npm package.
export const PLUGIN_NAME: string = require('../package.json').name;
export const MANUFACTURER_TAG = 'TempTile Mirror';
// Keep the exact npm release for diagnostics and release notes.
export const PLUGIN_VERSION: string = require('../package.json').version;

// HAP FirmwareRevision accepts numeric major.minor.patch, not npm prerelease labels.
export const HAP_FIRMWARE_VERSION = PLUGIN_VERSION.split(/[+-]/, 1)[0];
