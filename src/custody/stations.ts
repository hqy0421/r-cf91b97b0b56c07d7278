import { conditionLimits, excursions } from "../climate/conditions.ts";
import type { Reading, Explanation } from "../climate/conditions.ts";
import type { ObjectRecord } from "../assessment/evidence.ts";
import type { Transfer } from "./transfer.ts";

type Station = {
  label: string;
  readings: Reading[];
  outside: Reading[];
  elapsed: number | null;
  peakRH: number | null;
  temperature: { low: number; high: number } | null;
};

export function transferStations(transfer: Transfer, object: ObjectRecord, readings: readonly Reading[],
  notes: readonly Explanation[], now: number) {
  if (transfer.objectId !== object.id) throw new Error("The selected transfer belongs to another object.");
  const first = transfer.out.at;
  const last = transfer.in?.at ?? Math.max(now, first);
  const related = readings.filter((item) => item.objectId === object.id && item.at >= first && item.at <= last)
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id, "en", { numeric: true }));
  const stations = new Map<string, Station>();
  for (const point of [transfer.out, transfer.in]) {
    if (point) stations.set(point.place.trim(), emptyStation(point.place.trim()));
  }
  for (const reading of related) {
    const label = reading.location.trim();
    const station = stations.get(label) ?? emptyStation(label);
    stations.set(label, station);
    station.readings.push(reading);
    if (excursions(object.material, reading).length > 0) station.outside.push(reading);
    station.peakRH = Math.max(station.peakRH ?? reading.humidity, reading.humidity);
    if (!station.temperature) station.temperature = { low: reading.celsius, high: reading.celsius };
    else {
      station.temperature.low = Math.min(station.temperature.low, reading.celsius);
      station.temperature.high = Math.max(station.temperature.high, reading.celsius);
    }
  }
  for (const station of stations.values()) {
    const head = station.readings[0];
    const tail = station.readings.at(-1);
    station.elapsed = head && tail ? (tail.at - head.at) / 60_000 : null;
  }
  const lines = [...stations.values()].sort((a, b) => (a.readings[0]?.at ?? Infinity) - (b.readings[0]?.at ?? Infinity)
    || a.label.localeCompare(b.label));
  return {
    points: lines, readingCount: related.length,
    timeWindow: { first, last }, limits: conditionLimits(object.material),
    notes: notes.filter((item) => item.objectId === object.id && item.at >= first && item.at <= last)
      .sort((a, b) => a.at - b.at),
  };
}

function emptyStation(label: string): Station {
  return { label, readings: [], outside: [], elapsed: null, peakRH: null, temperature: null };
}
