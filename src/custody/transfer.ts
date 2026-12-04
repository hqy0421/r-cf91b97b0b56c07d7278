import { compare, evidenceAt } from "../assessment/evidence.ts";
import type { ObjectRecord, Observation } from "../assessment/evidence.ts";
import { conditionsBetween } from "../climate/conditions.ts";
import type { Explanation, Reading } from "../climate/conditions.ts";

export type EvidenceRef = { anchorId: string; observationId: string | null };
export type Checkpoint = { at: number; place: string; evidence: EvidenceRef[] };
export type Transfer = { id: string; objectId: string; out: Checkpoint; in: Checkpoint | null };

function checkpoint(
  object: ObjectRecord, observations: readonly Observation[], at: number, place: string,
  previous?: Checkpoint,
): Checkpoint {
  if (!Number.isFinite(at) || !place.trim()) throw new Error("A checkpoint requires a time and a location.");
  if (previous && at < previous.at) throw new Error("Receipt cannot precede dispatch.");
  const anchorIds = previous ? previous.evidence.map(ref => ref.anchorId) : object.anchors.map(anchor => anchor.id);
  const evidence = anchorIds.map(anchorId => {
    const item = evidenceAt(observations, object.id, anchorId, at);
    const previousId = previous?.evidence.find(ref => ref.anchorId === anchorId)?.observationId;
    const eligible = item && (!previous || (item.capturedAt >= previous.at && item.id !== previousId));
    return { anchorId, observationId: eligible ? item.id : null };
  });
  return { at, place: place.trim(), evidence };
}

export function dispatch(
  id: string, object: ObjectRecord, observations: readonly Observation[], at: number, place: string,
): Transfer {
  return { id, objectId: object.id, out: checkpoint(object, observations, at, place), in: null };
}

export function receive(
  transfer: Transfer, object: ObjectRecord, observations: readonly Observation[], at: number, place: string,
): Transfer {
  if (transfer.objectId !== object.id || transfer.in) throw new Error("Only an open transfer can be received.");
  return { ...transfer, in: checkpoint(object, observations, at, place, transfer.out) };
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
  return {
    rows,
    climate: conditionsBetween(object.material, object.id, readings, notes, transfer.out.at, transfer.in?.at ?? now),
  };
}
