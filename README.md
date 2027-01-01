# Temperature Tile

> **Official package:** `homebridge-temperature-tile`. Current stable release: **1.0.10**.

[![npm stable version](https://img.shields.io/npm/v/homebridge-temperature-tile)](https://www.npmjs.com/package/homebridge-temperature-tile)

**Show your existing temperature sensors as large, read-only tiles on the Apple Home main screen.**

Temperature Tile is a Homebridge plugin that mirrors existing temperature sensors as Thermostat accessories, so you can pin their current readings to Apple Home without opening the Climate summary. It does not control your heating or cooling system.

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
- Read-only Thermostat tiles.
- Release notes in the settings UI.

Only sensors explicitly enabled in your sensor list are mirrored.

## What's new in 1.0.10

- Single-save first-time setup, clearer authentication instructions and multi-sensor selection.
- Removes empty sensor placeholders when adding discovered sensors. Existing accessory identities are preserved.

See the [changelog](https://github.com/knobby888/homebridge-temperature-tile/blob/main/plugin/CHANGELOG.md) for full release notes.

## Install

In **Plugins**, search for **Temperature Tile** or the exact package name `homebridge-temperature-tile`, then install it.

Alternatively, using the terminal on your Homebridge server:

```bash
sudo npm install -g homebridge-temperature-tile@latest
```

### Stable and beta updates

Use stable releases on your main Homebridge server and beta releases on your test server.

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

### Startup log

The Homebridge startup log lists enabled and disabled sensor names and counts. After the first successful sensor check, it reports the number and names of active temperature tiles and identifies any configured sensors that are not reporting. Later poll cycles do not repeat the startup summary.

## Configure in Homebridge

1. Open **Plugins → Temperature Tile → Settings**.
2. On first open, the beta presents the connection and sensor form immediately, as an unsaved draft named Temperature Tile. The platform name is hidden; existing custom platform names are preserved. Under **Connection**, the first section of the settings form, select the Homebridge UI REST API and enter the source Homebridge host and port if different from the defaults. Username & Password is the default for new installations: enter both credentials used to sign in to your Homebridge web interface. Select No Auth only if authentication is disabled.
3. Without saving or closing the settings, click **Find sensors**, tick one or more temperature sensors (or use **Select all shown**), then click **Add Selected Devices**, or use the manual sensor form below.
4. Optionally set each tile's own name, enablement and temperature offset. Temperature Tile uses the selected name without appending a suffix.
5. Click **Save** once and restart Homebridge or the affected child bridge as prompted.

**Older releases (1.0.9 and earlier):** if Connection is missing on first open, save the empty settings and reopen them. Enter the connection details, save, and reopen again before finding sensors. The beta removes these extra save-and-reopen steps.

### Temperature history (beta)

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

If the source Homebridge UI runs with authentication disabled, use **No Auth** instead. Prefer the UI REST API. The optional Insecure API and Hybrid choices require the source server to permit direct accessory access and are not needed for normal UI API operation. Do not expose Homebridge ports to the internet. The machine running Temperature Tile must be able to reach the source UI over your local network. The plugin connects to one source Homebridge server at a time; its child bridges are included when using the UI API.

## After updating Temperature Tile

If the child bridge restarts but no temperature readings appear, open Temperature Tile settings and select **Find sensors**. If your sensors are found but the running tiles are still unavailable, restart the **entire Homebridge service** once (not just the Temperature Tile child bridge). You do not need to delete accessories, reset the cache or re-enter your settings.

Starting with 1.0.11-beta.1, the plugin retries empty or failed startup discovery up to three times before returning to your normal refresh interval. Cached tiles are kept and the log explains when a full Homebridge restart may help. No automatic service restart is performed.

### Tile background (beta)

Under **Temperature sensors**, choose **Tile Background** for each sensor. **Dark (default)** keeps the existing thermostat-off appearance; **Light (experimental)** requests an enabled but idle virtual thermostat, which may produce a lighter tile in Apple Home. Save and restart the child bridge. Temperature and humidity readings remain real, the target mirrors the reading, and no heating or cooling equipment is controlled. Apple Home determines the actual colour; the option does not guarantee a white background. Select Dark again to restore the original appearance. No accessory cache reset is required.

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
- The test workflow validates the build, then publishes a sequential next-patch beta (for example, `1.0.10-beta.1`, `1.0.10-beta.2`) to the `beta` dist-tag only. The stable `latest` tag is not changed.
- After testing, bump `plugin/package.json` to the next stable version, finalize the changelog entry for that version, and promote the tested changes to `main`. The stable workflow validates and publishes only to `latest`. Sync `test` to the released `main` before beginning another development cycle.
- Approve any staged versions on npm if the registry requires maintainer review. A staged version is not live until its dist-tag is verified.
- Only the `main` and `test` branches are used for releases. All updates use `homebridge-temperature-tile`.

Licensed under [Apache-2.0](LICENSE).

## Security and privacy

Never upload real Homebridge configurations, credentials, caches or backups. See [security guidance](https://github.com/knobby888/homebridge-temperature-tile/blob/main/SECURITY.md) before sharing diagnostic information.
