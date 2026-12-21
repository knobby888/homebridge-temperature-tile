import type { CharacteristicValue, PlatformAccessory, Service } from 'homebridge';
import type { TempTilePlatform } from './platform';
import { MANUFACTURER_TAG, HAP_FIRMWARE_VERSION } from './settings';

export interface TileAccessoryContext {
  sourceId: string;
  sourceName: string;
  accessoryName?: string;
  displayName: string;
  uniqueId?: string;
  offsetC: number;
  lastTempC: number;
  lastHumidity?: number;
  lastUpdatedAt: number;
}

export class TempTileAccessory {
  private readonly primaryService: Service;

  constructor(
    private readonly platform: TempTilePlatform,
    private readonly accessory: PlatformAccessory<TileAccessoryContext>,
  ) {
    const { Characteristic, Service: HapService } = this.platform;
    const ctx = this.accessory.context;

    const info = this.accessory.getService(HapService.AccessoryInformation);
    if (info) {
      info
        .setCharacteristic(Characteristic.Manufacturer, MANUFACTURER_TAG)
        .setCharacteristic(Characteristic.Model, 'Thermostat Temp Tile')
        .setCharacteristic(Characteristic.SerialNumber, ctx.uniqueId || ctx.sourceId)
        .setCharacteristic(Characteristic.FirmwareRevision, HAP_FIRMWARE_VERSION);
    }

    // Existing Heater-Cooler configurations migrate in place to Thermostat.
    // Configure the replacement before removing the old cached service.
    const legacyHeaterCooler = this.accessory.getService(HapService.HeaterCooler);
    this.primaryService =
      this.accessory.getService(HapService.Thermostat) ||
      this.accessory.addService(HapService.Thermostat, ctx.displayName);

    const step = this.platform.options.allowDecimalTargetStep ? 0.1 : 0.5;
    const unitValue =
      this.platform.options.temperatureUnit === 'F'
        ? Characteristic.TemperatureDisplayUnits.FAHRENHEIT
        : Characteristic.TemperatureDisplayUnits.CELSIUS;

    this.primaryService.getCharacteristic(Characteristic.CurrentTemperature).setProps({
      minValue: -100,
      maxValue: 100,
      minStep: 0.1,
    });

    this.primaryService
      .getCharacteristic(Characteristic.TemperatureDisplayUnits)
      .updateValue(unitValue)
      .onSet(() => {
        setTimeout(() => {
          this.primaryService.updateCharacteristic(
            Characteristic.TemperatureDisplayUnits,
            unitValue,
          );
        }, 120);
      });

    // Thermostat locked to OFF so it appears as a clean temperature tile on the Home main page.
    this.primaryService
      .getCharacteristic(Characteristic.CurrentHeatingCoolingState)
      .updateValue(Characteristic.CurrentHeatingCoolingState.OFF);

    this.primaryService
      .getCharacteristic(Characteristic.TargetHeatingCoolingState)
      .setProps({
        validValues: [Characteristic.TargetHeatingCoolingState.OFF],
      })
      .updateValue(Characteristic.TargetHeatingCoolingState.OFF)
      .onSet(async () => {
        this.snapBackThermostatState();
      });

    this.primaryService
      .getCharacteristic(Characteristic.TargetTemperature)
      .setProps({
        minValue: -50,
        maxValue: 100,
        minStep: step,
      })
      .onSet(async (value: CharacteristicValue) => {
        if (this.platform.options.debugLogging) {
          this.platform.log.info(
            '[%s] Ignoring target temperature write (%s); snapping back to read-only value.',
            ctx.displayName,
            String(value),
          );
        }
        this.snapBackTargetTemperature();
      });

    // Initialise cached values without making an old reading appear freshly polled.
    this.applyReading(ctx.lastTempC, ctx.lastHumidity, false, false);

    // Set the new temperature service primary before removing obsolete services.
    this.primaryService.setPrimaryService(true);
    if (legacyHeaterCooler) {
      this.accessory.removeService(legacyHeaterCooler);
      // Report only a real cached-service migration, never the obsolete config setting.
      this.platform.log.info('Migrated cached Heater-Cooler tile to read-only Thermostat: %s',
        ctx.displayName.replace(/[\x00-\x1f\x7f]/g, ' '));
    }

    // Humidity is part of the Thermostat service, not a separate tile.
    const standaloneHumidity = this.accessory.getService(HapService.HumiditySensor);
    if (standaloneHumidity) {
      this.accessory.removeService(standaloneHumidity);
    }
    if (!this.platform.options.includeHumidity &&
        this.primaryService.testCharacteristic(Characteristic.CurrentRelativeHumidity)) {
      this.primaryService.removeCharacteristic(
        this.primaryService.getCharacteristic(Characteristic.CurrentRelativeHumidity),
      );
    }
  }

