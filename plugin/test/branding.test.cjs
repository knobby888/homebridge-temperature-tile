const { test } = require('node:test');
const assert = require('node:assert/strict');
const manifest = require('../package.json');
const fs = require('node:fs');
const path = require('node:path');
const schema = require('../config.schema.json');
const settings = require('../dist/settings.js');

test('official package uses the manifest package name while preserving platform and manufacturer identities', () => {
  assert.equal(manifest.displayName, 'Temperature Tile');
  assert.equal(manifest.name, 'homebridge-temperature-tile');
  assert.equal(schema.pluginAlias, 'TempTile');
  assert.equal(schema.schema.properties.name.default, 'Temperature Tile');
  assert.equal(settings.PLUGIN_NAME, 'homebridge-temperature-tile');
  assert.equal(settings.PLATFORM_NAME, 'TempTile');
  assert.equal(settings.MANUFACTURER_TAG, 'TempTile Mirror');
});

test('plugin metadata includes the new display name and searchable terms', () => {
  assert.match(manifest.description, /^Temperature Tile\b/);
  for (const keyword of ['homebridge-plugin', 'temperature', 'tile', 'temperature-tile']) {
    assert.ok(manifest.keywords.includes(keyword));
  }
});

test('Homebridge entry point registers the existing configuration alias', () => {
  const entry = require('../dist/index.js');
  const { TempTilePlatform } = require('../dist/platform.js');
  const registered = [];
  entry({ registerPlatform: (...args) => registered.push(args) });
  assert.deepEqual(registered, [['TempTile', TempTilePlatform]]);
});

test('public documentation and npm search metadata use only Temperature Tile branding', () => {
  for (const file of ['README.md', 'CHANGELOG.md']) {
    const text = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.doesNotMatch(text, /\btemp[ -]?tile\b|homebridge-temp-tile/i);
    assert.doesNotMatch(text, /Migrating from the retired package/i);
  }
  assert.ok(!manifest.keywords.some(keyword => /^temp[ -]?tile$/i.test(keyword)));
});
