import type { Logger } from 'homebridge';
import { MANUFACTURER_TAG } from './settings';

export interface DiscoveredTempSensor {
  id: string;
  sourceName: string;
  accessoryName?: string;
  uniqueId?: string;
  temperatureC: number;
  humidity?: number;
  source: 'ui_api' | 'insecure_api';
  manufacturer?: string;
}

export interface UiApiConfig {
  host?: string;
  port?: number;
  https?: boolean;
  authMode?: 'noauth' | 'credentials';
  username?: string;
  password?: string;
}

export interface InsecureApiConfig {
  host?: string;
  port?: number;
  pin?: string;
}

export interface ClientConfig {
  connectionMode: 'ui_api' | 'insecure_api' | 'hybrid';
  ui?: UiApiConfig;
  insecure?: InsecureApiConfig;
  debugLogging?: boolean;
}

interface UiServiceRecord {
  uniqueId?: string;
  iid?: number;
  type?: string;
  humanType?: string;
  serviceName?: string;
  accessoryInformation?: Record<string, string>;
  values?: Record<string, unknown>;
}

interface HapCharacteristic {
  type?: string;
  value?: unknown;
}

interface HapService {
  iid?: number;
  type?: string;
  characteristics?: HapCharacteristic[];
}

interface HapAccessory {
  aid?: number;
  services?: HapService[];
}

function normalizeUuid(raw?: string): string {
  if (!raw) {
    return '';
  }
  const upper = raw.toUpperCase();
  const shortMatch = upper.match(/^0*([0-9A-F]+)(?:-0000-1000-8000-0026BB765291)?$/);
  return shortMatch ? shortMatch[1] : upper;
}

function toFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

function getHapCharValue(service: HapService, shortUuid: string): unknown {
  const match = service.characteristics?.find((c) => normalizeUuid(c.type) === shortUuid);
  return match?.value;
}

export class HomebridgeSourceClient {
  private uiToken: string | null = null;
  private uiTokenExpiresAt = 0;

  constructor(
    private readonly log: Logger,
    private readonly config: ClientConfig,
  ) {}

  async fetchTemperatureSensors(): Promise<DiscoveredTempSensor[]> {
    if (this.config.connectionMode === 'ui_api') {
      return this.fetchFromUiApi();
    }
    if (this.config.connectionMode === 'insecure_api') {
      return this.fetchFromInsecureApi();
    }

    // Hybrid mode: prefer UI API (covers child bridges), fall back to insecure HAP API.
    try {
      const sensors = await this.fetchFromUiApi();
      if (sensors.length > 0) {
        return sensors;
      }
      this.log.warn('Homebridge UI API returned 0 temperature sensors; falling back to insecure API.');
    } catch (error) {
      this.log.warn('Homebridge UI API request failed (%s); falling back to insecure API.', String(error));
    }
    return this.fetchFromInsecureApi();
  }

  private getUiBaseUrl(): string {
    const host = this.config.ui?.host || '127.0.0.1';
    const port = this.config.ui?.port || 8581;
    const protocol = this.config.ui?.https ? 'https' : 'http';
    return `${protocol}://${host}:${port}`;
  }

  private async ensureUiToken(): Promise<string> {
    if (this.uiToken && Date.now() < this.uiTokenExpiresAt - 60_000) {
      return this.uiToken;
    }

    const baseUrl = this.getUiBaseUrl();
    const authMode = this.config.ui?.authMode || 'noauth';
    const endpoint = authMode === 'credentials' ? '/api/auth/login' : '/api/auth/noauth';
    const body =
      authMode === 'credentials'
        ? JSON.stringify({
            username: this.config.ui?.username || 'admin',
            password: this.config.ui?.password || '',
          })
        : undefined;

    const response = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body,
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      throw new Error(`UI auth failed (${response.status} ${response.statusText}) at ${endpoint}`);
    }

