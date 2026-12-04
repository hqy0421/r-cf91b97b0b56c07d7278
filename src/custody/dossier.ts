import { inspectTransfer } from "./transfer.ts";
import type { Transfer } from "./transfer.ts";
import type { ObjectRecord, Observation } from "../assessment/evidence.ts";
import type { Reading, Explanation } from "../climate/conditions.ts";

export type DocumentRow = {
  point: string;
  departure: string | null;
  arrival: string | null;
  comparison: string;
  delta: number | null;
  reasons: string[];
};

export function inspectionDocument(object: ObjectRecord, transfer: Transfer, photos: readonly Observation[],
  readings: readonly Reading[], notes: readonly Explanation[], now: number) {
  const result = inspectTransfer(transfer, object, photos, readings, notes, Math.max(now, transfer.out.at));
  const labels = new Map(object.anchors.map((anchor) => [anchor.id, anchor.label]));
  const rows = result.rows.map((row): DocumentRow => ({
    point: labels.get(row.anchorId) ?? row.anchorId,
    departure: row.departureId,
    arrival: row.arrivalId,
    comparison: row.comparison.kind,
    delta: row.comparison.deltaMm,
    reasons: row.comparison.reasons,
  }));
  const flags = new Map(result.climate.flagged.map((row) => [row.reading.id, row.flags]));
  return {
    accession: object.accession, title: object.title, material: object.material,
    transfer: transfer.id, dispatch: { at: transfer.out.at, place: transfer.out.place },
    receipt: transfer.in ? { at: transfer.in.at, place: transfer.in.place } : null,
    rows, climate: result.climate.readings.map((row) => ({ ...row, excursions: flags.get(row.id) ?? [] })),
    notes: result.climate.notes,
  };
}

export function dossierText(document: ReturnType<typeof inspectionDocument>) {
  const date = (at: number) => new Date(at).toISOString();
  const lines = [
    `${document.accession} · ${document.title}`,
    `Transfer ${document.transfer} · ${document.material}`,
    `Dispatch: ${document.dispatch.place} · ${date(document.dispatch.at)}`,
    document.receipt ? `Receipt: ${document.receipt.place} · ${date(document.receipt.at)}` : "Receipt: not signed",
    "", "Inspection points",
  ];
  for (const item of document.rows) {
    lines.push(`${item.point}: ${item.departure ?? "missing"} → ${item.arrival ?? "missing"} · ${item.comparison}`);
    if (item.delta !== null) lines.push(`  Change: ${item.delta.toFixed(2)} mm`);
    if (item.reasons.length) lines.push(`  Notes: ${item.reasons.join(", ")}`);
  }
  lines.push("", "Environment");
  for (const reading of document.climate) {
    const status = reading.excursions.join(", ") || "within material limits";
    lines.push(`${date(reading.at)} · ${reading.location} · ${reading.celsius} °C · ${reading.humidity}% RH · ${status}`);
  }
  if (!document.climate.length) lines.push("No environmental readings in this window.");
  if (document.notes.length) {
    lines.push("", "Condition explanations");
    for (const note of document.notes) lines.push(`${date(note.at)} · ${note.text}`);
  }
  return lines.join("\n");
}
