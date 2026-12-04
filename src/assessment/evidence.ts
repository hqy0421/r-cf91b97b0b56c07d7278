import { calibrate, traceLength, validPoint, validSize } from "../optics/geometry.ts";
import type { Point, Ruler, Size, View } from "../optics/geometry.ts";
import type { LocalClock } from "../time/clock.ts";

export type Material = "glazed-ceramic" | "paper";
export type Anchor = { id: string; label: string; description: string };
export type ObjectRecord = {
  id: string;
  accession: string;
  title: string;
  material: Material;
  anchors: Anchor[];
};
export type Media = Size & { location: "sample" | "device"; ref: string };
export type Observation = {
  id: string;
  objectId: string;
  anchorId: string;
  /** Absolute capture instant (epoch ms). */
  capturedAt: number;
  /** Local clock shown by the device at capture, preserved across later zone changes. */
  local?: LocalClock | null;
  view: View;
  media: Media;
  ruler: Ruler | null;
  trace: Point[];
  note: string;
};

export function validateObservation(object: ObjectRecord, evidence: Observation): void {
  if (!evidence.id || evidence.objectId !== object.id
      || !object.anchors.some(anchor => anchor.id === evidence.anchorId)) {
    throw new Error("Select a valid object and inspection point.");
  }
  if (!Number.isFinite(evidence.capturedAt) || !validSize(evidence.media) || !evidence.media.ref
      || !["sample", "device"].includes(evidence.media.location)
      || !["front", "reverse", "oblique"].includes(evidence.view)) {
    throw new Error("The photograph is incomplete.");
  }
  const scale = calibrate(evidence.media, evidence.ruler);
  if (scale.kind === "uncertain" && scale.reason === "invalid-ruler") {
    throw new Error("Mark two distinct ruler points and enter a positive distance.");
  }
  if (evidence.trace.length === 1 || !evidence.trace.every(validPoint)) {
    throw new Error("Mark at least two crack points or clear the trace.");
  }
  if (evidence.trace.length >= 2 && evidence.trace.every(point =>
    point.x === evidence.trace[0].x && point.y === evidence.trace[0].y)) {
    throw new Error("Use distinct points to mark a crack.");
  }
}

export function observationsFor(
  observations: readonly Observation[], objectId: string, anchorId: string,
): Observation[] {
  return observations
    .filter(item => item.objectId === objectId && item.anchorId === anchorId)
    .sort((a, b) => b.capturedAt - a.capturedAt || b.id.localeCompare(a.id, "en", { numeric: true }));
}

export function evidenceAt(
  observations: readonly Observation[], objectId: string, anchorId: string, through: number,
): Observation | undefined {
  return observationsFor(observations, objectId, anchorId)
    .find(item => item.capturedAt <= through);
}

export function measure(item: Observation) {
  const scale = calibrate(item.media, item.ruler);
  return {
    millimeters: traceLength(item.media, item.trace, scale),
    issue: scale.kind === "uncertain" ? scale.reason : null,
  };
}

export type Comparison = {
  kind: "uncertain" | "stable" | "longer" | "shorter";
  reasons: string[];
  beforeMm: number | null;
  afterMm: number | null;
  deltaMm: number | null;
};

export function compare(before: Observation | undefined, after: Observation | undefined): Comparison {
  const earlier = before ? measure(before) : null;
  const later = after ? measure(after) : null;
  const reasons: string[] = [];
  if (!before || !after) {
    reasons.push("missing-observation");
  } else {
    if (before.objectId !== after.objectId || before.anchorId !== after.anchorId) reasons.push("different-anchor");
    if (before.id === after.id || before.capturedAt > after.capturedAt) reasons.push("invalid-order");
    if (before.view !== after.view) reasons.push("view-changed");
    if (earlier?.issue) reasons.push(`before:${earlier.issue}`);
    if (later?.issue) reasons.push(`after:${later.issue}`);
    if (earlier?.millimeters == null && !earlier?.issue) reasons.push("before:missing-trace");
    if (later?.millimeters == null && !later?.issue) reasons.push("after:missing-trace");
  }
  const beforeMm = earlier?.millimeters ?? null;
  const afterMm = later?.millimeters ?? null;
  if (reasons.length || beforeMm === null || afterMm === null) {
    return { kind: "uncertain", reasons, beforeMm, afterMm, deltaMm: null };
  }
  const deltaMm = afterMm - beforeMm;
  const kind = Math.abs(deltaMm) <= 0.5 ? "stable" : deltaMm > 0 ? "longer" : "shorter";
  return { kind, reasons, beforeMm, afterMm, deltaMm };
}