  private syncDisplayName(): void {
    const { Characteristic, Service: HapService } = this.platform;
    const name = this.accessory.context.displayName;
    if (this.accessory.displayName !== name || this.accessory._associatedHAPAccessory.displayName !== name) {
      // Newer Homebridge versions expose updateDisplayName. Older versions
      // serialize the wrapped HAP accessory, so keep both names in sync.
      const accessory = this.accessory as typeof this.accessory & { updateDisplayName?: (value: string) => void };
      if (typeof accessory.updateDisplayName === 'function') {
        accessory.updateDisplayName(name);
      } else {
        accessory.displayName = name;
        accessory._associatedHAPAccessory.displayName = name;
      }
    }
    const info = this.accessory.getService(HapService.AccessoryInformation);
    if (info && info.getCharacteristic(Characteristic.Name).value !== name) {
      info.updateCharacteristic(Characteristic.Name, name);
    }
    if (this.primaryService.displayName !== name) {
      this.primaryService.displayName = name;
    }
    if (this.primaryService.getCharacteristic(Characteristic.Name).value !== name) {
      this.primaryService.updateCharacteristic(Characteristic.Name, name);
    }
  }

  private getTargetTempValue(currentTempC: number): number {
    // Always mirror the calibrated sensor reading within HomeKit's target range.
    return Math.min(100, Math.max(-50, Number(currentTempC.toFixed(1))));
  }

  private snapBackThermostatState(): void {
    const { Characteristic } = this.platform;
    setTimeout(() => {
      this.primaryService.updateCharacteristic(
        Characteristic.TargetHeatingCoolingState,
        Characteristic.TargetHeatingCoolingState.OFF,
      );
      this.primaryService.updateCharacteristic(
        Characteristic.CurrentHeatingCoolingState,
        Characteristic.CurrentHeatingCoolingState.OFF,
      );
    }, 150);
  }

  private snapBackTargetTemperature(): void {
    const { Characteristic } = this.platform;
    setTimeout(() => {
      // A newer reading may arrive while waiting for the HomeKit write to finish.
      const restored = this.getTargetTempValue(this.accessory.context.lastTempC);
      this.primaryService.updateCharacteristic(Characteristic.TargetTemperature, restored);
    }, 150);
  }

  applyReading(tempC: number, humidity?: number, isStale = false, refreshTimestamp = true): void {
    const { Characteristic, api } = this.platform;
    const ctx = this.accessory.context;
    const adjusted = Number(Math.min(100, Math.max(-100, tempC)).toFixed(1));

    ctx.lastTempC = adjusted;
    if (humidity !== undefined) {
      ctx.lastHumidity = humidity;
    }
    if (!isStale && refreshTimestamp) {
      ctx.lastUpdatedAt = Date.now();
    }

    if (isStale && this.platform.options.markOfflineOnStale) {
      const noResponse = new api.hap.HapStatusError(
        api.hap.HAPStatus.SERVICE_COMMUNICATION_FAILURE,
      );
      this.primaryService.updateCharacteristic(Characteristic.CurrentTemperature, noResponse);
      return;
    }

    this.syncDisplayName();
    this.primaryService.updateCharacteristic(Characteristic.CurrentTemperature, adjusted);

    this.primaryService.updateCharacteristic(
      Characteristic.TargetTemperature,
      this.getTargetTempValue(adjusted),
    );
    this.primaryService.updateCharacteristic(
      Characteristic.CurrentHeatingCoolingState,
      Characteristic.CurrentHeatingCoolingState.OFF,
    );
    this.primaryService.updateCharacteristic(
      Characteristic.TargetHeatingCoolingState,
      Characteristic.TargetHeatingCoolingState.OFF,
    );

    if (this.platform.options.includeHumidity && humidity !== undefined) {
      const clampedHumidity = Math.min(100, Math.max(0, Math.round(humidity)));
      this.primaryService.updateCharacteristic(
        Characteristic.CurrentRelativeHumidity,
        clampedHumidity,
      );
    }
  }
}
