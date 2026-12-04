# ConserveField

ConserveField is an offline condition workbook for collection staff who need to compare one physical inspection point across installation and transport. The glazed jar, paper study, inspection photographs and case history are synthetic.

## Run

Use Node 22.18 or newer and npm. Install the Expo toolchain once, then use the bundled evidence offline.

```sh
npm install --no-audit --no-fund
npm run typecheck
npm test
npm run demo
npm run build:web
npm run web
```

The core tests and replay can also run on a clean checkout using `node --test tests/*.test.mjs` and `node scripts/replay.mjs`. Build output is in `dist/`. Use `npm start` with a compatible Expo SDK 54 client or native development build for camera capture. The web app uses bundled photos for offline practice. Native captures go in the app document directory. Browser and native workbooks use local storage provided by AsyncStorage and are independent. There is no network sync.

## Walk through the workbook

1. Open **Reinspect**, select **Rim**, then choose **Before obs-2** and **After obs-3**. The view changed and the old ruler was unverified. The app retains both photos and shows an uncertain change with no difference in millimeters. Choose **Before obs-1** and **After obs-4** to see the measurable front-on follow-up.
2. Open **Transfer**. The seeded transfer from Study store to North gallery still refers to observations 2 and 3. Its dispatch is stamped `2026-11-14 19:00 UTC+08:00` (Shanghai) and its receipt `2026-11-14 10:00 UTC-05:00` (New York): the wall labels run backwards while the absolute order is `11:00Z → 15:00Z`, so the chronology line explains the apparent reversal and the handover is valid. The foot ring has no paired evidence, and the Loading bay humidity reading is out of limits during transit.
3. Open **Capture**, select the inspection point and a sample or native photo, then mark two ruler positions and enter their actual distance. Use **Crack points** to mark the path in order. In the sample jar photos the prominent ruler ticks around image x=60 and x=180 are 20 mm apart. Verify the ruler only when its marks are in the same plane as the crack. Save observations with uncertain rulers to retain the visual evidence; each capture keeps both the epoch and the device's local wall time and offset.
4. Sign a new dispatch with the local-time field: enter the wall clock and IANA zone shown at the handover site (blank uses this device clock and zone), and pick first/second occurrence if the hour repeats during the autumn change. Take and save a later observation for the rim, then sign receipt at the second site. Ordering is judged on absolute instants, so reversed wall labels across zones still sign; a truly earlier instant is rejected with the precede error. Open each frozen photograph from the dossier. Add a temperature/humidity reading or a change explanation in **Conditions** with the same local-time field. Only readings and explanations whose absolute instant falls inside the inclusive checkpoint window contribute to the transfer environment summary, and reports keep the originally entered local label even if the device later changes zone.

## Time zones and cross-site handovers

Every signed moment stores two facts: the absolute instant (`at` / `capturedAt`, epoch ms — the source of truth for ordering and window membership) and the local clock the person saw, a `LocalClock` descriptor:

- `wall`: `YYYY-MM-DD HH:mm` exactly as shown on the site clock;
- `zone`: the IANA zone (e.g. `Asia/Shanghai`, `America/New_York`, `Europe/Berlin`);
- `offsetMinutes`: the UTC offset east of UTC in effect at that instant;
- `pass`: `0` for the first pass of a repeated autumn hour, `1` for the second pass, or `null`;
- `abbreviation`: the short zone name supplied by `Intl` (EDT/EST, or `GMT+8` depending on ICU data).

The descriptor is attached to dispatch and receipt checkpoints, sensor readings and explanations, device-captured photographs, inspection rounds and care actions, and it persists inside the version-one workbook JSON with no schema bump.

- **Cross-zone order.** `compareChronology` compares epochs first. A negative delta is a real sequence error and the custody layer throws `Receipt cannot precede dispatch.` (the existing `/precede/` contract). When both local walls exist but the receipt wall string is earlier while the epoch is later, the result is `wall-clock-reversed`: informational only, and signing succeeds.
- **Fall-back ambiguity.** For `2026-11-01 01:30` in `America/New_York` the two candidates are the EDT first pass at `05:30Z` (`UTC-04:00`, pass 0) and the EST second pass at `06:30Z` (`UTC-05:00`, pass 1). With no explicit pass the core throws `AmbiguousLocalTimeError` carrying the ordered candidates — the resolver never picks an offset by itself. The entry field renders both choices and records the selected pass. A spring-forward gap (e.g. `2026-03-08 02:30` New York) raises `NonexistentLocalTimeError`.
- **Edge attribution and durable display.** Transfer windows are inclusive (`at >= start && at <= end`); readings exactly on a checkpoint instant belong to the transfer. Labels are rendered from the stored descriptor (`formatClock` / `recordTimeLabel`) alongside the UTC instant. Re-rendering one epoch under a new device zone (the second New York pass viewed in Shanghai shows `14:30 UTC+08:00`) never overwrites the record: the dossier and registers still show `01:30 UTC-05:00 · second occurrence`.
- **Traceback from spreadsheets.** `findTransfersAt(transfers, at)` returns every transfer whose inclusive window contains an instant. The custody register text search matches preserved wall text, IANA zone, offset and first/second-pass wording on checkpoints *and* on the readings and notes inside each transfer; the activity register search matches the same local text. The dossier (`dossierText`) is the shareable one-page record with Dispatch/Receipt local lines, UTC instants and the chronology note.

The dependency-free model is `src/time/clock.ts`; `src/time.ts`, `src/timezone.ts`, `src/time/index.ts`, `src/time/timezone.ts` and `src/time/local-time.ts` are re-export entry points. `tests/timezone-model.test.mjs` exercises the DST cases, cross-zone chronology, session commands, JSON reopen, edge inclusion and local-text traceback.

## Evidence rules

- A photo carries original dimensions, object and anchor identity, direction, timestamp, ordered crack points and an optional ruler. In locally verified calibration, the photo's pixel-space polyline length is converted to millimeters by the ruler.
- The baseline only permits comparison between two chronological observations of the same anchor with the same direction, verified scales and usable traces. An absolute difference of up to 0.50 mm is stable. Environment flags give context.
- Dispatch freezes a list of anchor and observation IDs from its cutoff. Receipt uses the same anchor list and evidence captured during the journey, excluding the dispatch observation itself. Missing checkpoint evidence stays visible. New observations do not replace signed IDs.
- The app stores a version-one workbook and serializes writes before exposing each new snapshot. Active form drafts are held in memory while their screen remains open.

## Workbook tools

The **Tools** tab opens the photo library, consecutive-condition comparisons, climate series, excursion groups, the custody register, journey stations and workbook activity. Open an inspection round to check off selected points with their original photographs and notes. In **Care actions**, assign a follow-up from a specific photograph, find work by due date and record its completion. Both workflows persist locally and appear in the activity register. The custody register can share the selected transfer report as text.
