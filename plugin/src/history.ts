import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { matchesSensor } from './sensorMatching';

const DAY = 86_400_000;
export const HISTORY_INTERVAL = 300_000;
const RETENTION = 30 * DAY;
const DAY_FILE = /^\d{4}-\d{2}-\d{2}\.jsonl$/;
const dir = (storage: string) => join(storage, 'temperature-tile-history-v1');
const digest = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const dayFile = (at: number) => new Date(at).toISOString().slice(0, 10) + '.jsonl';

interface HistoryConfig {
  historyEnabled?: boolean;
  connectionMode?: string;
  ui?: { host?: string; port?: number; https?: boolean };
  insecure?: { host?: string; port?: number };
  sensors?: { sourceName?: string; uniqueId?: string; displayName?: string; enabled?: boolean }[];
  temperatureUnit?: string;
  pollIntervalSeconds?: number;
}

export interface HistoryReading {
  uniqueId?: string;
  sourceName: string;
  accessoryName?: string;
  displayName: string;
  temperatureC: number;
  humidity?: number;
}

interface StoredReading extends HistoryReading { key: string }
interface Batch { at: number; scope: string; readings: StoredReading[] }

function scope(config: HistoryConfig): string {
  const mode = config.connectionMode || 'ui_api';
  // No password, token or PIN is read or written. Different endpoints never share data.
  const ui = [config.ui?.host || '127.0.0.1', config.ui?.port || 8581, Boolean(config.ui?.https)];
  const insecure = [config.insecure?.host || '127.0.0.1', config.insecure?.port || 51826];
  return digest([mode, mode !== 'insecure_api' ? ui : null, mode !== 'ui_api' ? insecure : null]);
}

function normalize(reading: HistoryReading): StoredReading | undefined {
  if (!reading || typeof reading.sourceName !== 'string' || !Number.isFinite(reading.temperatureC)) return;
  const sourceName = reading.sourceName;
  const displayName = typeof reading.displayName === 'string' ? reading.displayName : sourceName;
  const accessoryName = typeof reading.accessoryName === 'string' ? reading.accessoryName : undefined;
  const uniqueId = typeof reading.uniqueId === 'string' ? reading.uniqueId : undefined;
  return {
    key: digest([uniqueId || sourceName]), sourceName, displayName: displayName || sourceName,
    accessoryName, uniqueId, temperatureC: Math.round(reading.temperatureC * 100) / 100,
    ...(Number.isFinite(reading.humidity) && reading.humidity! >= 0 && reading.humidity! <= 100
      ? { humidity: Math.round(reading.humidity! * 100) / 100 } : {}),
  };
}

function missing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
}

