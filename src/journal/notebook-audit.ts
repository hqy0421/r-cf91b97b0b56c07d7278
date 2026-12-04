import { validateObservation } from "../assessment/evidence.ts";
import { validateReading } from "../climate/conditions.ts";
import type { Workbook } from "./workbook.ts";

export type IntegrityEntry = {
  code: string;
  reference: string;
  object: string;
  detail: string;
  severity: "issue" | "note";
};

export function workbookAudit(book: Workbook, objectId?: string) {
  const findings: IntegrityEntry[] = [];
  const values = new Set<string>();
  const catalogue = new Map(book.objects.map((row) => [row.id, row]));
  const evidence = new Map(book.observations.map((row) => [row.id, row]));
  const shouldCheck = (id: string) => objectId === undefined || objectId === id;
  const add = (code: string, ref: string, object: string, detail: string, severity: IntegrityEntry["severity"] = "issue") => {
    findings.push({ code, reference: ref, object, detail, severity });
  };
  const identity = (id: string, object: string) => {
    if (!id || values.has(id)) add("identity", id, object, "Blank or repeated workbook reference");
    values.add(id);
  };
  for (const row of book.observations) {
    if (!shouldCheck(row.objectId)) continue;
    identity(row.id, row.objectId);
    const object = catalogue.get(row.objectId);
    if (!object) {
      add("observation", row.id, row.objectId, "The object is missing from the catalogue");
      continue;
    }
    try {
      validateObservation(object, row);
    } catch (error) {
      add("observation", row.id, row.objectId, error instanceof Error ? error.message : "Evidence is incomplete");
    }
    if (row.media.location === "device") {
      add("device-media", row.id, row.objectId, "Original photograph is referenced in local device storage", "note");
    }
  }
  for (const row of book.readings) {
    if (!shouldCheck(row.objectId)) continue;
    identity(row.id, row.objectId);
    if (!catalogue.has(row.objectId)) add("reading", row.id, row.objectId, "The reading has no catalogue object");
    try {
      validateReading(row);
    } catch (error) {
      add("reading", row.id, row.objectId, error instanceof Error ? error.message : "Reading is incomplete");
    }
  }
  for (const note of book.notes) {
    if (!shouldCheck(note.objectId)) continue;
    identity(note.id, note.objectId);
    if (!catalogue.has(note.objectId) || !Number.isFinite(note.at) || !note.text.trim()) {
      add("note", note.id, note.objectId, "Condition explanation is incomplete");
    }
  }
  for (const transfer of book.transfers) {
    if (!shouldCheck(transfer.objectId)) continue;
    identity(transfer.id, transfer.objectId);
    const object = catalogue.get(transfer.objectId);
    if (!object) add("transfer", transfer.id, transfer.objectId, "Transfer object no longer exists");
    if (transfer.in && transfer.in.at < transfer.out.at) {
      add("checkpoint", transfer.id, transfer.objectId, "Receipt date precedes dispatch");
    }
    for (const checkpoint of [transfer.out, transfer.in]) {
      if (!checkpoint) continue;
      const anchors = new Set<string>();
      for (const row of checkpoint.evidence) {
        if (anchors.has(row.anchorId)) {
          add("checkpoint", transfer.id, transfer.objectId, "An inspection point is listed twice");
        }
        anchors.add(row.anchorId);
        if (!row.observationId) continue;
        const observation = evidence.get(row.observationId);
        if (!observation || observation.objectId !== transfer.objectId || observation.anchorId !== row.anchorId
            || observation.capturedAt > checkpoint.at) {
          add("checkpoint-reference", transfer.id, transfer.objectId,
            `Cannot match ${row.observationId} to the signed inspection point and time`);
        }
      }
    }
  }
  for (const round of book.rounds ?? []) {
    if (!shouldCheck(round.objectId)) continue;
    identity(round.id, round.objectId);
    const object = catalogue.get(round.objectId);
    if (!object) {
      add("round", round.id, round.objectId, "The round has no catalogue object");
      continue;
    }
    const roster = new Set(round.anchors);
    if (roster.size !== round.anchors.length || round.anchors.some((id) => !object.anchors.some((row) => row.id === id))) {
      add("round", round.id, round.objectId, "The round contains an unavailable or repeated inspection point");
    }
    const visited = new Set<string>();
    for (const visit of round.visits) {
      const photo = evidence.get(visit.observationId);
      if (!roster.has(visit.anchorId) || visited.has(visit.anchorId)) {
        add("round-point", round.id, round.objectId, "Round records an unavailable or repeated point");
      }
      visited.add(visit.anchorId);
      if (!photo || photo.anchorId !== visit.anchorId || photo.objectId !== round.objectId || photo.capturedAt > visit.at) {
        add("round-photo", round.id, round.objectId, `Cannot verify the original photograph ${visit.observationId}`);
      }
      if (visit.at < round.formation || round.completion && visit.at > round.completion.at) {
        add("round-date", round.id, round.objectId, "An inspection falls outside the recorded round");
      }
    }
    if (round.completion && round.anchors.some((anchor) => !visited.has(anchor))) {
      add("round-finished", round.id, round.objectId, "A completed round lacks at least one assigned inspection");
    }
  }
  for (const action of book.care ?? []) {
    if (!shouldCheck(action.objectId)) continue;
    identity(action.id, action.objectId);
    const object = catalogue.get(action.objectId);
    const reference = evidence.get(action.evidenceId);
    if (!object?.anchors.some((item) => item.id === action.anchorId)) {
      add("care-point", action.id, action.objectId, "Care action references a missing inspection point");
    }
    if (!reference || reference.objectId !== action.objectId || reference.anchorId !== action.anchorId
        || reference.capturedAt > action.openedAt) {
      add("care-photo", action.id, action.objectId, `Cannot match the care action to ${action.evidenceId}`);
    }
    if (!Number.isFinite(action.dueAt) || action.dueAt < action.openedAt ||
        action.closure && action.closure.closedAt < action.openedAt) {
      add("care-date", action.id, action.objectId, "Care action dates are inconsistent");
    }
  }
  return {
    issues: findings.sort((a, b) => (a.severity === "issue" ? 0 : 1) - (b.severity === "issue" ? 0 : 1)
      || a.code.localeCompare(b.code) || a.reference.localeCompare(b.reference, "en", { numeric: true })),
    verifiedReferences: values.size,
    needsReview: findings.filter((row) => row.severity === "issue").length,
  };
}
