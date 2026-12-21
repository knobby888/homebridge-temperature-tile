# Temperature Tile changelog

## Unreleased

- Establish the official source repository with a clean history and source-only commits, including a privacy check before validation and publication.

- Prepare for Homebridge verification: add source and support metadata, bundle the Apache 2.0 licence, and correct JSON Schema required fields without changing the settings layout.
- Keep a fresh unconfigured platform idle; catch unexpected Homebridge accessory errors and retry on the next poll without changing cached accessory identities or saved settings.
- Validate on supported Node.js releases with Homebridge 1.x and 2.x, audit runtime dependencies, and create versioned GitHub releases after npm publication and tag verification.

- Pause live settings sensor requests when the browser tab is hidden, stop on settings closure, and refresh on return. Background tile polling and on-demand history are unchanged.

- Remove the retired website, its build tooling and dependencies from the repository. Retain the native Homebridge settings UI and all plugin functionality.
- Share runtime and history sensor matching without changing existing selection rules, accessory identities or calibration. Keep the settings picker covered by regression tests.
- Simplify release workflows, verify the history and matching files are packaged, and allow up to three minutes for npm tag propagation.
- Update development and migration documentation for the single official package.

- Add optional local temperature and humidity history for selected sensors. Enable recording under Advanced; view 24-hour, 7-day and 30-day charts, including minimum, maximum and average.
- Record successful calibrated readings at most once per five-minute interval, without additional sensor requests. History survives restarts, shows gaps for missed readings and prunes expired daily files while recording.
- Keep history disabled by default, use append-only local storage with no new dependencies, and isolate storage failures from existing thermostat tiles, settings and cache identities.

## 1.0.7

- Prevent legacy global name suffixes, including “ Temp”, from being appended. Correct cached plugin-generated names in place while preserving existing accessory identities and explicitly chosen names.
- Simplify settings: hide Platform Name, global naming and target-temperature controls; default new configurations to Temperature Tile. Targets always mirror the latest calibrated reading, and previous fixed-target values are ignored.
- Move Connection to the top of the native settings form and eliminate empty None options while retaining explicit No Auth.
- Restore the native refresh and offline threshold sliders under Advanced. Default background refresh to 120 seconds for new or unconfigured installations; keep saved intervals unchanged.
- Preserve configured sensors, source connections, humidity, local discovery, and cached thermostat services; no automatic accessory reset is required.
- Use simple sequential beta numbering for future development, starting with 1.0.8-beta.1.

## 1.0.6

- Established the official Temperature Tile project baseline. All releases use `homebridge-temperature-tile` with stable and beta channels.
- Updated the README, package metadata, installation and rollback instructions. Existing sensor, thermostat, discovery, configuration and Apple Home accessory logic are unchanged from 1.0.5.

## 1.0.5

- Fixed fresh-install settings: create an unsaved default platform configuration when the settings modal first opens so Homebridge can render its native Connection and manual sensor form.
- Connection settings are expanded by default, with clearer first-run guidance. Existing configurations and selected sensors are never overwritten; no automatic saving, restart or discovery is performed.

## 1.0.4

- Published `homebridge-temperature-tile` under its official name to improve exact-name Homebridge discovery. The previous `homebridge-temp-tile` package remains available for rollback.
- Registered accessories under the installed npm package identity while retaining the `TempTile` config alias and read-only thermostat behavior.
- Includes the tested beta's startup sensor counts, live settings and migration logging fixes. Install only one of the two package names per Homebridge machine.

## 1.0.4-beta.50665999937.1

- Removed the repeated migration message caused by the obsolete Heater-Cooler config setting. Log only actual cached Heater-Cooler service migration; existing Thermostats, cache identities and settings are unchanged.

## 1.0.4-beta.50664765118.1

- Added a one-time startup log summary showing configured enabled and disabled sensor names and counts, the actual active temperature tile names and count after the first successful poll, missing enabled sensors, and retained cached tiles during an outage. Normal polling is unchanged.

## 1.0.3

- Renamed the display name to Temperature Tile and improved npm search metadata, including temperature and thermostat keywords.
- Added the local manual sensor picker, duplicate-selection protection and live temperature, humidity and availability cards.
- Removed automatic tile creation and the Tile Appearance selector: only explicitly enabled sensors are mirrored as read-only Thermostats.
- Preserved existing manual configurations, accessory identifiers and calibration. Cached Heater-Cooler accessories are migrated in place; temporary source outages do not reset valid cached readings.
- Made temperature the primary HomeKit service and corrected numeric HomeKit firmware revisions.
- Added a versioned changelog in Homebridge settings, updated the README and retained the independent beta channel for testing.

**Upgrade notice:** If upgrading from automatic selection, list every sensor you want to retain before updating. Unlisted sensors will no longer be mirrored.

## 1.0.3-beta.50662355819.1

- Added Temperature Tile search terms and the full display name to npm package metadata for improved Homebridge plugin discovery.

## 1.0.3-beta.50661585801.1

- Changed the display name to Temperature Tile. The npm package, platform identifier, manufacturer tag and existing tile identities are unchanged.
- Updated the README with installation, beta testing, manual sensor selection and remote Raspberry Pi setup instructions.

## 1.0.3-beta.50660033350.1

- Added a manual sensor picker directly in Homebridge settings. Search local temperature sensors and add only the selected source to the unsaved configuration.
- Added live status cards with calibrated temperature, humidity when available, and disabled, missing, ambiguous or unavailable status. Refreshes while the settings are open.
- Existing manual settings, accessory identifiers, thermostat services, cache migration and background polling are unchanged.

## 1.0.3-beta.50658293681.1

- Removed the Tile Appearance selector. All tiles are now read-only Thermostats; existing Heater-Cooler configurations are migrated automatically without changing accessory UUIDs.
- Kept temperature units, humidity, target lock behaviour and naming settings under Advanced.

## 1.0.3-beta.50657250478.1

- Migrate cached temperature services before Homebridge publishes the bridge when switching between Thermostat and Heater-Cooler, preserving accessory UUIDs.
- Remove obsolete standalone humidity services when changing to Thermostat or disabling humidity; keep temperature primary.
- Retain selected cached tiles during temporary source outages without resetting the last successful reading time.

## 1.0.3-beta.50654623104.1

- Explicitly designate the thermostat or heater-cooler as the primary HomeKit service so humidity cannot be chosen as the main tile.
- Use a HomeKit-compatible numeric firmware revision while keeping the exact npm beta version in Homebridge release notes.

## 1.0.3-beta.50653226498.1

- Added release notes and a changelog bundled with every update.
- Show the installed version and latest release notes in TempTile's local Homebridge settings.

## 1.0.3-beta.50652274093.1

### Changed
- Removed automatic sensor tile creation and the automatic exclusion pattern.
- Simplified Homebridge settings: manual temperature sensors first, with separate connection, appearance and advanced sections.
- Existing enabled manual sensors retain their names, calibration, and accessory identities.

### Upgrade note
- If you used automatic selection, list every sensor you want to keep before upgrading. Unlisted sensors will no longer be mirrored.

## 1.0.3-beta.50651581258.1

- Added the separate npm beta channel for the test branch, with unique version numbers and automatic validation before publishing.
- The displayed firmware version now matches the installed npm package.

## 1.0.2

- Corrected plugin version numbering.
- Prevented overlapping sensor polling and cleaned up polling timers on shutdown.

## 1.0.1

- Initial published temperature tile functionality: read-only thermostat or heater-cooler tiles, local sensor polling, manual sensor configuration, and optional humidity and calibration.
