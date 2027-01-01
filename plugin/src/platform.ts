import type {
  API,
  Characteristic,
  DynamicPlatformPlugin,
  Logger,
  PlatformAccessory,
  PlatformConfig,
  Service,
} from 'homebridge';
import {
  HomebridgeSourceClient,
  type DiscoveredTempSensor,
  type InsecureApiConfig,
  type UiApiConfig,
} from './homebridgeClient';
import { TempTileAccessory, type TileAccessoryContext } from './sensorTileAccessory';
import { PLATFORM_NAME, PLUGIN_NAME } from './settings';
import { HistoryRecorder, type HistoryReading } from './history';
import { matchesSensor } from './sensorMatching';

export interface SensorOverrideConfig {
  sourceName: string;
  uniqueId?: string;
  displayName?: string;
  enabled?: boolean;
  offsetC?: number;
  tileBackground?: 'dark' | 'light';
}

export interface TempTilePlatformOptions {
  connectionMode: 'ui_api' | 'insecure_api' | 'hybrid';
  pollIntervalSeconds: number;
  temperatureUnit: 'C' | 'F';
  includeHumidity: boolean;
  namePrefix: string;
  markOfflineOnStale: boolean;
  staleAfterMinutes: number;
  allowDecimalTargetStep: boolean;
  debugLogging: boolean;
  sensors: SensorOverrideConfig[];
}

export class TempTilePlatform implements DynamicPlatformPlugin {
  public readonly Service: typeof Service;
  public readonly Characteristic: typeof Characteristic;
  public readonly options: TempTilePlatformOptions;

  private readonly cachedAccessories = new Map<string, PlatformAccessory<TileAccessoryContext>>();
  private readonly handlers = new Map<string, TempTileAccessory>();
  private readonly client: HomebridgeSourceClient;
  private history?: HistoryRecorder;
  private startupTimer?: NodeJS.Timeout;
  private pollTimer?: NodeJS.Timeout;
  private syncInProgress = false;
  private startupSummaryLogged = false;
  private startupUnavailableAttempts = 0;
  private shuttingDown = false;

