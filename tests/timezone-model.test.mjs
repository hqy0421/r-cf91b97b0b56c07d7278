import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeLocal,
  coerceTime,
  compareChronology,
  formatClock,
  formatInstantInZone,
  isAmbiguousLocalTime,
  localClockAt,
  recordTimeLabel,
  resolveLocal,
  wallToEpoch,
} from "../src/time/clock.ts";
import {
  dispatch,
  findTransfersAt,
  receive,
} from "../src/custody/transfer.ts";
import { conditionsBetween } from "../src/climate/conditions.ts";
import { excursionEpisodes } from "../src/climate/episodes.ts";
import { inspectionDocument, dossierText } from "../src/custody/dossier.ts";
import { transferInventory } from "../src/custody/inventory.ts";
import { workbookActivity } from "../src/journal/activity.ts";
import { sampleWorkbook } from "../src/journal/sample.ts";
import { decode, openWorkbook, WORKBOOK_KEY } from "../src/journal/workbook.ts";

const HOUR = 3_600_000;
const FALL_WALL = "2026-11-01 01:30";
const NY = "America/New_York";
const SH = "Asia/Shanghai";

function memoryStorage() {
  const store = { raw: null };
  return {
    store,
    async getItem(key) {
      assert.equal(key, WORKBOOK_KEY);
      return store.raw;
    },
    async setItem(key, value) {
      assert.equal(key, WORKBOOK_KEY);
      store.raw = value;
    },
  };
}

function seeded() {
  const book = sampleWorkbook();
  return { book, object: book.objects[0], observations: book.observations };
}

test("an unambiguous local wall resolves with the zone offset the person saw", () => {
  const resolved = resolveLocal({ wall: "2026-11-14 19:00", zone: SH });
  assert.equal(resolved.at, Date.UTC(2026, 10, 14, 11, 0));
  assert.equal(resolved.offsetMinutes, 480);
  assert.equal(resolved.wall, "2026-11-14 19:00");
  assert.equal(resolved.zone, SH);
  assert.equal(resolved.pass, null);
  const clock = localClockAt(resolved.at, SH);
  assert.equal(clock.wall, "2026-11-14 19:00");
  assert.equal(clock.offsetMinutes, 480);
  assert.match(formatClock(clock), /2026-11-14 19:00 UTC\+08:00/);
});

test("the repeated autumn hour yields two ordered candidates and never auto-guesses", () => {
  const survey = analyzeLocal({ wall: FALL_WALL, zone: NY });
  assert.equal(survey.status, "ambiguous");
  if (survey.status !== "ambiguous") throw new Error("expected ambiguity");
  assert.equal(survey.candidates.length, 2);
  const [first, second] = survey.candidates;
  // First pass: EDT (UTC-04:00) at 05:30Z; second pass: EST (UTC-05:00) at 06:30Z.
  assert.equal(first.at, Date.UTC(2026, 10, 1, 5, 30));
  assert.equal(first.offsetMinutes, -240);
  assert.equal(first.pass, 0);
  assert.equal(first.abbreviation, "EDT");
  assert.equal(second.at, Date.UTC(2026, 10, 1, 6, 30));
  assert.equal(second.offsetMinutes, -300);
  assert.equal(second.pass, 1);
  assert.equal(second.abbreviation, "EST");

  assert.throws(
    () => resolveLocal({ wall: FALL_WALL, zone: NY }),
    (error) => isAmbiguousLocalTime(error)
      && error.candidates.length === 2
      && /occurs twice/.test(error.message)
      && /Choose the first[\s\S]*second[\s\S]*occurrence/.test(error.message),
  );
});

