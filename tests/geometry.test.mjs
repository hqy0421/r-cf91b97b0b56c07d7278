import { test } from "node:test";
import assert from "node:assert/strict";
import { calibrate, fittedSize, toImagePoint, traceLength } from "../src/optics/geometry.ts";

test("two dimensions are needed to measure a diagonal on a non-square image", () => {
  const size = { width: 600, height: 300 };
  const start = { x: 0.1, y: 0.1 };
  const ruler = { from: start, to: { x: 0.3, y: 0.1 }, millimeters: 20, verified: true };
  const scale = calibrate(size, ruler);
  assert.equal(scale.kind, "usable");
  const points = [start, { x: 0.4, y: 0.1 }, { x: 0.4, y: 0.5 }];
  assert.ok(Math.abs(traceLength(size, points, scale) - 50) < 1e-9);
  assert.equal(traceLength(size, [start, start], scale), null);
  assert.equal(traceLength(size, [{ x: -1, y: 0 }, start], scale), null);
});

test("fitting to a phone or landscape viewport preserves the normalized image point", () => {
  const original = { width: 600, height: 420 };
  assert.deepEqual(fittedSize(original, { width: 300, height: 300 }), { width: 300, height: 210 });
  assert.deepEqual(fittedSize(original, { width: 600, height: 210 }), { width: 300, height: 210 });
  assert.deepEqual(toImagePoint({ x: 75, y: 105 }, { width: 300, height: 210 }), { x: 0.25, y: 0.5 });
  assert.equal(toImagePoint({ x: 301, y: 105 }, { width: 300, height: 210 }), null);
});

test("scale separates missing, invalid and unverified rulers", () => {
  const frame = { width: 600, height: 420 };
  const ruler = { from: { x: 0, y: 0 }, to: { x: 0.5, y: 0 }, millimeters: 30, verified: false };
  assert.deepEqual(calibrate(frame, null), { kind: "uncertain", reason: "missing-ruler" });
  assert.deepEqual(calibrate(frame, ruler), { kind: "uncertain", reason: "unverified-ruler" });
  assert.deepEqual(calibrate(frame, { ...ruler, to: ruler.from, verified: true }), { kind: "uncertain", reason: "invalid-ruler" });
});
