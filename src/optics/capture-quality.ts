import { calibrate, pixels, traceLength, validPoint, validSize } from "./geometry.ts";
import type { Point, Ruler, Size } from "./geometry.ts";

export type PhotoAnalysis = {
  tracePoints: number;
  tracePixelLength: number | null;
  millimeters: number | null;
  pixelsPerMillimeter: number | null;
  coveredFraction: number | null;
  edgePoints: number;
  bounds: { x: number; y: number; width: number; height: number } | null;
  notes: { level: "info" | "review"; message: string }[];
};

export function measureBounds(points: readonly Point[]) {
  if (!points.length || !points.every(validPoint)) return null;
  let left = 1;
  let right = 0;
  let top = 1;
  let bottom = 0;
  for (const point of points) {
    left = Math.min(left, point.x);
    right = Math.max(right, point.x);
    top = Math.min(top, point.y);
    bottom = Math.max(bottom, point.y);
  }
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function photoAnalysis(frame: Size, trace: readonly Point[], ruler: Ruler | null): PhotoAnalysis {
  const notes: PhotoAnalysis["notes"] = [];
  const scale = calibrate(frame, ruler);
  const bounds = measureBounds(trace);
  const valid = validSize(frame);
  const edgePoints = trace.filter((p) => validPoint(p) && Math.min(p.x, p.y, 1 - p.x, 1 - p.y) <= 0.025).length;
  let tracePixelLength: number | null = null;
  if (!valid) {
    notes.push({ level: "review", message: "The image dimensions are unavailable." });
  }
  if (trace.length === 0) {
    notes.push({ level: "info", message: "No crack path was marked on this image." });
  } else if (!bounds || trace.length < 2) {
    notes.push({ level: "review", message: "Check the marked crack coordinates." });
  } else if (valid) {
    tracePixelLength = trace.slice(1).reduce((total, p, i) => total + pixels(trace[i], p, frame), 0);
  }
  if (edgePoints > 0) {
    notes.push({ level: "review", message: "Part of the trace approaches the image edge." });
  }
  if (scale.kind === "uncertain") {
    const reason = {
      "missing-ruler": "There is no ruler for a physical length.",
      "unverified-ruler": "The ruler is retained as visual context and requires review.",
      "invalid-ruler": "The ruler points or length are inconsistent with the image.",
    }[scale.reason];
    notes.push({ level: "review", message: reason });
  }
  const pixelsPerMillimeter = scale.kind === "usable" ? 1 / scale.mmPerPixel : null;
  const coveredFraction = bounds && valid ? Math.max(bounds.width, bounds.height) : null;
  return {
    tracePoints: trace.length, tracePixelLength, millimeters: traceLength(frame, trace, scale),
    pixelsPerMillimeter, coveredFraction, edgePoints, bounds, notes,
  };
}

export function orientationLabel(width: number, height: number) {
  return width === height ? "Square" : width > height ? "Landscape" : "Portrait";
}