test("an explicit first/second pass chooses the correct instant and durable label", () => {
  const first = resolveLocal({ wall: FALL_WALL, zone: NY, pass: "first" });
  assert.equal(first.at, Date.UTC(2026, 10, 1, 5, 30));
  assert.equal(first.offsetMinutes, -240);
  assert.equal(first.pass, 0);
  assert.match(formatClock({ ...first, pass: 0 }), /first occurrence/);

  const second = resolveLocal({ wall: FALL_WALL, zone: NY, pass: "standard" });
  assert.equal(second.at, Date.UTC(2026, 10, 1, 6, 30));
  assert.equal(second.offsetMinutes, -300);
  assert.equal(second.pass, 1);
  const label = formatClock({ wall: second.wall, zone: second.zone, offsetMinutes: second.offsetMinutes,
    pass: 1, abbreviation: second.abbreviation });
  assert.match(label, /2026-11-01 01:30 UTC-05:00 EST · second occurrence/);

  // Numeric and alias pass choices all map to the same two instants.
  assert.equal(resolveLocal({ wall: FALL_WALL, zone: NY, pass: 0 }).at, first.at);
  assert.equal(resolveLocal({ wall: FALL_WALL, zone: NY, pass: "earlier" }).at, first.at);
  assert.equal(resolveLocal({ wall: FALL_WALL, zone: NY, pass: "daylight" }).at, first.at);
  assert.equal(resolveLocal({ wall: FALL_WALL, zone: NY, pass: 1 }).at, second.at);
  assert.equal(resolveLocal({ wall: FALL_WALL, zone: NY, pass: "later" }).at, second.at);
  assert.equal(resolveLocal({ wall: FALL_WALL, zone: NY, pass: "second occurrence" }).at, second.at);
});

test("a spring-forward gap is reported as nonexistent rather than shifted", () => {
  const survey = analyzeLocal({ wall: "2026-03-08 02:30", zone: NY });
  assert.equal(survey.status, "invalid");
  assert.throws(() => resolveLocal({ wall: "2026-03-08 02:30", zone: NY }), /does not exist/);
  assert.throws(() => resolveLocal({ wall: "2026-03-08 02:30", zone: "Not/AZone" }), /Unknown time zone/);
});

test("chronology allows wall-clock reversal across zones but rejects true disorder", () => {
  // Shanghai dispatch 19:00 (+08) = 11:00Z; New York receipt 10:00 (-05) = 15:00Z.
  const dispatchAt = Date.UTC(2026, 10, 14, 11, 0);
  const receiptAt = Date.UTC(2026, 10, 14, 15, 0);
  const dispatch = { at: dispatchAt, local: localClockAt(dispatchAt, SH) };
  const receipt = { at: receiptAt, local: localClockAt(receiptAt, NY) };
  assert.equal(dispatch.local.wall, "2026-11-14 19:00");
  assert.equal(receipt.local.wall, "2026-11-14 10:00");

  const cross = compareChronology(dispatch, receipt);
  assert.equal(cross.ordered, true);
  assert.equal(cross.wallReversed, true);
  assert.equal(cross.kind, "wall-clock-reversed");
  assert.equal(cross.deltaMs, 4 * HOUR);
  assert.match(cross.message, /different UTC offsets/);
  assert.match(cross.message, /can be signed/);

  const plain = compareChronology(
    { at: dispatchAt, local: { ...dispatch.local, zone: SH, wall: "2026-11-14 11:00", offsetMinutes: 480 } },
    { at: receiptAt, local: { ...receipt.local, zone: SH, wall: "2026-11-14 15:00", offsetMinutes: 480 } },
  );
  assert.equal(plain.kind, "in-order");
  assert.equal(plain.wallReversed, false);

  const backwards = compareChronology(receipt, dispatch);
  assert.equal(backwards.ordered, false);
  assert.equal(backwards.kind, "out-of-order");
  assert.ok(backwards.deltaMs < 0);
  assert.match(backwards.message, /earlier than dispatch/);
});

