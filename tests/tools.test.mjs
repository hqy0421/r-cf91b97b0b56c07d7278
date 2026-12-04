import assert from "node:assert/strict";
import { test } from "node:test";
import { sampleTime, sampleWorkbook } from "../src/journal/sample.ts";
import { openWorkbook } from "../src/journal/workbook.ts";
import { workbookActivity } from "../src/journal/activity.ts";
import { workbookAudit } from "../src/journal/notebook-audit.ts";
import { viewRound } from "../src/assessment/rounds.ts";
import { careTaskRegister } from "../src/assessment/care-tasks.ts";
import { comparisonSeries } from "../src/assessment/comparisons.ts";
import { plateInventory } from "../src/assessment/inventory.ts";
import { photoAnalysis } from "../src/optics/capture-quality.ts";
import { excursionEpisodes } from "../src/climate/episodes.ts";
import { transferStations } from "../src/custody/stations.ts";
import { inspectionDocument } from "../src/custody/dossier.ts";

test("the photo library and history still apply existing measurement and direction rules", () => {
  const book = sampleWorkbook();
  const jar = book.objects[0];
  const result = plateInventory(jar, book.observations, { objectId: jar.id, anchorId: "rim", quality: "measurable" });
  assert.deepEqual(result.observations.map(({ item }) => item.id), ["obs-4", "obs-3", "obs-1"]);
  const close = photoAnalysis(book.observations[1].media, book.observations[1].trace, book.observations[1].ruler);
  assert.equal(close.millimeters, null);
  assert.ok(close.tracePixelLength > 0);
  const history = comparisonSeries(jar, book.observations, "rim", { view: "front" });
  assert.equal(history.count, 3);
  assert.equal(history.counts.uncertain, 2);
  assert.deepEqual(history.pairs.map((row) => [row.before.id, row.after.id]), [["obs-2", "obs-4"], ["obs-1", "obs-2"]]);
});

test("journey stations use signed times and the environmental review separates interruptions", () => {
  const book = sampleWorkbook();
  const jar = book.objects[0];
  const transfer = book.transfers[0];
  const station = transferStations(transfer, jar, book.readings, book.notes, sampleTime + 100_000_000);
  assert.equal(station.readingCount, 2);
  assert.equal(station.points.find((site) => site.label === "North gallery").readings.length, 0);
  assert.equal(station.points.find((site) => site.label === "Loading bay").outside.length, 1);
  const dossier = inspectionDocument(jar, transfer, book.observations, book.readings, book.notes, sampleTime + 100_000_000);
  assert.equal(dossier.rows[0].arrival, "obs-3");
  const material = [
    { id: "a", at: sampleTime, humidity: 66 }, { id: "b", at: sampleTime + 20 * 60_000, humidity: 71 },
    { id: "c", at: sampleTime + 30 * 60_000, humidity: 65 }, { id: "d", at: sampleTime + 35 * 60_000, humidity: 70 },
  ].map((row) => ({ ...row, location: "Bay", celsius: 22, objectId: jar.id }));
  const study = excursionEpisodes(jar, material, { windowMinutes: 25 });
  assert.deepEqual(study.episodes.map((row) => row.readings), [["d"], ["a", "b"]]);
});

test("round and care writes persist with their own photo and fail on cross-object evidence", async () => {
  let data = null;
  const storage = { getItem: async () => data, setItem: async (key, value) => { data = value; } };
  const session = await openWorkbook(storage, sampleWorkbook);
  const objectId = "vessel";
  const now = sampleTime + 36_000_000;
  await session.submit({ kind: "round-start", value: { objectId, label: "Morning", operator: "Conservator", when: now, anchors: ["rim"] } });
  const roundId = session.snapshot().rounds[0].id;
  await assert.rejects(session.submit({ kind: "round-close", value: { objectId, roundId, operator: "Conservator", at: now } }), /every assigned/);
  await session.submit({ kind: "round-point", value: { objectId, roundId, anchorId: "rim", observationId: "obs-4", operator: "Conservator", at: now, note: "Observed front-on" } });
  await session.submit({ kind: "round-close", value: { objectId, roundId, operator: "Conservator", at: now + 1000 } });
  const task = { objectId, anchorId: "rim", evidenceId: "obs-4", action: "Check the mount", openedBy: "Conservator",
    openedAt: now, dueAt: now + 2000, priority: "soon", note: "Confirm supported clearance" };
  await assert.rejects(session.submit({ kind: "care-open", value: { ...task, evidenceId: "obs-5" } }), /existing photograph/);
  await session.submit({ kind: "care-open", value: task });
  const taskId = session.snapshot().care[0].id;
  await session.submit({ kind: "care-close", value: { objectId, taskId, result: "No contact", closedBy: "Reviewer", closedAt: now + 1000 } });
  const restored = (await openWorkbook(storage, sampleWorkbook)).snapshot();
  const jar = restored.objects[0];
  const view = viewRound(restored.rounds[0], jar, restored.observations);
  assert.equal(view.recorded, 1);
  assert.equal(view.points[0].observation.id, "obs-4");
  assert.equal(careTaskRegister(jar, restored.care, restored.observations, { now: now + 3000 }).counts.completed, 1);
  assert.equal(workbookActivity(restored, { objectId, type: "care" }).total, 2);
  assert.equal(workbookAudit(restored).needsReview, 0);
  const missing = { ...restored, observations: restored.observations.filter(({ id }) => id !== "obs-4") };
  const findings = new Set(workbookAudit(missing).issues.map((row) => row.code));
  assert.ok(findings.has("care-photo") && findings.has("round-photo"));
});