    const payload = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!payload.access_token) {
      throw new Error('Homebridge UI auth response did not include access_token');
    }

    this.uiToken = payload.access_token;
    const ttlSeconds = typeof payload.expires_in === 'number' ? payload.expires_in : 3600;
    this.uiTokenExpiresAt = Date.now() + ttlSeconds * 1000;
    return this.uiToken;
  }

  private async fetchFromUiApi(): Promise<DiscoveredTempSensor[]> {
    const baseUrl = this.getUiBaseUrl();
    const token = await this.ensureUiToken();

    let response = await fetch(`${baseUrl}/api/accessories`, {
      headers: { Authorization: `Bearer ${token}`, 'Cache-Control': 'no-cache, no-store' },
      signal: AbortSignal.timeout(10000),
    });

    if (response.status === 401) {
      // Token expired or rotated — refresh once.
      this.uiToken = null;
      const freshToken = await this.ensureUiToken();
      response = await fetch(`${baseUrl}/api/accessories`, {
        headers: { Authorization: `Bearer ${freshToken}`, 'Cache-Control': 'no-cache, no-store' },
        signal: AbortSignal.timeout(10000),
      });
    }

    if (!response.ok) {
      throw new Error(`GET /api/accessories failed (${response.status} ${response.statusText})`);
    }

    const services = (await response.json()) as UiServiceRecord[];
    if (!Array.isArray(services)) {
      throw new Error('Unexpected response format from /api/accessories');
    }

    // Index relative humidity values by parent accessory serial/name so we can attach them cleanly.
    const humidityByKey = new Map<string, number>();
    for (const svc of services) {
      const mfg = svc.accessoryInformation?.Manufacturer || '';
      if (mfg === MANUFACTURER_TAG) {
        continue;
      }
      const isHumidity =
        svc.type === 'HumiditySensor' ||
        svc.humanType === 'Humidity Sensor' ||
        normalizeUuid(svc.type) === '82';
      if (!isHumidity) {
        continue;
      }
      const hum = toFiniteNumber(svc.values?.CurrentRelativeHumidity);
      if (hum === undefined) {
        continue;
      }
      const serial = svc.accessoryInformation?.['Serial Number'];
      const accName = svc.accessoryInformation?.Name;
      if (serial) {
        humidityByKey.set(`serial:${serial}`, hum);
      }
      if (accName) {
        humidityByKey.set(`name:${accName.toLowerCase()}`, hum);
      }
    }

    const results: DiscoveredTempSensor[] = [];
    let unreadableTemperatures = 0;
    for (const svc of services) {
      const manufacturer = svc.accessoryInformation?.Manufacturer || '';
      // Never mirror our own generated accessories.
      if (manufacturer === MANUFACTURER_TAG) {
        continue;
      }

      const isTempSensor =
        svc.type === 'TemperatureSensor' ||
        svc.humanType === 'Temperature Sensor' ||
        normalizeUuid(svc.type) === '8A';
      if (!isTempSensor) {
        continue;
      }

      const tempC = toFiniteNumber(svc.values?.CurrentTemperature);
      if (tempC === undefined) {
        unreadableTemperatures++;
        continue;
      }

      const sourceName =
        svc.serviceName ||
        svc.accessoryInformation?.Name ||
        `Temperature Sensor ${svc.uniqueId || svc.iid || results.length + 1}`;

      const serial = svc.accessoryInformation?.['Serial Number'];
      const accName = svc.accessoryInformation?.Name;
      const humidity =
        (serial ? humidityByKey.get(`serial:${serial}`) : undefined) ??
        (accName ? humidityByKey.get(`name:${accName.toLowerCase()}`) : undefined);

      const id = svc.uniqueId || `ui:${sourceName}:${svc.iid ?? 0}`;

      results.push({
        id,
        sourceName,
        accessoryName: accName,
        uniqueId: svc.uniqueId,
        temperatureC: tempC,
        humidity,
        source: 'ui_api',
        manufacturer,
      });
    }

    if (this.config.debugLogging) {
      this.log.info('[Debug] UI API returned %d service(s), %d readable temperature sensor(s), %d temperature service(s) without a valid reading',
        services.length, results.length, unreadableTemperatures);
    }

    return results;
  }

  private async fetchFromInsecureApi(): Promise<DiscoveredTempSensor[]> {
    const host = this.config.insecure?.host || '127.0.0.1';
    const port = this.config.insecure?.port || 51826;
    const pin = this.config.insecure?.pin || '';

    const response = await fetch(`http://${host}:${port}/accessories`, {
      headers: pin ? { Authorization: pin } : undefined,
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok) {
      throw new Error(
        `GET /accessories failed (${response.status} ${response.statusText}). Ensure Homebridge runs with -I.`,
      );
    }

    const payload = (await response.json()) as { accessories?: HapAccessory[] };
    const accessories = payload.accessories || [];
    const results: DiscoveredTempSensor[] = [];

    for (const acc of accessories) {
      const aid = acc.aid ?? 0;
      const services = acc.services || [];

      const infoService = services.find((s) => normalizeUuid(s.type) === '3E');
      const manufacturer = String(getHapCharValue(infoService || {}, '20') ?? '');
      if (manufacturer === MANUFACTURER_TAG) {
        continue;
      }
      const accessoryName = String(getHapCharValue(infoService || {}, '23') ?? `Accessory ${aid}`);

      const humidityService = services.find((s) => normalizeUuid(s.type) === '82');
      const humidity = humidityService
        ? toFiniteNumber(getHapCharValue(humidityService, '10'))
        : undefined;

      for (const svc of services) {
        if (normalizeUuid(svc.type) !== '8A') {
          continue;
        }
        const tempC = toFiniteNumber(getHapCharValue(svc, '11'));
        if (tempC === undefined) {
          continue;
        }
        const serviceName = String(getHapCharValue(svc, '23') ?? accessoryName);
        results.push({
          id: `hap:${aid}:${svc.iid ?? 0}`,
          sourceName: serviceName || accessoryName,
          accessoryName,
          temperatureC: tempC,
          humidity,
          source: 'insecure_api',
          manufacturer,
        });
      }
    }

    if (this.config.debugLogging) {
      this.log.info('[Debug] Insecure HAP API discovered %d temperature sensor(s)', results.length);
    }

    return results;
  }
}