async function days(storage: string): Promise<string[]> {
  try {
    return (await fs.readdir(dir(storage), { withFileTypes: true }))
      .filter(entry => entry.isFile() && DAY_FILE.test(entry.name)).map(entry => entry.name).sort();
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
}

async function batches(storage: string, name: string): Promise<Batch[]> {
  let raw: string;
  try { raw = await fs.readFile(join(dir(storage), name), 'utf8'); }
  catch (error) { if (missing(error)) return []; throw error; }
  const result: Batch[] = [];
  for (const line of raw.split('\n')) {
    try {
      const value = JSON.parse(line) as Batch;
      if (value && Number.isFinite(value.at) && typeof value.scope === 'string' && Array.isArray(value.readings)) {
        result.push(value);
      }
    } catch { /* An interrupted append or malformed line must not hide the rest of the history. */ }
  }
  return result;
}

async function prune(storage: string, now: number): Promise<void> {
  const cutoff = dayFile(now - RETENTION);
  for (const name of await days(storage)) {
    if (name < cutoff) {
      await fs.unlink(join(dir(storage), name)).catch(error => { if (!missing(error)) throw error; });
    }
  }
}

// One append-only daily journal per Homebridge installation. The reader never writes.
export class HistoryRecorder {
  private readonly scope: string;
  private lastBucket = -1;
  private lastDay = '';
  private prunedDay = '';
  private busy = false;
  private warned = false;

  constructor(private readonly storage: string, config: HistoryConfig, private readonly warn: () => void) {
    this.scope = scope(config);
  }

  async capture(readings: HistoryReading[], now = Date.now()): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const day = dayFile(now);
      if (this.prunedDay !== day) {
        await prune(this.storage, now);
        this.prunedDay = day;
      }
      if (!readings.length) return; // Missing or offline readings are never fabricated.
      const bucket = Math.floor(now / HISTORY_INTERVAL);
      if (bucket <= this.lastBucket) return;
      if (this.lastDay !== day) {
        const saved = await batches(this.storage, day);
        this.lastBucket = Math.max(this.lastBucket, ...saved.filter(batch => batch.scope === this.scope && batch.at <= now)
          .map(batch => Math.floor(batch.at / HISTORY_INTERVAL)));
        this.lastDay = day;
      }
      if (bucket <= this.lastBucket) return;
      const rows = new Map<string, StoredReading>();
      for (const reading of readings) {
        const row = normalize(reading);
        if (row) rows.set(row.key, row);
      }
      if (!rows.size) return;
      await fs.mkdir(dir(this.storage), { recursive: true, mode: 0o700 });
      // Start with a separator so a partial previous write cannot corrupt this batch.
      await fs.appendFile(join(dir(this.storage), day), '\n' + JSON.stringify({
        at: now, scope: this.scope, readings: [...rows.values()],
      }) + '\n', { encoding: 'utf8', mode: 0o600 });
      this.lastBucket = bucket;
      this.warned = false;
    } catch {
      if (!this.warned) {
        this.warned = true;
        try { this.warn(); } catch { /* Logging must not affect accessories either. */ }
      }
    } finally {
      this.busy = false;
    }
  }
}

function configured(reading: StoredReading, config: HistoryConfig) {
  const entries = Array.isArray(config.sensors) ? config.sensors : [];
  return entries.find(entry => matchesSensor(entry, reading));
}

export async function readHistory(storage: string, config: HistoryConfig, requestedHours: unknown,
  requestedKey: unknown, now = Date.now()) {
  const hours = requestedHours === 168 || requestedHours === 720 ? requestedHours : 24;
  const start = now - hours * 3_600_000;
  const base = { enabled: config.historyEnabled === true, start, end: now, hours,
    unit: config.temperatureUnit === 'F' ? 'F' : 'C',
    gapMs: Math.max(2 * HISTORY_INTERVAL, (Number(config.pollIntervalSeconds) || 120) * 2000) };
  const empty = { ...base, sensors: [], selectedKey: '', points: [] };
  if (!base.enabled) return empty;
  const targetScope = scope(config);
  const all = new Map<string, { label: string; points: Map<number, { at: number; temperatureC: number; humidity?: number }> }>();
  for (const file of await days(storage)) {
    if (file < dayFile(now - RETENTION) || file > dayFile(now)) continue;
    for (const batch of await batches(storage, file)) {
      if (batch.scope !== targetScope || batch.at < now - RETENTION || batch.at > now) continue;
      for (const stored of batch.readings) {
        const row = normalize(stored);
        if (!row) continue;
        const entry = configured(row, config);
        if (!entry || entry.enabled === false) continue;
        const label = entry.displayName || row.displayName || row.sourceName;
        const series = all.get(row.key) || { label, points: new Map() };
        series.label = label;
        all.set(row.key, series);
        if (batch.at >= start) {
          // Deduplicate by five-minute interval, including restarts or interrupted writes.
          series.points.set(Math.floor(batch.at / HISTORY_INTERVAL), {
            at: batch.at, temperatureC: row.temperatureC, humidity: row.humidity,
          });
        }
      }
    }
  }
  const sensors = [...all].map(([key, series]) => ({ key, label: series.label }))
    .sort((a, b) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
  const selectedKey = typeof requestedKey === 'string' && all.has(requestedKey) ? requestedKey : sensors[0]?.key || '';
  const points = [...(all.get(selectedKey)?.points.values() || [])].sort((a, b) => a.at - b.at);
  return { ...base, sensors, selectedKey, points };
}