test("the custody domain still throws the precede error for a truly earlier receipt", () => {
  const { book, object, observations } = seeded();
  const at = Date.UTC(2026, 11, 3, 2, 0);
  const out = dispatch("transfer-order", object, observations, at, "Station A", localClockAt(at, SH));
  assert.throws(
    () => receive(out, object, observations, at - HOUR, "Station B", localClockAt(at - HOUR, NY)),
    /precede/,
  );
  // Equal instants are allowed (edge inclusion / simultaneous checkpoints).
  const same = receive(out, object, observations, at, "Station B", localClockAt(at, SH));
  assert.equal(same.in.at, at);
});

test("transfer windows attribute edge instants inclusively and reverse-find transfers", () => {
  const { object, observations } = seeded();
  const start = Date.UTC(2026, 10, 14, 11, 0);
  const end = Date.UTC(2026, 10, 14, 15, 0);
  const transfer = receive(
    dispatch("transfer-edge", object, observations, start, "A", localClockAt(start, SH)),
    object, observations, end, "B", localClockAt(end, NY),
  );
  assert.deepEqual(findTransfersAt([transfer], start).map(t => t.id), ["transfer-edge"]);
  assert.deepEqual(findTransfersAt([transfer], end).map(t => t.id), ["transfer-edge"]);
  assert.deepEqual(findTransfersAt([transfer], start - 1), []);
  assert.deepEqual(findTransfersAt([transfer], end + 1), []);

  const open = dispatch("transfer-open", object, observations, start, "A", localClockAt(start, SH));
  assert.deepEqual(findTransfersAt([open], end + 100 * HOUR).map(t => t.id), ["transfer-open"]);

  // Sensor readings on the exact window edges belong to the transfer window.
  const mk = (id, at) => ({ id, objectId: "vessel", at, celsius: 20, humidity: 50, location: "Edge" });
  const readings = [mk("r-start", start), mk("r-end", end), mk("r-before", start - 1), mk("r-after", end + 1)];
  const window = conditionsBetween("glazed-ceramic", "vessel", readings, [], start, end);
  assert.deepEqual(window.readings.map(r => r.id), ["r-start", "r-end"]);
});

test("excursion episodes carry the original local clocks of their boundary readings", () => {
  const { object } = seeded();
  const start = Date.UTC(2026, 10, 14, 13, 0); // 13:00Z -> Berlin 14:00 CET/GMT+1
  const readings = [
    { id: "r-a", objectId: "vessel", at: start, celsius: 22, humidity: 70, location: "Loading bay",
      local: localClockAt(start, "Europe/Berlin") },
    { id: "r-b", objectId: "vessel", at: start + 30 * 60_000, celsius: 22, humidity: 72, location: "Loading bay",
      local: localClockAt(start + 30 * 60_000, "Europe/Berlin") },
  ];
  const report = excursionEpisodes(object, readings, { windowMinutes: 60 });
  assert.equal(report.episodes.length, 1);
  const episode = report.episodes[0];
  assert.equal(episode.metric, "humidity");
  assert.equal(episode.fromLocal.wall, "2026-11-14 14:00");
  assert.equal(episode.toLocal.wall, "2026-11-14 14:30");
  const label = recordTimeLabel({ at: episode.from, local: episode.fromLocal });
  assert.match(label, /2026-11-14 14:00 UTC\+01:00/);
});

test("a stored original local label survives the device changing time zone", () => {
  const secondPassAt = Date.UTC(2026, 10, 1, 6, 30); // NY 01:30 EST second occurrence
  const stored = localClockAt(secondPassAt, NY);
  assert.equal(stored.wall, FALL_WALL);
  assert.equal(stored.offsetMinutes, -300);
  assert.equal(stored.pass, 1);

  const label = recordTimeLabel({ at: secondPassAt, local: stored });
  assert.match(label, /2026-11-01 01:30/);
  assert.match(label, /UTC-05:00/);
  assert.match(label, /second occurrence/);

  // The same absolute instant rendered on a device now set to Shanghai is 14:30.
  const deviceView = localClockAt(secondPassAt, SH);
  assert.equal(deviceView.wall, "2026-11-01 14:30");
  assert.match(formatInstantInZone(secondPassAt, SH), /2026-11-01 14:30 UTC\+08:00/);
  // The record still shows the originally entered New York clock, never 14:30.
  assert.doesNotMatch(label, /14:30/);
  assert.equal(recordTimeLabel({ at: secondPassAt }), "2026-11-01 06:30 UTC");
});

