import type { Material } from "../assessment/evidence.ts";
import type { LocalClock } from "../time/clock.ts";

export type Reading = {
  id: string;
  objectId: string;
  /** Absolute instant (epoch ms) used for window membership and ordering. */
  at: number;
  /** The local wall time and offset the sensor operator saw and entered. */
  local?: LocalClock | null;
  celsius: number;
  humidity: number;
  location: string;
};
export type Explanation = {
  id: string;
  objectId: string;
  at: number;
  local?: LocalClock | null;
  text: string;
};

const limits = {
  "glazed-ceramic": { minC: 15, maxC: 28, minRH: 35, maxRH: 65 },
  paper: { minC: 16, maxC: 23, minRH: 40, maxRH: 55 },
} satisfies Record<Material, Record<string, number>>;

export function conditionLimits(material: Material) {
  return limits[material];
}

export function excursions(material: Material, reading: Reading): string[] {
  const { minC, maxC, minRH, maxRH } = conditionLimits(material);
  const flags: string[] = [];
  if (reading.celsius < minC || reading.celsius > maxC) flags.push("temperature");
  if (reading.humidity < minRH || reading.humidity > maxRH) flags.push("relative humidity");
  return flags;
}

export function validateReading(reading: Reading): void {
  if (!Number.isFinite(reading.at) || !reading.location.trim()
      || !Number.isFinite(reading.celsius) || reading.celsius < -50 || reading.celsius > 80
      || !Number.isFinite(reading.humidity) || reading.humidity < 0 || reading.humidity > 100) {
    throw new Error("Enter a location, a temperature between −50 and 80 °C, and RH between 0 and 100%.");
  }
}

export function conditionsBetween(
  material: Material, objectId: string, readings: readonly Reading[],
  notes: readonly Explanation[], start: number, end: number,
) {
  const inWindow = (item: { objectId: string; at: number }) =>
    item.objectId === objectId && item.at >= start && item.at <= end;
  const selected = readings.filter(inWindow).sort((a, b) => a.at - b.at);
  const flagged = selected.map(reading => ({ reading, flags: excursions(material, reading) }))
    .filter(item => item.flags.length > 0);
  return { readings: selected, flagged, notes: notes.filter(inWindow).sort((a, b) => a.at - b.at) };
}
