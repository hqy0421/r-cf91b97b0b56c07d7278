export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Ruler = { from: Point; to: Point; millimeters: number; verified: boolean };
export type View = "front" | "reverse" | "oblique";

export function validPoint(point: Point): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y)
    && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
}

export function validSize(size: Size): boolean {
  return Number.isFinite(size.width) && Number.isFinite(size.height)
    && size.width > 0 && size.height > 0;
}

export function pixels(a: Point, b: Point, frame: Size): number {
  return Math.hypot((a.x - b.x) * frame.width, (a.y - b.y) * frame.height);
}

export function fittedSize(frame: Size, viewport: Size): Size {
  if (!validSize(frame) || !validSize(viewport)) return { width: 0, height: 0 };
  const scale = Math.min(viewport.width / frame.width, viewport.height / frame.height);
  return { width: frame.width * scale, height: frame.height * scale };
}

export function toImagePoint(tap: Point, fitted: Size): Point | null {
  if (!validSize(fitted)) return null;
  const point = { x: tap.x / fitted.width, y: tap.y / fitted.height };
  return validPoint(point) ? point : null;
}

export type Scale =
  | { kind: "usable"; mmPerPixel: number }
  | { kind: "uncertain"; reason: "missing-ruler" | "unverified-ruler" | "invalid-ruler" };

export function calibrate(frame: Size, ruler: Ruler | null): Scale {
  if (!ruler) return { kind: "uncertain", reason: "missing-ruler" };
  if (!validSize(frame) || !validPoint(ruler.from) || !validPoint(ruler.to)
      || !Number.isFinite(ruler.millimeters) || ruler.millimeters <= 0) {
    return { kind: "uncertain", reason: "invalid-ruler" };
  }
  const span = pixels(ruler.from, ruler.to, frame);
  if (span < 5) return { kind: "uncertain", reason: "invalid-ruler" };
  if (!ruler.verified) return { kind: "uncertain", reason: "unverified-ruler" };
  return { kind: "usable", mmPerPixel: ruler.millimeters / span };
}

export function traceLength(frame: Size, trace: readonly Point[], scale: Scale): number | null {
  if (scale.kind !== "usable" || !validSize(frame) || trace.length < 2
      || !trace.every(validPoint)) return null;
  let span = 0;
  for (let i = 1; i < trace.length; i += 1) {
    span += pixels(trace[i - 1], trace[i], frame);
  }
  return span > 0 ? span * scale.mmPerPixel : null;
}
