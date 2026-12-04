import { inspectTransfer } from "./transfer.ts";
import type { Transfer } from "./transfer.ts";
import type { ObjectRecord, Observation } from "../assessment/evidence.ts";
import type { Explanation, Reading } from "../climate/conditions.ts";
import { formatOffset } from "../time/clock.ts";
import type { LocalClock } from "../time/clock.ts";

type TransferInput = {
  object: ObjectRecord;
  transfers: readonly Transfer[];
  observations: readonly Observation[];
  readings: readonly Reading[];
  notes: readonly Explanation[];
  now: number;
};

/** Searchable text for a preserved local clock: wall, zone, abbreviation, offset and pass. */
export function clockSearchText(clock: LocalClock | null | undefined): string {
  if (!clock) return "";
  return [
    clock.wall, clock.zone ?? "", clock.abbreviation ?? "",
    Number.isFinite(clock.offsetMinutes) ? formatOffset(clock.offsetMinutes) : "",
    clock.pass === 0 ? "first occurrence" : clock.pass === 1 ? "second occurrence" : "",
  ].join(" ");
}

export type TransferRow = {
  transfer: Transfer;
  state: "in-transit" | "received";
  elapsedMinutes: number;
  departureReady: number;
  arrivalReady: number;
  missingAnchors: string[];
  uncertainAnchors: string[];
  longerAnchors: string[];
  shorterAnchors: string[];
  climateRecords: number;
  excursions: number;
  notes: number;
  /** Every original local clock attached to this transfer (checkpoints, readings, notes). */
  localSearchText: string;
};

type Filter = { state?: TransferRow["state"]; text?: string; attentionOnly?: boolean };

function oneRow(input: TransferInput, transfer: Transfer): TransferRow {
  const interpretation = inspectTransfer(transfer, input.object, input.observations, input.readings,
    input.notes, Math.max(input.now, transfer.out.at));
  const end = transfer.in?.at ?? Math.max(input.now, transfer.out.at);
  const rows = interpretation.rows;
  const missingAnchors = rows.filter((row) => !row.departureId || Boolean(transfer.in && !row.arrivalId))
    .map((row) => row.anchorId);
  const uncertainAnchors = rows.filter((row) => row.arrivalId && row.comparison.kind === "uncertain")
    .map((row) => row.anchorId);
  // Spreadsheet users trace a local sensor/note row back to its transfer, so the
  // searchable haystack includes every preserved local time inside the window.
  const localSearchText = [
    clockSearchText(transfer.out.local),
    clockSearchText(transfer.in?.local),
    ...interpretation.climate.readings.map((reading) => clockSearchText(reading.local)),
    ...interpretation.climate.notes.map((note) => clockSearchText(note.local)),
  ].join(" ");
  return {
    transfer, state: transfer.in ? "received" : "in-transit",
    elapsedMinutes: Math.floor((end - transfer.out.at) / 60000),
    departureReady: rows.filter((row) => row.departureId).length,
    arrivalReady: rows.filter((row) => row.arrivalId).length,
    missingAnchors, uncertainAnchors,
    longerAnchors: rows.filter((row) => row.comparison.kind === "longer").map((row) => row.anchorId),
    shorterAnchors: rows.filter((row) => row.comparison.kind === "shorter").map((row) => row.anchorId),
    climateRecords: interpretation.climate.readings.length,
    excursions: interpretation.climate.flagged.length,
    notes: interpretation.climate.notes.length,
    localSearchText,
  };
}

export function needsReview(row: TransferRow) {
  return row.missingAnchors.length > 0 || row.uncertainAnchors.length > 0 ||
    row.longerAnchors.length > 0 || row.shorterAnchors.length > 0 || row.excursions > 0;
}

export function transferInventory(input: TransferInput, filter: Filter = {}) {
  const rows = input.transfers.filter((row) => row.objectId === input.object.id)
    .map((row) => oneRow(input, row))
    .sort((a, b) => b.transfer.out.at - a.transfer.out.at || a.transfer.id.localeCompare(b.transfer.id));
  const words = (filter.text ?? "").toLowerCase().trim().split(/\s+/).filter(Boolean);
  const filtered = rows.filter((row) => {
    if (filter.state && filter.state !== row.state || filter.attentionOnly && !needsReview(row)) return false;
    const location = [row.transfer.id, row.transfer.out.place, row.transfer.in?.place ?? "",
      row.localSearchText]
      .join(" ").toLowerCase();
    return words.every((word) => location.includes(word));
  });
  return {
    rows: filtered, total: rows.length,
    active: rows.filter((row) => row.state === "in-transit").length,
    review: rows.filter(needsReview).length,
  };
}
