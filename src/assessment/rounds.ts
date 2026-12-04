import { compare, observationsFor } from "./evidence.ts";
import type { Comparison, ObjectRecord, Observation } from "./evidence.ts";
import type { LocalClock } from "../time/clock.ts";

export type InspectionRound = {
  id: string;
  objectId: string;
  formation: number;
  formationLocal?: LocalClock | null;
  label: string;
  operator: string;
  anchors: string[];
  visits: { anchorId: string; observationId: string; note: string; at: number; local?: LocalClock | null; operator: string }[];
  completion: { at: number; local?: LocalClock | null; operator: string } | null;
};

type Create = { label: string; operator: string; when: number; whenLocal?: LocalClock | null; anchors: string[] };
type Inspect = { anchorId: string; observationId: string; note: string; at: number; local?: LocalClock | null; operator: string };

function boundedText(value: string, caption: string, limit: number) {
  const text = value.trim();
  if (!text || text.length > limit) throw new Error(`Enter ${caption} using at most ${limit} characters.`);
  return text;
}

function timeValid(at: number) {
  if (!Number.isSafeInteger(at) || Math.abs(at) > 8.64e15) throw new Error("Enter a valid time.");
}

export function beginRound(object: ObjectRecord, id: string, input: Create): InspectionRound {
  timeValid(input.when);
  if (!input.anchors.length || new Set(input.anchors).size !== input.anchors.length ||
      !input.anchors.every((key) => object.anchors.some((row) => row.id === key))) {
    throw new Error("Choose one or more distinct inspection points from this object.");
  }
  return {
    id, objectId: object.id, formation: input.when, formationLocal: input.whenLocal ?? null,
    label: boundedText(input.label, "a round title", 80),
    operator: boundedText(input.operator, "an inspector", 80), anchors: [...input.anchors],
    visits: [], completion: null,
  };
}

export function noteRoundInspection(round: InspectionRound, photos: readonly Observation[], input: Inspect): InspectionRound {
  timeValid(input.at);
  if (round.completion || input.at < round.formation) throw new Error("Use an open round and a time after it began.");
  if (!round.anchors.includes(input.anchorId)) throw new Error("The point is not part of this round.");
  if (round.visits.some((visit) => visit.anchorId === input.anchorId)) {
    throw new Error("This round has already recorded this point.");
  }
  const photo = photos.find((row) => row.id === input.observationId);
  if (!photo || photo.objectId !== round.objectId || photo.anchorId !== input.anchorId || photo.capturedAt > input.at) {
    throw new Error("Choose a photograph from this object and point captured before this inspection.");
  }
  const visit = {
    anchorId: input.anchorId, observationId: photo.id, at: input.at, local: input.local ?? null,
    note: boundedText(input.note, "an inspection note", 500),
    operator: boundedText(input.operator, "an inspector", 80),
  };
  return { ...round, visits: [...round.visits, visit] };
}

export function closeRound(round: InspectionRound, at: number, operator: string, local?: LocalClock | null): InspectionRound {
  timeValid(at);
  if (round.completion || at < round.formation || round.visits.some((row) => row.at > at)) {
    throw new Error("A round can close once, after its last inspection.");
  }
  if (round.anchors.some((anchor) => !round.visits.some((row) => row.anchorId === anchor))) {
    throw new Error("Record every assigned point before closing the round.");
  }
  return { ...round, completion: { at, local: local ?? null, operator: boundedText(operator, "an inspector", 80) } };
}

export type RoundPoint = {
  id: string;
  label: string;
  state: "pending" | "complete" | "missing-evidence";
  visit?: InspectionRound["visits"][number];
  observation?: Observation;
  alternatives: Observation[];
  comparison?: Comparison;
};

export function viewRound(round: InspectionRound, object: ObjectRecord, photos: readonly Observation[]) {
  if (round.objectId !== object.id) throw new Error("Round belongs to another object.");
  const points = round.anchors.map((id): RoundPoint => {
    const visit = round.visits.find((row) => row.anchorId === id);
    const plate = observationsFor(photos, object.id, id);
    const photo = visit ? plate.find((row) => row.id === visit.observationId) : undefined;
    const earlier = photo && plate.find((row) => row.id !== photo.id && row.capturedAt < photo.capturedAt);
    return {
      id, label: object.anchors.find((row) => row.id === id)?.label ?? id, visit, observation: photo,
      state: !visit ? "pending" : !photo ? "missing-evidence" : "complete",
      alternatives: visit ? [] : plate,
      comparison: earlier && photo ? compare(earlier, photo) : undefined,
    };
  });
  return {
    points, recorded: points.filter((point) => point.visit).length,
    measured: points.filter((point) => point.comparison?.deltaMm != null).length,
    needsRecovery: points.some((point) => point.state === "missing-evidence"),
    pending: points.filter((point) => point.state === "pending").map((point) => point.id),
  };
}
