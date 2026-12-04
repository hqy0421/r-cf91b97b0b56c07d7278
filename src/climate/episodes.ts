import { conditionLimits, excursions } from "./conditions.ts";
import type { Reading } from "./conditions.ts";
import type { ObjectRecord } from "../assessment/evidence.ts";
import type { LocalClock } from "../time/clock.ts";

export type Excursion = {
  location: string;
  metric: "temperature" | "humidity";
  direction: "low" | "high";
  from: number;
  to: number;
  /** Original local clocks of the first and last flagged readings. */
  fromLocal?: LocalClock | null;
  toLocal?: LocalClock | null;
  readings: string[];
  extremum: number;
  boundary: number;
  maximumGap: number;
};

type Options = { from?: number; through?: number; sameSite?: string; windowMinutes?: number };

export function excursionEpisodes(object: ObjectRecord, readings: readonly Reading[], options: Options = {}) {
  const minutes = options.windowMinutes ?? 60;
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 7 * 24 * 60) {
    throw new Error("An episode interval must be from one minute to seven days.");
  }
  if (options.from !== undefined && options.through !== undefined && options.from > options.through) {
    throw new Error("Choose a start on or before the end.");
  }
  const threshold = conditionLimits(object.material);
  const active = new Map<string, Excursion>();
  const finished: Excursion[] = [];
  const selected = readings.filter((row) => row.objectId === object.id && (!options.sameSite || row.location === options.sameSite)
    && (options.from === undefined || row.at >= options.from) && (options.through === undefined || row.at <= options.through))
    .sort((a, b) => a.at - b.at || a.id.localeCompare(b.id, "en", { numeric: true }));
  const specs = [
    { metric: "temperature", field: "celsius", min: threshold.minC, max: threshold.maxC },
    { metric: "humidity", field: "humidity", min: threshold.minRH, max: threshold.maxRH },
  ] as const;
  for (const row of selected) {
    for (const spec of specs) {
      const group = JSON.stringify([row.location, spec.metric]);
      const previous = active.get(group);
      const value = row[spec.field];
      const direction = value < spec.min ? "low" : value > spec.max ? "high" : undefined;
      const gap = previous ? (row.at - previous.to) / 60_000 : 0;
      if (previous && (previous.direction !== direction || gap > minutes)) {
        finished.push(previous);
        active.delete(group);
      }
      if (!direction) continue;
      const current = active.get(group);
      if (current) {
        current.to = row.at;
        current.toLocal = row.local ?? null;
        current.maximumGap = Math.max(gap, current.maximumGap);
        current.extremum = direction === "low" ? Math.min(value, current.extremum) : Math.max(value, current.extremum);
        current.readings.push(row.id);
      } else {
        active.set(group, {
          location: row.location, metric: spec.metric, from: row.at, to: row.at,
          fromLocal: row.local ?? null, toLocal: row.local ?? null,
          readings: [row.id],
          direction, extremum: value, boundary: direction === "low" ? spec.min : spec.max, maximumGap: 0,
        });
      }
    }
  }
  finished.push(...active.values());
  finished.sort((a, b) => b.from - a.from || a.location.localeCompare(b.location) || a.metric.localeCompare(b.metric));
  return {
    selected: selected.length, flagged: selected.filter((row) => excursions(object.material, row).length > 0).length,
    episodes: finished, locations: [...new Set(readings.filter((row) => row.objectId === object.id)
      .map((row) => row.location))].sort(),
  };
}
