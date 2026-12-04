import { test } from "node:test";
import assert from "node:assert/strict";
import { compare, observationsFor } from "../src/assessment/evidence.ts";
import { excursions } from "../src/climate/conditions.ts";
import { inspectTransfer } from "../src/custody/transfer.ts";
import { SAMPLE_PHOTOS, sampleTime, sampleWorkbook } from "../src/journal/sample.ts";
import { openWorkbook, WORKBOOK_KEY } from "../src/journal/workbook.ts";

function memory() {
  let raw = null;
  let rejectWrite = false;
  return {
    failNextWrite() { rejectWrite = true; },
    async getItem(key) { assert.equal(key, WORKBOOK_KEY); return raw; },
    async setItem(key, value) {
      assert.equal(key, WORKBOOK_KEY);
      if (rejectWrite) { rejectWrite = false; throw new Error("disk full"); }
      raw = value;
    },
  };
}

const hour = 3_600_000;
const submit = (session, kind, value) => session.submit({ kind, value });

test("an unreliable departure ruler and a changed direction keep growth uncertain", () => {
  const book = sampleWorkbook();
  const [front, oldRuler, oblique, followup] = book.observations;
  const result = compare(oldRuler, oblique);
  assert.deepEqual(result.reasons, ["view-changed", "before:unverified-ruler"]);
  assert.equal(result.kind, "uncertain");
  assert.equal(result.deltaMm, null);
  assert.equal(compare(front, followup).kind, "longer");
  assert.equal(compare(followup, front).kind, "uncertain");
  assert.equal(compare(front, book.observations[4]).kind, "uncertain");
});

test("the seeded transfer resolves frozen evidence, even with a later front follow-up", () => {
  const book = sampleWorkbook();
  const result = inspectTransfer(book.transfers[0], book.objects[0], book.observations, book.readings, book.notes, Infinity);
  assert.deepEqual(result.rows.map(row => [row.anchorId, row.departureId, row.arrivalId]), [
    ["rim", "obs-2", "obs-3"], ["foot", null, null],
  ]);
  assert.equal(result.rows[0].comparison.kind, "uncertain");
  assert.deepEqual(result.climate.readings.map(reading => reading.id), ["reading-7", "reading-8"]);
  assert.deepEqual(result.climate.flagged.map(item => item.flags), [["relative humidity"]]);
  assert.deepEqual(result.climate.notes.map(note => note.id), ["note-10"]);
});

test("capture, dispatch, intake and reopen retain the intended anchor and time", async () => {
  const storage = memory();
  const session = await openWorkbook(storage, sampleWorkbook);
  const start = sampleTime + 10 * hour;
  const observation = session.snapshot().observations[0];
  const { id: unused, ...base } = observation;
  await submit(session, "observe", { ...base, capturedAt: start });
  const first = session.snapshot().observations.at(-1);
  const pending = await submit(session, "dispatch", { objectId: "vessel", at: start, place: "Study store" });
  const transfer = pending.transfers.at(-1);
  await assert.rejects(submit(session, "receive", { objectId: "vessel", transferId: transfer.id, at: start - 1, place: "Gallery" }), /precede/);
  await submit(session, "observe", {
    ...base, media: SAMPLE_PHOTOS["vessel-repeat"], anchorId: "rim", capturedAt: start + hour,
    trace: [...base.trace, { x: .55, y: .52 }],
  });
  const second = session.snapshot().observations.at(-1);
  await submit(session, "receive", { objectId: "vessel", transferId: transfer.id, at: start + hour, place: "Gallery" });
  await submit(session, "observe", { ...base, anchorId: "rim", capturedAt: start + 2 * hour });
  const reopened = (await openWorkbook(storage, sampleWorkbook)).snapshot();
  const dossier = inspectTransfer(reopened.transfers.at(-1), reopened.objects[0], reopened.observations, reopened.readings, reopened.notes, Infinity);
  assert.deepEqual(dossier.rows.map(row => [row.departureId, row.arrivalId]), [
    [first.id, second.id], [null, null],
  ]);
  assert.equal(dossier.rows[0].comparison.kind, "longer");
  assert.equal(observationsFor(reopened.observations, "vessel", "rim")[1].id, second.id);
});

test("storage rejects an action without publishing it and lets queued actions proceed", async () => {
  const storage = memory();
  const session = await openWorkbook(storage, sampleWorkbook);
  const notifications = [];
  const unsubscribe = session.subscribe(() => notifications.push(session.snapshot().nextId));
  const initial = session.snapshot();
  storage.failNextWrite();
  const first = submit(session, "explain", { objectId: "vessel", at: sampleTime, text: "Rejected" });
  const second = submit(session, "explain", { objectId: "plate", at: sampleTime, text: "Retained" });
  await assert.rejects(first, /disk full/);
  const result = await second;
  unsubscribe();
  assert.deepEqual(notifications, [initial.nextId + 1]);
  assert.equal(result.notes.length, initial.notes.length + 1);
  assert.equal(result.notes.at(-1).text, "Retained");
  assert.deepEqual((await openWorkbook(storage, sampleWorkbook)).snapshot(), result);
});

test("different materials and invalid environmental readings remain distinguishable", async () => {
  const session = await openWorkbook(memory(), sampleWorkbook);
  const input = { at: sampleTime, celsius: 23, humidity: 57, location: "Gallery" };
  await submit(session, "read", { ...input, objectId: "plate" });
  const reading = session.snapshot().readings.at(-1);
  assert.deepEqual(excursions("paper", reading), ["relative humidity"]);
  assert.deepEqual(excursions("glazed-ceramic", reading), []);
  await assert.rejects(submit(session, "read", { ...input, humidity: 101, objectId: "plate" }), /RH/);
});
