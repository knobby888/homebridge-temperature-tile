// Keep selection semantics identical for live tiles and recorded history.
interface SensorIdentity {
  uniqueId?: string;
  sourceName?: string;
  accessoryName?: string;
}

const name = (value: unknown): string => typeof value === 'string' ? value.trim().toLowerCase() : '';

export function matchesSensor(entry: SensorIdentity | null | undefined, sensor: SensorIdentity | null | undefined): boolean {
  if (!entry || !sensor) return false;
  if (entry.uniqueId && sensor.uniqueId && entry.uniqueId === sensor.uniqueId) return true;
  const target = name(entry.sourceName);
  return Boolean(target && (target === name(sensor.sourceName) || target === name(sensor.accessoryName)));
}