test("coerceTime accepts epochs, wall strings, offsets, pass aliases and canonical pairs", () => {
  const epoch = Date.UTC(2026, 10, 14, 11, 0);
  assert.deepEqual(coerceTime(epoch), { at: epoch, local: null });
  assert.equal(coerceTime(String(epoch)).at, epoch);

  const naive = coerceTime("2026-11-14 19:00");
  assert.equal(naive.at, Date.UTC(2026, 10, 14, 19, 0)); // bare wall keeps UTC interpretation
  assert.equal(naive.local.zone, "UTC");

  const iso = coerceTime("2026-11-14T11:00:00Z");
  assert.equal(iso.at, epoch);
  assert.equal(iso.local, null);

  const rich = coerceTime({ wall: FALL_WALL, timeZone: NY, occurrence: "first" });
  assert.equal(rich.at, Date.UTC(2026, 10, 1, 5, 30));
  assert.equal(rich.local.pass, 0);
  assert.equal(rich.local.offsetMinutes, -240);

  const canonicalPair = coerceTime({ at: 5_000, local: {
    wall: FALL_WALL, zone: NY, offsetMinutes: -300, pass: 1, abbreviation: "EST",
  } });
  assert.equal(canonicalPair.at, 5_000);
  assert.equal(canonicalPair.local.pass, 1);
  assert.equal(canonicalPair.local.offsetMinutes, -300);

  assert.throws(() => coerceTime({ wall: FALL_WALL, zone: NY }), /occurs twice/);

  const blank = coerceTime(null, { now: 42, zone: "UTC" });
  assert.equal(blank.at, 42);
  assert.equal(blank.local.zone, "UTC");
  assert.equal(wallToEpoch("2026-11-14 10:00", -300), Date.UTC(2026, 10, 14, 15, 0));
});

test("the seeded cross-zone transfer is wall-reversed but signable and the dossier keeps originals", () => {
  const { book, object } = seeded();
  const transfer = book.transfers[0];
  assert.equal(transfer.id, "transfer-6");
  assert.equal(transfer.out.place, "Study store");
  assert.equal(transfer.out.local.wall, "2026-11-14 19:00");
  assert.equal(transfer.out.local.offsetMinutes, 480);
  assert.equal(transfer.in.place, "North gallery");
  assert.equal(transfer.in.local.wall, "2026-11-14 10:00");
  assert.equal(transfer.in.local.offsetMinutes, -300);

  const document = inspectionDocument(object, transfer, book.observations, book.readings, book.notes, Infinity);
  assert.equal(document.chronology.kind, "wall-clock-reversed");
  assert.equal(document.chronology.ordered, true);
  assert.equal(document.chronology.wallReversed, true);

  const text = dossierText(document);
  assert.match(text, /Dispatch: Study store · 2026-11-14 19:00 UTC\+08:00/);
  assert.match(text, /Receipt: North gallery · 2026-11-14 10:00 UTC-05:00/);
  assert.match(text, /2026-11-14 11:00 UTC/);
  assert.match(text, /2026-11-14 15:00 UTC/);
  assert.match(text, /Chronology: .*can be signed/);
  // Sensor and note rows keep their own originally entered local clocks.
  assert.match(text, /2026-11-14 14:00 UTC\+01:00[^\n]*Loading bay/); // reading-8 Berlin CET
  assert.match(text, /2026-11-14 14:00 UTC[^\n]*Arrival photo was taken/); // note-10 London
  assert.match(text, /2026-11-14 19:00 UTC\+08:00[^\n]*Study store/); // reading-7 at the dispatch edge

  // Spreadsheet-style lookup from a local sensor wall finds the same transfer.
  const inventory = transferInventory({
    object, transfers: book.transfers, observations: book.observations,
    readings: book.readings, notes: book.notes, now: Infinity,
  }, { text: "2026-11-14 14:00" });
  assert.ok(inventory.rows.some(row => row.transfer.id === "transfer-6"));
  const byOffset = transferInventory({
    object, transfers: book.transfers, observations: book.observations,
    readings: book.readings, notes: book.notes, now: Infinity,
  }, { text: "UTC+08:00" });
  assert.ok(byOffset.rows.some(row => row.transfer.id === "transfer-6"));
});

