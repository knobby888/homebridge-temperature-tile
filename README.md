# Temperature Tile

> **Official package:** `homebridge-temperature-tile`. Current stable release: **1.0.7**.

[![npm stable version](https://img.shields.io/npm/v/homebridge-temperature-tile)](https://www.npmjs.com/package/homebridge-temperature-tile)

**Show your existing temperature sensors as large, read-only tiles on the Apple Home main screen.**

Temperature Tile (formerly TempTile) is a Homebridge plugin that mirrors existing temperature sensors as Thermostat accessories, so you can pin their current readings to Apple Home without opening the Climate summary. It does not control your heating or cooling system.

## Features

- Pin temperature tiles directly to the Apple Home main view.
- Read-only thermostat tiles always mirror the current calibrated sensor temperature; target adjustments snap back.
- Optional humidity readings, where supported by the source sensor.
- Custom tile names, temperature calibration, Celsius or Fahrenheit, and adjustable polling (120 seconds by default). Adjust refresh and offline timing with the native sliders under **Advanced** at the bottom of plugin settings. Then use Homebridge Save.
- Supports sensors from Homebridge child bridges, including Zigbee2MQTT integrations.
- Works with a source Homebridge server on the same Raspberry Pi or another machine on your local network.
- Local operation only — no cloud account, external website or subscription.

### Sensor management

- **Manual sensor picker:** Find sensors, search by name and explicitly add the ones you want.
- **Live sensor status:** See temperature, humidity, availability and disabled or missing sensors in Homebridge settings. Readings are checked every 30 seconds while settings are open and the browser tab is visible. Checks pause when the tab is hidden, stop when settings close, and resume immediately when you return. This is independent of background tile polling and history recording.
- Prevents accidental duplicate or ambiguous selections.
- Thermostat-only tiles, with cached Heater-Cooler tiles migrated in place.
- Release notes in the settings UI.

**Upgrade notice:** Since version 1.0.3, Temperature Tile does not create tiles automatically. Only enabled entries in your sensor list are mirrored. If upgrading from an older version that used automatic selection, list all sensors you wish to keep before updating. Existing manual selections and accessory UUIDs are preserved.

## What's new in 1.0.7

- Cleaner native Homebridge settings with Connection first and Advanced timing controls at the bottom.
- Temperature is always mirrored; fixed target and unnecessary platform name settings are hidden or removed.
- No automatically appended “Temp” suffix. Existing cached tiles are updated without changing their identities.
- New installations refresh every 120 seconds by default. Existing refresh intervals, sensor selections and connection settings are preserved.

See the [changelog](https://github.com/knobby888/homebridge-temperature-tile/blob/main/plugin/CHANGELOG.md) for full release notes.

## Install

In **Plugins**, search for **Temperature Tile** or the exact package name `homebridge-temperature-tile`. New installations should use this package. If replacing the previous `homebridge-temp-tile` package, follow the migration instructions below.

Alternatively, using the terminal on your Homebridge server:

```bash
sudo npm install -g homebridge-temperature-tile@latest
```

### Stable and beta updates

There is only one active npm package. Use stable releases on your main Homebridge server and beta releases on your test server.

| Channel | GitHub branch | npm dist-tag |
| --- | --- | --- |
| Stable | `main` | `latest` |
| Beta | `test` | `beta` |

To install or update the beta on your test Homebridge server:

```bash
sudo npm install -g homebridge-temperature-tile@beta
sudo hb-service restart
```

To install, update to, or return to the stable release on a Homebridge server:

```bash
sudo npm install -g homebridge-temperature-tile@latest
sudo hb-service restart
```

You can also select a published version using Homebridge's plugin version selector. Back up your Homebridge configuration before changing versions.

### Migrating from the retired package

If you are already using `homebridge-temperature-tile`, no migration is required. If replacing `homebridge-temp-tile`, back up your Homebridge configuration and accessory cache, uninstall the old plugin, install `homebridge-temperature-tile`, reuse your `TempTile` platform settings and restart. Do not run both packages together. Apple Home may treat accessories as new when the installed package identity changes; you may need to re-pin tiles. The retired package is no longer distributed from npm. Keep your Homebridge backup and any locally saved installation package if you need to recover an earlier installation.

### Startup log

The Homebridge startup log lists enabled and disabled sensor names and counts. After the first successful sensor check, it reports the number and names of active temperature tiles and identifies any configured sensors that are not reporting. Later poll cycles do not repeat the startup summary.

## Configure in Homebridge

1. Open **Plugins → Temperature Tile → Settings** (older releases may display TempTile or the package name).
2. On first open, the connection and sensor form is initialized as an unsaved draft named Temperature Tile. The platform name is hidden; existing custom platform names are preserved. Under **Connection**, the first section of the settings form, select the Homebridge UI REST API and enter the source Homebridge host, port and authentication details.
3. Click **Find sensors**, search and choose a temperature sensor, then click **Add selected sensor**. Alternatively, use the manual sensor form below.
4. Optionally set each tile's own name, enablement and temperature offset. The hidden legacy name prefix remains compatible; any legacy global name suffix is ignored. Temperature Tile never automatically adds “Temp” to the selected name. Names already customized in Apple Home may need to be renamed there.
5. Click **Save** and restart Homebridge or the affected child bridge as prompted.

### Temperature history (1.0.8 beta)

History is optional and disabled by default. In Temperature Tile settings, open **Advanced**, enable **Record temperature and humidity history**, then save and restart Homebridge. Open the collapsed **Temperature history** panel below live sensor status to choose a recorded sensor and a 24-hour, 7-day or 30-day view. Temperature and available humidity have separate graphs with minimum, maximum and average readings. Select Refresh to read the latest saved data.

- History records calibrated temperatures from successful background polls, at most once per five-minute interval (longer refresh intervals mean fewer samples). It does not issue extra sensor requests, record cached offline values or invent missing data. Humidity is recorded when enabled and reported by the source.
- Readings persist in the Homebridge storage directory (`temperature-tile-history-v1`), not in the accessory cache. The view shows the most recent 30 days; whole daily files that fall outside retention are removed during recording. Stopping history stops writes and pruning; recording resumes on re-enable. No cloud account, database service or additional charting dependency is required.
- Changing source endpoints separates history; renaming a tile does not change existing accessory identity or the history of the same sensor. History uses the saved configuration and supports one Temperature Tile platform instance, just like the existing settings form.
- History is shown in Homebridge settings, not as a custom graph in Apple Home. It does not affect thermostat tile updates or require cache deletion.

### Source sensors on another Raspberry Pi

| Setting | Same Homebridge server | Another Homebridge server |
| --- | --- | --- |
| Host | `127.0.0.1` | The other Pi's LAN IP address |
| Port | `8581` by default | Its Homebridge UI port |
| Connection | Homebridge UI REST API | Homebridge UI REST API |
| Authentication | Source UI credentials | Source UI credentials |

If the source Homebridge UI runs with authentication disabled, use **No Auth** instead. Prefer the UI REST API. The legacy Insecure API and Hybrid choices are retained for existing installations; they depend on the source server permitting direct accessory access, and are not required for normal UI API operation. Do not expose Homebridge ports to the internet. The machine running Temperature Tile must be able to reach the source UI over your local network. Currently, the plugin connects to one source Homebridge server at a time; its child bridges are included when using the UI API.

## Example manual configuration

Add this platform block to the `platforms` array of your Homebridge `config.json`, or use the plugin settings form.

```json
{
  "platform": "TempTile",
  "name": "Temperature Tile",
  "connectionMode": "ui_api",
  "pollIntervalSeconds": 120,
  "temperatureUnit": "C",
  "includeHumidity": true,
  "ui": {
    "host": "127.0.0.1",
    "port": 8581,
    "https": false,
    "authMode": "credentials",
    "username": "YOUR_HOMEBRIDGE_UI_USERNAME",
    "password": "YOUR_PASSWORD"
  },
  "markOfflineOnStale": true,
  "staleAfterMinutes": 10,
  "sensors": [
    {
      "sourceName": "Front Room Temperature",
      "displayName": "Front Room",
      "enabled": true,
      "offsetC": 0
    }
  ]
}
```

Since 1.0.3, the legacy `discoveryMode` and `tileServiceType` settings have been ignored: only explicitly selected sensors are mirrored as read-only Thermostats.

The target temperature behavior and fixed setpoint controls have been removed. Existing fixed-target configurations automatically use the current temperature instead; the old values are ignored. No accessory reset is needed.

**Configuration compatibility:** The Homebridge `platform` identifier remains `TempTile`. Stable and beta releases of `homebridge-temperature-tile` share the same platform and accessory identities; no reconfiguration is required merely to switch channels.

## Pin a tile to Apple Home

1. Open the Apple Home app and locate the new tile in its room.
2. Open **Accessory Settings** and turn on **Include in Home View**.
3. Repeat for each temperature tile you want on the main screen.

Apple Home controls the layout and rendering of its tiles.

## Compatibility

- Homebridge 1.8 or newer; Homebridge UI is required for the UI REST API and settings picker.
- Node.js 18.20.4 or newer (use a version supported by your Homebridge installation).
- Apple Home on iPhone, iPad and Mac.

### Homebridge to Matter compatibility

Temperature Tile uses read-only HomeKit Thermostat services to display large tiles in Apple Home. If the separate [Homebridge to Matter](https://github.com/GELBAS/homebridge-to-matter) plugin reports a thermostat conversion error such as `presetTypes: Conformance "PRES": Matter does not allow you to set this attribute (135)`, use the following workaround:

1. Open **Plugins → Homebridge to Matter → Settings**.
2. Open **Accessory Filter**.
3. Add `Thermostat` to **Service Types (always excluded)**, keeping any existing exclusions.
4. Save and restart Homebridge.

This prevents the Matter converter from exporting the read-only thermostat tiles. Native HomeKit tiles continue to work through Homebridge, and ordinary temperature and humidity sensors remain eligible for Matter conversion, subject to your existing filters. No Temperature Tile reinstall, rollback or accessory cache reset is needed for this error.

**Important:** This filter also excludes genuine thermostats from Matter conversion. If you need those thermostats in Matter, check the converter's filtering options or report the conversion error to its maintainer instead of excluding the entire service type.

## Releases and support

- [Official npm package](https://www.npmjs.com/package/homebridge-temperature-tile)
- [Stable changelog](https://github.com/knobby888/homebridge-temperature-tile/blob/main/plugin/CHANGELOG.md)
- [Beta development changelog](https://github.com/knobby888/homebridge-temperature-tile/blob/test/plugin/CHANGELOG.md)
- [Report a problem or request a feature](https://github.com/knobby888/homebridge-temperature-tile/issues)

## Development and releases

The verification CI checks Node.js 22, 24 and 26 with Homebridge 2.x, plus a Homebridge 1.x compatibility job. Runtime dependencies are audited before publication. GitHub releases with version-specific changelogs are created after npm confirms the correct release channel. Beta releases are marked as prereleases.

The repository contains only the Homebridge plugin and its native local settings UI. Build and test from the `plugin` directory; there is no separate website to build.

```bash
cd plugin
npm install --no-audit --no-fund
npm run build
node --test test/*.test.cjs
npm pack --dry-run
```

- All development happens on `test`. Add changes under `## Unreleased` in `plugin/CHANGELOG.md` and leave `plugin/package.json` at the current stable version.
- The test workflow validates the build, then publishes a sequential next-patch beta (for example, `1.0.8-beta.1`, `1.0.8-beta.2`) to the `beta` dist-tag only. The previous long-numbered beta series is superseded by 1.0.7; new beta series use short sequential versions. The stable `latest` tag is not changed.
- After testing, bump `plugin/package.json` to the next stable version, finalize the changelog entry for that version, and promote the tested changes to `main`. The stable workflow validates and publishes only to `latest`. Sync `test` to the released `main` before beginning another development cycle.
- Approve any staged versions on npm if the registry requires maintainer review. A staged version is not live until its dist-tag is verified.
- Only the `main` and `test` branches are used for releases. All updates use `homebridge-temperature-tile`.

Licensed under [Apache-2.0](LICENSE).

## Security and privacy

Never upload real Homebridge configurations, credentials, caches or backups. See [security guidance](https://github.com/knobby888/homebridge-temperature-tile/blob/main/SECURITY.md) before sharing diagnostic information.
