import { inspectTransfer } from "./transfer.ts";
import type { Transfer } from "./transfer.ts";
import type { ObjectRecord, Observation } from "../assessment/evidence.ts";
import type { Explanation, Reading } from "../climate/conditions.ts";

type TransferInput = {
  object: ObjectRecord;
  transfers: readonly Transfer[];
  observations: readonly Observation[];
  readings: readonly Reading[];
  notes: readonly Explanation[];
  now: number;
};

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
    const location = [row.transfer.id, row.transfer.out.place, row.transfer.in?.place ?? ""]
      .join(" ").toLowerCase();
    return words.every((word) => location.includes(word));
  });
  return {
    rows: filtered, total: rows.length,
    active: rows.filter((row) => row.state === "in-transit").length,
    review: rows.filter(needsReview).length,
  };
}
