import { compare, evidenceAt } from "../assessment/evidence.ts";
import type { ObjectRecord, Observation } from "../assessment/evidence.ts";
import { conditionsBetween } from "../climate/conditions.ts";
import type { Explanation, Reading } from "../climate/conditions.ts";
import { compareChronology } from "../time/clock.ts";
import type { Chronology, LocalClock, TimeMarker } from "../time/clock.ts";

export type EvidenceRef = { anchorId: string; observationId: string | null };
export type Checkpoint = {
  at: number;
  place: string;
  evidence: EvidenceRef[];
  /** Local wall time and offset signed by the person at this checkpoint. */
  local?: LocalClock | null;
};
export type Transfer = { id: string; objectId: string; out: Checkpoint; in: Checkpoint | null };

function checkpoint(
  object: ObjectRecord, observations: readonly Observation[], at: number, place: string,
  previous?: Checkpoint, local?: LocalClock | null,
): Checkpoint {
  if (!Number.isFinite(at) || !place.trim()) throw new Error("A checkpoint requires a time and a location.");
  // Ordering is judged on absolute instants only. Two wall clocks in different
  // zones may appear reversed while `at` is correctly ordered; that is allowed.
  if (previous && at < previous.at) throw new Error("Receipt cannot precede dispatch.");
  const anchorIds = previous ? previous.evidence.map(ref => ref.anchorId) : object.anchors.map(anchor => anchor.id);
  const evidence = anchorIds.map(anchorId => {
    const item = evidenceAt(observations, object.id, anchorId, at);
    const previousId = previous?.evidence.find(ref => ref.anchorId === anchorId)?.observationId;
    const eligible = item && (!previous || (item.capturedAt >= previous.at && item.id !== previousId));
    return { anchorId, observationId: eligible ? item.id : null };
  });
  return { at, place: place.trim(), evidence, local: local ?? null };
}

export function dispatch(
  id: string, object: ObjectRecord, observations: readonly Observation[], at: number, place: string,
  local?: LocalClock | null,
): Transfer {
  return { id, objectId: object.id, out: checkpoint(object, observations, at, place, undefined, local), in: null };
}

export function receive(
  transfer: Transfer, object: ObjectRecord, observations: readonly Observation[], at: number, place: string,
  local?: LocalClock | null,
): Transfer {
  if (transfer.objectId !== object.id || transfer.in) throw new Error("Only an open transfer can be received.");
  return { ...transfer, in: checkpoint(object, observations, at, place, transfer.out, local) };
}

/** Absolute window of a transfer; an open transfer extends to +Infinity. */
export function transferWindow(transfer: Transfer): { start: number; end: number } {
  return { start: transfer.out.at, end: transfer.in?.at ?? Number.POSITIVE_INFINITY };
}

/**
 * Find every transfer whose signed window contains an absolute instant. This is
 * the reverse lookup used when staff start from a local spreadsheet row or
 * sensor record and need to reopen the same handover. Window edges belong to
 * the transfer (inclusive), matching record attribution.
 */
export function findTransfersAt(transfers: readonly Transfer[], at: number): Transfer[] {
  if (!Number.isFinite(at)) return [];
  return transfers
    .filter(transfer => {
      const { start, end } = transferWindow(transfer);
      return at >= start && at <= end;
    })
    .sort((a, b) => a.out.at - b.out.at || a.id.localeCompare(b.id, "en", { numeric: true }));
}

export function inspectTransfer(
  transfer: Transfer, object: ObjectRecord, observations: readonly Observation[],
  readings: readonly Reading[], notes: readonly Explanation[], now: number,
) {
  if (transfer.objectId !== object.id) throw new Error("The transfer belongs to another object.");
  const byId = new Map(observations.filter(item => item.objectId === object.id).map(item => [item.id, item]));
  const arrival = new Map(transfer.in?.evidence.map(ref => [ref.anchorId, ref.observationId]));
  const rows = transfer.out.evidence.map(out => {
    const before = out.observationId ? byId.get(out.observationId) : undefined;
    const afterId = arrival.get(out.anchorId);
    const after = afterId ? byId.get(afterId) : undefined;
    return {
      anchorId: out.anchorId,
      departureId: out.observationId,
      arrivalId: afterId ?? null,
      comparison: compare(before, after),
    };
  });
  const chronology: Chronology | null = transfer.in
    ? compareChronology(transfer.out as TimeMarker, transfer.in as TimeMarker)
    : null;
  return {
    rows,
    chronology,
    climate: conditionsBetween(object.material, object.id, readings, notes, transfer.out.at, transfer.in?.at ?? now),
  };
}