test("a session signs a cross-zone handover with preserved locals and survives reopening", async () => {
  const storage = memoryStorage();
  const session = await openWorkbook(storage, sampleWorkbook);
  const dAt = Date.UTC(2026, 11, 3, 2, 0); // 02:00Z -> Shanghai 10:00 +08
  const rAt = Date.UTC(2026, 11, 3, 6, 0); // 06:00Z -> New York 01:00 EST -05
  const dLocal = localClockAt(dAt, SH);
  const rLocal = localClockAt(rAt, NY);

  await session.submit({ kind: "dispatch", value: {
    objectId: "vessel", at: dAt, place: "Shanghai study point", local: dLocal,
  } });
  const transferId = session.snapshot().transfers.at(-1).id;
  assert.equal(transferId, "transfer-11"); // seed nextId is 11 and IDs are allocated before increment

  await session.submit({ kind: "receive", value: {
    objectId: "vessel", transferId, at: rAt, place: "New York gallery", local: rLocal,
  } });

  const book = session.snapshot();
  const transfer = book.transfers.find(item => item.id === transferId);
  assert.equal(transfer.out.local.wall, "2026-12-03 10:00");
  assert.equal(transfer.out.local.offsetMinutes, 480);
  assert.equal(transfer.in.local.wall, "2026-12-03 01:00");
  assert.equal(transfer.in.local.offsetMinutes, -300);

  const chronology = compareChronology(transfer.out, transfer.in);
  assert.equal(chronology.kind, "wall-clock-reversed");
  assert.equal(chronology.ordered, true);

  // The activity register carries the same local clock for dispatch/receipt.
  const activity = workbookActivity(book, { objectId: "vessel", type: "dispatch" });
  const event = activity.events.find(item => item.id === transferId && item.type === "dispatch");
  assert.ok(event);
  assert.equal(event.local.wall, "2026-12-03 10:00");
  const localSearch = workbookActivity(book, { objectId: "vessel", terms: "2026-12-03 01:00" });
  assert.ok(localSearch.events.some(item => item.id === transferId && item.type === "receive"));

  // Custody register text search from either local wall reaches this transfer.
  const found = transferInventory({
    object: book.objects[0], transfers: book.transfers, observations: book.observations,
    readings: book.readings, notes: book.notes, now: Infinity,
  }, { text: "2026-12-03 10:00" });
  assert.deepEqual(found.rows.map(row => row.transfer.id), [transferId]);

  // JSON persistence round trip (storage write + decode + reopen).
  const decoded = decode(storage.store.raw);
  assert.equal(decoded.version, 1);
  assert.equal(decoded.transfers.find(item => item.id === transferId).in.local.wall, "2026-12-03 01:00");
  const reopened = (await openWorkbook(storage, sampleWorkbook)).snapshot();
  const restored = reopened.transfers.find(item => item.id === transferId);
  // Abbreviation rendering varies by ICU build; the numeric offset and zone are the durable facts.
  assert.match(restored.out.local.abbreviation ?? "", /^(CST|GMT\+8)$/);
  assert.match(restored.in.local.abbreviation ?? "", /^(EST|GMT-5)$/);
  assert.equal(restored.in.local.pass, null);
});

