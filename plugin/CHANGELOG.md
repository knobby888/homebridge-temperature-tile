# Temperature Tile changelog

## Unreleased

- Add an optional per-sensor Tile Background setting (Dark or experimental Light). Light requests an enabled, idle thermostat without controlling heating or changing readings, services or accessory identities. Apple Home determines the actual colour.

- Retry empty or failed startup discovery up to three times at short intervals before resuming the configured polling interval. Keep cached tiles, settings and history intact; log startup completion only after a readable response when sensors are enabled.
- Add a clear recovery hint for the child-bridge-only restart issue after upgrades, request uncached UI API responses and add debug service counts without exposing credentials.

## 1.0.10

- Remove empty sensor placeholders when adding discovered sensors, preserving existing named and ID-based selectors.

- Default new setups to Username & Password, explain required login details and prevent discovery with missing credentials.
- Add multiple sensors in one operation with checkboxes, select all shown, deselect all and duplicate protection.
- Allow ten minutes for beta npm tag verification.

- Fix fresh installations: display the same connection, sensor and advanced settings immediately using Homebridge’s standalone schema form. Discover and add sensors using unsaved connection details, then save once.
- Wait for pending connection edits before explicit sensor scans and preserve existing configurations, accessory identities, history and background polling. No automatic discovery or saving.

## 1.0.9

- Establish the official source repository with a clean history and source-only commits, including a privacy check before validation and publication.

- Prepare for Homebridge verification: add source and support metadata, bundle the Apache 2.0 licence, and correct JSON Schema required fields without changing the settings layout.
- Keep a fresh unconfigured platform idle; catch unexpected Homebridge accessory errors and retry on the next poll without changing cached accessory identities or saved settings.
- Validate on supported Node.js releases with Homebridge 1.x and 2.x, audit runtime dependencies, and create versioned GitHub releases after npm publication and tag verification.

- Pause live settings sensor requests when the browser tab is hidden, stop on settings closure, and refresh on return. Background tile polling and on-demand history are unchanged.

- Keep the repository focused on the local Homebridge plugin and native settings UI.
- Share runtime and history sensor matching without changing existing selection rules, accessory identities or calibration. Keep the settings picker covered by regression tests.
- Simplify release workflows, verify the history and matching files are packaged, and allow up to three minutes for npm tag propagation.
- Updated development documentation.

- Add optional local temperature and humidity history for selected sensors. Enable recording under Advanced; view 24-hour, 7-day and 30-day charts, including minimum, maximum and average.
- Record successful calibrated readings at most once per five-minute interval, without additional sensor requests. History survives restarts, shows gaps for missed readings and prunes expired daily files while recording.
- Keep history disabled by default, use append-only local storage with no new dependencies, and isolate storage failures from existing thermostat tiles, settings and cache identities.

## 1.0.8

- Simplify public documentation and search metadata for Temperature Tile.
- No changes to sensor polling, connections, settings or existing accessory identities.

## 1.0.7

- Prevent legacy global name suffixes, including “ Temp”, from being appended. Correct cached plugin-generated names in place while preserving existing accessory identities and explicitly chosen names.
- Simplify settings: hide Platform Name, global naming and target-temperature controls; default new configurations to Temperature Tile. Targets always mirror the latest calibrated reading, and previous fixed-target values are ignored.
- Move Connection to the top of the native settings form and eliminate empty None options while retaining explicit No Auth.
- Restore the native refresh and offline threshold sliders under Advanced. Default background refresh to 120 seconds for new or unconfigured installations; keep saved intervals unchanged.
- Preserve configured sensors, source connections, humidity, local discovery, and cached thermostat services; no automatic accessory reset is required.
- Simple sequential beta version numbers.

## 1.0.6

- Stable and beta release channels for Temperature Tile.
- Improved documentation, package metadata and installation instructions.

## 1.0.5

- Fixed fresh-install settings: create an unsaved default platform configuration when the settings modal first opens so Homebridge can render its native Connection and manual sensor form.
- Connection settings are expanded by default, with clearer first-run guidance. Existing configurations and selected sensors are never overwritten; no automatic saving, restart or discovery is performed.

## 1.0.4

- Improved discovery of Temperature Tile in Homebridge's plugin search.
- Read-only thermostat tiles and stable accessory identities.
- Startup sensor counts and live sensor settings.

