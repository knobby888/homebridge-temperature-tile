# Temperature Tile changelog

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