test("an ambiguous fall-back reading through the session requires a pass and persists it", async () => {
  const storage = memoryStorage();
  const session = await openWorkbook(storage, sampleWorkbook);
  assert.equal(session.snapshot().readings.length, 3);

  // No pass -> the boundary refuses; nothing is written and IDs do not advance.
  await assert.rejects(
    session.submit({ kind: "read", value: {
      objectId: "vessel",
      at: { wall: FALL_WALL, zone: NY },
      celsius: 18, humidity: 45, location: "Fall-back room",
    } }),
    /occurs twice/,
  );
  assert.equal(session.snapshot().readings.length, 3);
  assert.equal(session.snapshot().nextId, 11);

  await session.submit({ kind: "read", value: {
    objectId: "vessel",
    at: { wall: FALL_WALL, zone: NY, pass: 1 },
    celsius: 18, humidity: 45, location: "Fall-back room",
  } });
  const secondPassReading = session.snapshot().readings.at(-1);
  assert.equal(secondPassReading.id, "reading-11");
  assert.equal(secondPassReading.at, Date.UTC(2026, 10, 1, 6, 30));
  assert.equal(secondPassReading.local.pass, 1);
  assert.equal(secondPassReading.local.offsetMinutes, -300);
  assert.match(recordTimeLabel(secondPassReading), /second occurrence/);

  await session.submit({ kind: "read", value: {
    objectId: "vessel",
    at: { wall: FALL_WALL, zone: NY, pass: "first" },
    celsius: 19, humidity: 46, location: "Fall-back room",
  } });
  const firstPassReading = session.snapshot().readings.at(-1);
  assert.equal(firstPassReading.at, Date.UTC(2026, 10, 1, 5, 30));
  assert.equal(firstPassReading.local.pass, 0);
  assert.equal(firstPassReading.local.offsetMinutes, -240);
  assert.match(recordTimeLabel(firstPassReading), /first occurrence/);

  // Reopening keeps the explicit pass identity.
  const reopened = (await openWorkbook(storage, sampleWorkbook)).snapshot();
  const restored = reopened.readings.find(r => r.id === "reading-11");
  assert.equal(restored.local.pass, 1);
  assert.equal(restored.local.wall, FALL_WALL);
});

test("a true instant disorder through the session still fails with the precede message", async () => {
  const storage = memoryStorage();
  const session = await openWorkbook(storage, sampleWorkbook);
  const dispatchAt = Date.UTC(2026, 11, 3, 2, 0);
  await session.submit({ kind: "dispatch", value: {
    objectId: "vessel", at: dispatchAt, place: "Station A", local: localClockAt(dispatchAt, SH),
  } });
  const transferId = session.snapshot().transfers.at(-1).id;
  await assert.rejects(
    session.submit({ kind: "receive", value: {
      objectId: "vessel", transferId, at: dispatchAt - HOUR, place: "Station B",
      local: localClockAt(dispatchAt - HOUR, NY),
    } }),
    /precede/,
  );
  // The failed receipt did not close the transfer.
  const open = session.snapshot().transfers.find(t => t.id === transferId);
  assert.equal(open.in, null);
});

test("time model alias entry points expose the same vocabulary", async () => {
  for (const path of ["../src/time.ts", "../src/timezone.ts", "../src/time/index.ts",
      "../src/time/timezone.ts", "../src/time/local-time.ts"]) {
    const mod = await import(path);
    assert.equal(typeof mod.resolveLocal, "function", path);
    assert.equal(typeof mod.formatClock, "function", path);
    assert.equal(typeof mod.compareChronology, "function", path);
    assert.equal(typeof mod.coerceTime, "function", path);
  }
});
