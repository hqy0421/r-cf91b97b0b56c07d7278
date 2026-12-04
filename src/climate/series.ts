import { conditionLimits, excursions } from "./conditions.ts";
import type { Explanation, Reading } from "./conditions.ts";
import type { ObjectRecord } from "../assessment/evidence.ts";

type SeriesFilter = { from?: number; through?: number; location?: string; outsideOnly?: boolean };
type StudyRow = { reading: Reading; concerns: string[]; minutesSincePrior: number | null };
type Statistics = { min: number; max: number; mean: number; samples: number };
type Site = {
  location: string;
  readings: number;
  flags: number;
  first: number;
  last: number;
  temperature: Statistics;
  humidity: Statistics;
};

function stats(values: readonly number[]): Statistics {
  let min = Infinity;
  let max = -Infinity;
  let total = 0;
  for (const value of values) {
    min = Math.min(min, value);
    max = Math.max(max, value);
    total += value;
  }
  return { min, max, samples: values.length, mean: total / values.length };
}

export function environmentalSeries(object: ObjectRecord, readings: readonly Reading[],
  notes: readonly Explanation[], filter: SeriesFilter = {}) {
  if (filter.from !== undefined && !Number.isFinite(filter.from) || filter.through !== undefined && !Number.isFinite(filter.through)) {
    throw new Error("Enter valid timestamps for the period.");
  }
  if (filter.from !== undefined && filter.through !== undefined && filter.from > filter.through) {
    throw new Error("The first timestamp must be before the last.");
  }
  const inPeriod = (at: number) => (filter.from === undefined || at >= filter.from)
    && (filter.through === undefined || at <= filter.through);
  const eligible = readings.filter((row) => row.objectId === object.id && inPeriod(row.at))
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const locations = new Map<string, StudyRow[]>();
  const rows: StudyRow[] = [];
  for (const reading of eligible) {
    const location = reading.location.trim();
    const series = locations.get(location) ?? [];
    const previous = series.at(-1)?.reading;
    const row = {
      reading, concerns: excursions(object.material, reading),
      minutesSincePrior: previous ? (reading.at - previous.at) / 60000 : null,
    };
    series.push(row);
    locations.set(location, series);
    rows.push(row);
  }
  const summaries: Site[] = [];
  for (const [location, series] of locations) {
    const matching = series.map((row) => row.reading);
    summaries.push({
      location, readings: series.length,
      flags: series.filter((row) => row.concerns.length > 0).length,
      first: matching[0].at, last: matching[matching.length - 1].at,
      temperature: stats(matching.map((row) => row.celsius)),
      humidity: stats(matching.map((row) => row.humidity)),
    });
  }
  summaries.sort((a, b) => b.last - a.last || a.location.localeCompare(b.location));
  const displayed = rows.filter((row) => (!filter.location || row.reading.location.trim() === filter.location)
    && (!filter.outsideOnly || row.concerns.length > 0)).reverse();
  return {
    locations: summaries, readings: displayed, selected: displayed.length,
    recordCount: rows.length, concernCount: rows.filter((row) => row.concerns.length > 0).length,
    limits: conditionLimits(object.material),
    notes: notes.filter((note) => note.objectId === object.id && inPeriod(note.at)).sort((a, b) => b.at - a.at),
  };
}