  constructor(
    public readonly log: Logger,
    public readonly config: PlatformConfig,
    public readonly api: API,
  ) {
    this.Service = api.hap.Service;
    this.Characteristic = api.hap.Characteristic;

    this.options = {
      connectionMode: (config.connectionMode as TempTilePlatformOptions['connectionMode']) || 'ui_api',
      pollIntervalSeconds: Math.max(5, Number(config.pollIntervalSeconds) || 120),
      temperatureUnit: config.temperatureUnit === 'F' ? 'F' : 'C',
      includeHumidity: config.includeHumidity !== false,
      namePrefix: typeof config.namePrefix === 'string' ? config.namePrefix : '',
      markOfflineOnStale: config.markOfflineOnStale !== false,
      staleAfterMinutes: Math.max(1, Number(config.staleAfterMinutes) || 10),
      allowDecimalTargetStep: config.allowDecimalTargetStep !== false,
      debugLogging: Boolean(config.debugLogging),
      sensors: Array.isArray(config.sensors)
        ? (config.sensors as SensorOverrideConfig[]).filter(entry => entry && typeof entry === 'object' && !Array.isArray(entry))
        : [],
    };

    this.client = new HomebridgeSourceClient(log, {
      connectionMode: this.options.connectionMode,
      ui: config.ui as UiApiConfig | undefined,
      insecure: config.insecure as InsecureApiConfig | undefined,
      debugLogging: this.options.debugLogging,
    });

    // History is opt-in and isolated from the normal polling and accessory lifecycle.
    if (config.historyEnabled === true) {
      try {
        this.history = new HistoryRecorder(api.user.storagePath(), { connectionMode: this.options.connectionMode,
          ui: config.ui as UiApiConfig | undefined, insecure: config.insecure as InsecureApiConfig | undefined }, () => this.log.warn('Temperature history could not be saved; tiles are unaffected.'));
      } catch {
        this.log.warn('Temperature history could not be initialized; tiles are unaffected.');
      }
    }

    this.api.on('didFinishLaunching', () => {
      this.log.info('Starting Temperature Tile (%s source)...', this.options.connectionMode);
      this.logStartupConfiguration();
      if (config.discoveryMode === 'auto') {
        this.log.warn('Automatic tile creation has been removed. Only enabled sensors in the configured sensor list will be mirrored.');
      }
      if (this.options.sensors.length === 0) {
        this.log.info('No sensors configured. Add the sensors you want to mirror in TempTile settings.');
        // A fresh, empty platform has nothing to poll. Keep the existing reconciliation
        // path for previously cached tiles so deselection and outage behaviour stay intact.
        if (!this.cachedAccessories.size) {
          this.logStartupReadingSummary(0, new Set(), new Set());
          return;
        }
      }
      // Small initial delay lets sibling plugins & child bridges finish publishing sensors.
      this.scheduleStartupPoll(3000);
    });

    this.api.on('shutdown', () => {
      this.shuttingDown = true;
      if (this.startupTimer) {
        clearTimeout(this.startupTimer);
        this.startupTimer = undefined;
      }
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = undefined;
      }
    });
  }

  // One poll at a time; the regular interval begins only after the short
  // startup recovery window. Never restart Homebridge or change its settings.
  private scheduleStartupPoll(delayMs: number): void {
    this.startupTimer = setTimeout(async () => {
      this.startupTimer = undefined;
      await this.syncSensors();
      if (this.shuttingDown) {
        return;
      }
      if (!this.startupSummaryLogged && this.startupUnavailableAttempts > 0 && this.startupUnavailableAttempts <= 3) {
        this.scheduleStartupPoll(Math.min(10_000, this.options.pollIntervalSeconds * 1000));
      } else {
        this.pollTimer = setInterval(() => {
          void this.syncSensors();
        }, this.options.pollIntervalSeconds * 1000);
      }
    }, delayMs);
  }

  private noteUnavailableStartup(reason: string): void {
    if (this.startupSummaryLogged) {
      return;
    }
    this.startupUnavailableAttempts++;
    if (this.startupUnavailableAttempts === 1) {
      this.log.warn('Startup live sensor check unavailable (%s); %d cached tile(s) retained. Retrying shortly.',
        reason, this.cachedAccessories.size);
    } else if (this.startupUnavailableAttempts === 4) {
      this.log.warn('Temperature sensors are still unavailable after startup retries. Check Find sensors in Temperature Tile settings. If it finds sensors but tiles remain unavailable after an update, restart the entire Homebridge service, not just this child bridge. Cached tiles are retained; normal polling will continue.');
    }
  }

  configureAccessory(accessory: PlatformAccessory): void {
    const cached = accessory as PlatformAccessory<TileAccessoryContext>;
    this.cachedAccessories.set(cached.UUID, cached);

    // Homebridge calls configureAccessory before publishing restored accessories.
    // Rebuild the selected service and primary flag here, not after the first poll.
    const ctx = cached.context;
    if (!ctx || !Number.isFinite(ctx.lastTempC) || typeof ctx.displayName !== 'string' || !ctx.displayName.trim() || typeof ctx.sourceName !== 'string') {
      return;
    }
    try {
      const override = this.findOverride(ctx);
      if (override && override.enabled !== false) {
        ctx.displayName = this.formatDisplayName(this.overrideName(override, ctx.sourceName));
      }
      ctx.tileBackground = override?.tileBackground === 'light' ? 'light' : 'dark';
      this.handlers.set(cached.UUID, new TempTileAccessory(this, cached));
    } catch (error) {
      this.log.warn('Unable to restore cached temperature tile %s; will retry on the first poll: %s',
        cached.displayName, String(error));
    }
  }

  private findOverride(sensor: Pick<DiscoveredTempSensor, 'uniqueId' | 'sourceName' | 'accessoryName'>): SensorOverrideConfig | undefined {
    return this.options.sensors.find((entry) => matchesSensor(entry, sensor));
  }

  private overrideName(override: SensorOverrideConfig, fallback: string): string {
    return typeof override.displayName === 'string' && override.displayName ? override.displayName : fallback;
  }

  private formatDisplayName(baseName: string): string {
    const combined = `${this.options.namePrefix}${baseName.trim()}`.trim();
    return combined || baseName.trim();
  }

  // Display-only logging. Never modify the configured sensor or accessory names.
  private logName(value: unknown): string {
    return (typeof value === 'string' ? value : '')
      .replace(/[\x00-\x1f\x7f]/g, ' ').trim() || '(unnamed sensor)';
  }

  private configuredSensorName(entry: SensorOverrideConfig): string {
    return this.logName(entry.displayName || entry.sourceName || entry.uniqueId);
  }

  private logStartupConfiguration(): void {
    const enabled = this.options.sensors.filter((entry) => entry.enabled !== false);
    const disabled = this.options.sensors.filter((entry) => entry.enabled === false);
    this.log.info('Configured temperature sensors: %d enabled, %d disabled.', enabled.length, disabled.length);
    if (enabled.length) {
      this.log.info('Enabled sensors: %s', enabled.map((entry) => this.configuredSensorName(entry)).join(', '));
    }
    if (disabled.length) {
      this.log.info('Disabled sensors: %s', disabled.map((entry) => this.configuredSensorName(entry)).join(', '));
    }
  }

  private logStartupReadingSummary(
    discoveredCount: number,
    activeUuids: Set<string>,
    matchedOverrides: Set<SensorOverrideConfig>,
  ): void {
    // Log only after the first successful normal poll and cache reconciliation.
    this.startupSummaryLogged = true;
    const names = [...activeUuids].map((uuid) => this.logName(this.cachedAccessories.get(uuid)?.context?.displayName));
    this.log.info('Startup complete: %d active temperature tile(s) from %d readable temperature source(s).',
      activeUuids.size, discoveredCount);
    this.log.info('Active tiles: %s', names.length ? names.join(', ') : 'none');
    const missing = this.options.sensors.filter((entry) => entry.enabled !== false && !matchedOverrides.has(entry));
    if (missing.length) {
      this.log.warn('Enabled sensors not reporting (%d): %s', missing.length,
        missing.map((entry) => this.configuredSensorName(entry)).join(', '));
    }
    const cachedWithoutReading = this.cachedAccessories.size - activeUuids.size;
    if (cachedWithoutReading > 0) {
      this.log.info('Retained cached tiles without a live reading: %d.', cachedWithoutReading);
    }
  }

  private async syncSensors(): Promise<void> {
    if (this.syncInProgress) {
      if (this.options.debugLogging) {
        this.log.debug('Skipping TempTile poll because the previous poll is still running.');
      }
      return;
    }
    this.syncInProgress = true;
    try {
      await this.performSyncSensors();
    } catch (error) {
      // Timer-driven calls must never reject if a Homebridge accessory operation fails.
      this.log.error('Unable to update temperature tiles; will retry on the next poll: %s', String(error));
    } finally {
      this.syncInProgress = false;
    }
  }

  private async performSyncSensors(): Promise<void> {
    let discovered: DiscoveredTempSensor[];
    try {
      discovered = await this.client.fetchTemperatureSensors();
    } catch (error) {
      this.log.error('Unable to poll Homebridge sensors: %s', String(error));
      this.markStaleIfNeeded(new Set());
      void this.history?.capture([]);
      this.noteUnavailableStartup('source request failed');
      return;
    }

    // A successful HTTP response can still contain no readable temperature
    // services, especially while Homebridge is recovering after an update.
    // Do not announce startup success or reconcile the cache from that response.
    if (!this.startupSummaryLogged && discovered.length === 0 &&
        this.options.sensors.some(entry => entry.enabled !== false)) {
      this.markStaleIfNeeded(new Set());
      void this.history?.capture([]);
      this.noteUnavailableStartup('no readable temperature sources');
      return;
    }

    const historyReadings: HistoryReading[] = [];
    const activeUuids = new Set<string>();
    const observedUuids = new Set<string>();
    const startupMatches = this.startupSummaryLogged ? undefined : new Set<SensorOverrideConfig>();

    for (const sensor of discovered) {
      const sensorKey = sensor.uniqueId || sensor.sourceName;
      const uuid = this.api.hap.uuid.generate(`temptile:${sensorKey}`);
      observedUuids.add(uuid);
      const override = this.findOverride(sensor);

      // Never create tiles for unconfigured sensors, even with a legacy auto setting.
      if (!override || override.enabled === false) {
        continue;
      }

      startupMatches?.add(override);
      const offsetC = Number.isFinite(Number(override?.offsetC)) ? Number(override?.offsetC) : 0;
      const adjustedTempC = sensor.temperatureC + offsetC;
      const displayName = this.formatDisplayName(this.overrideName(override, sensor.sourceName));
      activeUuids.add(uuid);

      const existing = this.cachedAccessories.get(uuid);
      if (existing) {
        existing.context.displayName = displayName;
        existing.context.sourceName = sensor.sourceName;
        existing.context.accessoryName = sensor.accessoryName;
        existing.context.offsetC = offsetC;
        existing.context.tileBackground = override.tileBackground === 'light' ? 'light' : 'dark';
        let handler = this.handlers.get(uuid);
        if (!handler) {
          // Incomplete older caches can only be initialised after a live reading.
          existing.context.lastTempC = adjustedTempC;
          if (sensor.humidity !== undefined) {
            existing.context.lastHumidity = sensor.humidity;
          }
          handler = new TempTileAccessory(this, existing);
          this.handlers.set(uuid, handler);
        }
        handler.applyReading(adjustedTempC, sensor.humidity, false);
        this.api.updatePlatformAccessories([existing]);
      } else {
        this.log.info('Adding main-page temperature tile: %s (%s)', displayName, sensor.sourceName);
        const accessory = new this.api.platformAccessory<TileAccessoryContext>(displayName, uuid);
        accessory.context = {
          sourceId: sensor.id,
          sourceName: sensor.sourceName,
          accessoryName: sensor.accessoryName,
          displayName,
          uniqueId: sensor.uniqueId,
          offsetC,
          tileBackground: override.tileBackground === 'light' ? 'light' : 'dark',
          lastTempC: adjustedTempC,
          lastHumidity: sensor.humidity,
          lastUpdatedAt: Date.now(),
        };
        const handler = new TempTileAccessory(this, accessory);
        // Track only accessories that Homebridge successfully registered, allowing a
        // failed registration to retry instead of becoming a phantom cached tile.
        this.api.registerPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
        this.handlers.set(uuid, handler);
        this.cachedAccessories.set(uuid, accessory);
      }
      if (this.history) {
        historyReadings.push({ uniqueId: sensor.uniqueId, sourceName: sensor.sourceName, accessoryName: sensor.accessoryName,
          displayName, temperatureC: adjustedTempC, humidity: this.options.includeHumidity ? sensor.humidity : undefined });
      }
    }

    this.markStaleIfNeeded(activeUuids);

    // A restored handler does not imply the sensor is still selected. Remove
    // positively excluded sensors, but retain configured tiles during outages.
    for (const [uuid, accessory] of this.cachedAccessories.entries()) {
      if (activeUuids.has(uuid)) {
        continue;
      }
      const cachedOverride = accessory.context ? this.findOverride(accessory.context) : undefined;
      // Old caches did not store the source accessory alias. When the source is
      // unavailable and a manual name could be that alias, defer removal until
      // the source can be matched rather than risking loss of its HomeKit tile.
      const possibleLegacyAlias = !!accessory.context && !accessory.context.accessoryName && !cachedOverride &&
        this.options.sensors.some((entry) => entry.enabled !== false && !entry.uniqueId &&
          typeof entry.sourceName === 'string' && Boolean(entry.sourceName.trim()));
      const retain = !observedUuids.has(uuid) &&
        ((cachedOverride && cachedOverride.enabled !== false) || possibleLegacyAlias);
      if (!retain) {
        this.log.info('Removing unselected cached tile: %s', accessory.displayName);
        this.api.unregisterPlatformAccessories(PLUGIN_NAME, PLATFORM_NAME, [accessory]);
        this.cachedAccessories.delete(uuid);
        this.handlers.delete(uuid);
      }
    }
    if (startupMatches) {
      this.logStartupReadingSummary(discovered.length, activeUuids, startupMatches);
    }
    void this.history?.capture(historyReadings);
  }

  private markStaleIfNeeded(activeUuids: Set<string>): void {
    if (!this.options.markOfflineOnStale) {
      return;
    }
    const staleMs = this.options.staleAfterMinutes * 60_000;
    const now = Date.now();
    for (const [uuid, accessory] of this.cachedAccessories.entries()) {
      if (activeUuids.has(uuid)) {
        continue;
      }
      const elapsed = now - (accessory.context.lastUpdatedAt || 0);
      if (elapsed >= staleMs) {
        this.handlers.get(uuid)?.applyReading(accessory.context.lastTempC, accessory.context.lastHumidity, true);
      }
    }
  }
}
