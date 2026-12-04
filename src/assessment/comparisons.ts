import { compare, observationsFor } from "./evidence.ts";
import type { Comparison, ObjectRecord, Observation } from "./evidence.ts";

export type PairRow = {
  before: Observation;
  after: Observation;
  result: Comparison;
  days: number;
};

export function comparisonSeries(object: ObjectRecord, observations: readonly Observation[],
  anchorId: string, filter: { view?: Observation["view"]; kind?: Comparison["kind"]; to?: number } = {}) {
  if (!object.anchors.some((row) => row.id === anchorId)) throw new Error("Select an inspection point from this object.");
  const photos = observationsFor(observations, object.id, anchorId)
    .filter((row) => (!filter.view || filter.view === row.view) &&
      (filter.to === undefined || row.capturedAt <= filter.to));
  const rows: PairRow[] = [];
  for (let i = 0; i + 1 < photos.length; i++) {
    const before = photos[i + 1];
    const after = photos[i];
    rows.push({ before, after, result: compare(before, after), days: (after.capturedAt - before.capturedAt) / 86_400_000 });
  }
  const counts: Record<Comparison["kind"], number> = { stable: 0, uncertain: 0, longer: 0, shorter: 0 };
  for (const row of rows) counts[row.result.kind]++;
  return { count: photos.length, totalPairs: rows.length, counts,
    pairs: filter.kind ? rows.filter((row) => row.result.kind === filter.kind) : rows };
}
