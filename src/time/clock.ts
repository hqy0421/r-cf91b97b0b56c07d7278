/**
 * Time model for cross-timezone collection handover.
 *
 * Every time-bearing record in ConserveField carries two complementary values:
 *
 * - `at` — the absolute instant, expressed as epoch milliseconds (UTC). It is
 *   the only value used for ordering checkpoints and for deciding which records
 *   fall inside a transfer window. Wall clocks in different zones may look
 *   reversed while `at` order is correct, and that handover is still valid.
 * - `local` — the wall-clock time and UTC offset the person actually saw and
 *   entered, together with the IANA zone and (for the autumn repeated hour)
 *   which pass of the hour was recorded. This descriptor is preserved forever,
 *   even if the device later changes its time zone.
 *
 * During a fall-back transition one wall hour occurs twice. `resolveLocal`
 * returns both candidates and refuses to choose one unless the caller supplies
 * an explicit pass (`0` = first/earlier occurrence, `1` = second/later one).
 * The application never guesses an offset for an ambiguous entry.
 *
 * The module has no runtime dependencies and works with the ICU data bundled
 * with Node / the Hermes/React Native runtime used by the app.
 */

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** `0` = the first (earlier) pass of a repeated hour; `1` = the second (later) pass. */
export type Pass = 0 | 1;

/**
 * The local clock as the recording person saw it. `wall` is always canonical
 * `YYYY-MM-DD HH:mm` (24-hour). `offsetMinutes` is the offset east of UTC in
 * effect for the exact recorded pass (for example -240 for EDT and -300 for
 * EST on the same fall-back wall hour).
 */
export type LocalClock = {
  wall: string;
  zone: string | null;
  offsetMinutes: number;
  pass: Pass | null;
  abbreviation?: string | null;
};

export type WallParts = {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
};

export type ResolvedLocal = {
  /** Absolute instant (epoch ms) identified by the wall time + chosen offset/pass. */
  at: number;
  wall: string;
  zone: string;
  offsetMinutes: number;
  abbreviation: string | null;
  /** Which pass was resolved; null for an unambiguous wall time. */
  pass: Pass | null;
  ambiguous: boolean;
  /** Human-readable description of the chosen pass, e.g. "First occurrence · EDT (UTC-04:00)". */
  occurrenceLabel: string;
};

export type ResolvedTime = { at: number; local: LocalClock | null };

export class LocalTimeError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "LocalTimeError";
    this.code = code;
  }
}

export class AmbiguousLocalTimeError extends LocalTimeError {
  wall: string;
  zone: string;
  candidates: ResolvedLocal[];
  constructor(wall: string, zone: string, candidates: ResolvedLocal[]) {
    super(
      "ambiguous-local-time",
      `Local time ${wall} in ${zone} occurs twice during the autumn clock change. `
        + "Choose the first (daylight) or second (standard) occurrence instead of guessing an offset.",
    );
    this.name = "AmbiguousLocalTimeError";
    this.wall = wall;
    this.zone = zone;
    this.candidates = candidates;
  }
}

export class NonexistentLocalTimeError extends LocalTimeError {
  wall: string;
  zone: string;
  constructor(wall: string, zone: string) {
    super(
      "nonexistent-local-time",
      `Local time ${wall} in ${zone} does not exist because clocks jump forward in the spring. `
        + "Choose a valid local time.",
    );
    this.name = "NonexistentLocalTimeError";
    this.wall = wall;
    this.zone = zone;
  }
}

export function isAmbiguousLocalTime(error: unknown): error is AmbiguousLocalTimeError {
  return error instanceof AmbiguousLocalTimeError;
}

/* ------------------------------------------------------------------ */
/* Zone introspection via Intl                                         */
/* ------------------------------------------------------------------ */

const partFormatters = new Map<string, Intl.DateTimeFormat>();
const nameFormatters = new Map<string, Intl.DateTimeFormat>();

function partFormatter(zone: string): Intl.DateTimeFormat {
  let formatter = partFormatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partFormatters.set(zone, formatter);
  }
  return formatter;
}

export function isValidZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !zone.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** The IANA zone the running device currently reports (for new device-clock records). */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Wall-clock parts rendered in `zone` at the absolute instant `at`. */
export function wallPartsAt(at: number, zone: string): WallParts {
  if (!Number.isFinite(at)) throw new LocalTimeError("invalid-instant", "A valid absolute time is required.");
  const parts = partFormatter(zone).formatToParts(new Date(at));
  const numeric = (type: Intl.DateTimeFormatPartTypes): number => {
    const part = parts.find(item => item.type === type);
    return part ? Number(part.value) : Number.NaN;
  };
  let hour = numeric("hour");
  // Defensive: some ICU builds emit "24" for midnight even with hourCycle h23.
  if (hour === 24) hour = 0;
  return {
    year: numeric("year"),
    month: numeric("month"),
    day: numeric("day"),
    hour,
    minute: numeric("minute"),
    second: Number.isFinite(numeric("second")) ? numeric("second") : 0,
  };
}

/** UTC offset (minutes east of UTC) in effect in `zone` at instant `at`. */
export function zoneOffsetMinutes(at: number, zone: string): number {
  const wall = wallPartsAt(at, zone);
  const wallUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return Math.round((wallUtc - at) / MINUTE_MS);
}

/** Short zone abbreviation at `at`, e.g. "EDT", "EST", "CST", or "GMT+8". */
export function zoneAbbreviation(at: number, zone: string): string | null {
  try {
    let formatter = nameFormatters.get(zone);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" });
      nameFormatters.set(zone, formatter);
    }
    return formatter.formatToParts(new Date(at)).find(part => part.type === "timeZoneName")?.value ?? null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Wall text / offset formatting and parsing                            */
/* ------------------------------------------------------------------ */

const WALL_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;
const pad = (value: number, width = 2) => String(Math.abs(Math.trunc(value))).padStart(width, "0");

export function formatWall(parts: WallParts): string {
  return `${pad(parts.year, 4)}-${pad(parts.month)}-${pad(parts.day)} ${pad(parts.hour)}:${pad(parts.minute)}`;
}

function validWallParts(parts: WallParts): boolean {
  if (parts.month < 1 || parts.month > 12 || parts.day < 1 || parts.day > 31
      || parts.hour < 0 || parts.hour > 23 || parts.minute < 0 || parts.minute > 59
      || parts.second < 0 || parts.second > 59) {
    return false;
  }
  const probe = new Date(Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second));
  return probe.getUTCFullYear() === parts.year
    && probe.getUTCMonth() === parts.month - 1
    && probe.getUTCDate() === parts.day
    && probe.getUTCHours() === parts.hour
    && probe.getUTCMinutes() === parts.minute;
}

/**
 * Parse strict `YYYY-MM-DD HH:mm` (optional seconds, `T` separator accepted).
 * Throws `LocalTimeError` with code `invalid-wall-time` for bad input or
 * impossible calendar dates.
 */
export function parseWall(text: string | WallParts): WallParts {
  if (typeof text !== "string") {
    if (text && Number.isFinite(text.year) && Number.isFinite(text.month)) {
      const parts: WallParts = {
        year: text.year, month: text.month, day: text.day, hour: text.hour, minute: text.minute,
        second: typeof text.second === "number" && Number.isFinite(text.second) ? text.second : 0,
      };
      if (!validWallParts(parts)) throw new LocalTimeError("invalid-wall-time", "The entered date or clock time is invalid.");
      return parts;
    }
    throw new LocalTimeError("invalid-wall-time", "Use local time as YYYY-MM-DD HH:mm (24-hour).");
  }
  const match = WALL_RE.exec(text.trim());
  if (!match) {
    throw new LocalTimeError("invalid-wall-time", "Use local time as YYYY-MM-DD HH:mm (24-hour).");
  }
  const parts: WallParts = {
    year: Number(match[1]), month: Number(match[2]), day: Number(match[3]),
    hour: Number(match[4]), minute: Number(match[5]), second: match[6] ? Number(match[6]) : 0,
  };
  if (!validWallParts(parts)) {
    throw new LocalTimeError("invalid-wall-time", "The entered calendar date or clock time does not exist.");
  }
  return parts;
}

/** Epoch ms for a wall time interpreted at a fixed east-of-UTC offset. */
export function wallToEpoch(wall: string | WallParts, offsetMinutes: number): number {
  const parts = parseWall(wall);
  if (!Number.isFinite(offsetMinutes)) {
    throw new LocalTimeError("invalid-offset", "A UTC offset in minutes is required.");
  }
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
    - Math.round(offsetMinutes) * MINUTE_MS;
}

/** Format an offset as `UTC+08:00`, `UTC-04:00`, or `UTC` for zero. */
export function formatOffset(offsetMinutes: number): string {
  const offset = Math.round(offsetMinutes);
  if (offset === 0) return "UTC";
  const sign = offset > 0 ? "+" : "-";
  const absolute = Math.abs(offset);
  return `UTC${sign}${pad(Math.floor(absolute / 60))}:${pad(absolute % 60)}`;
}

/**
 * Parse an offset supplied as minutes (`480`, `-240`), as `±HH:mm`
 * (`+08:00`, `-04:00`), or as `UTC±HH:mm` / `GMT±H` style text.
 */
export function normalizeOffset(value: number | string): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new LocalTimeError("invalid-offset", "The UTC offset is invalid.");
    return Math.round(value);
  }
  const text = value.trim();
  if (/^[+-]?\d+$/.test(text)) return Number(text);
  const match = /^(?:UTC|GMT)?\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(text);
  if (!match) throw new LocalTimeError("invalid-offset", `Unrecognized UTC offset "${value}".`);
  const hours = Number(match[2]);
  const minutes = match[3] ? Number(match[3]) : 0;
  if (hours > 23 || minutes > 59) throw new LocalTimeError("invalid-offset", `Unrecognized UTC offset "${value}".`);
  return (match[1] === "-" ? -1 : 1) * (hours * 60 + minutes);
}

/** The legacy app label: `2026-11-14 11:00 UTC` for an absolute instant. */
export function utcLabel(at: number): string {
  return new Date(at).toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function occurrenceText(index: number, resolved: ResolvedLocal): string {
  const passName = index === 0 ? "First occurrence" : index === 1 ? "Second occurrence" : `Occurrence ${index + 1}`;
  const zoneName = resolved.abbreviation ? `${resolved.abbreviation} · ` : "";
  return `${passName} · ${zoneName}${formatOffset(resolved.offsetMinutes)}`;
}

function makeResolved(
  at: number, wall: string, zone: string, offsetMinutes: number, pass: Pass | null, ambiguous: boolean,
): ResolvedLocal {
  const abbreviation = zone === "UTC" ? "UTC" : zoneAbbreviation(at, zone);
  const resolved: ResolvedLocal = {
    at, wall, zone, offsetMinutes, abbreviation, pass, ambiguous,
    occurrenceLabel: `${formatOffset(offsetMinutes)}${abbreviation ? ` · ${abbreviation}` : ""}`,
  };
  if (ambiguous && pass !== null) resolved.occurrenceLabel = occurrenceText(pass, resolved);
  return resolved;
}

function normalizePassChoice(choice: unknown): Pass | undefined {
  if (choice === undefined || choice === null || choice === "") return undefined;
  if (choice === 0 || choice === "0" || choice === "first" || choice === "first-occurrence"
      || choice === "first occurrence" || choice === "earlier" || choice === "daylight") {
    return 0;
  }
  if (choice === 1 || choice === "1" || choice === "second" || choice === "second-occurrence"
      || choice === "second occurrence" || choice === "later" || choice === "standard") {
    return 1;
  }
  throw new LocalTimeError("invalid-pass", "Choose the first or second occurrence of the repeated hour.");
}

/** Distinct zone offsets observable on a dense grid around the wall moment. */
function candidateOffsets(wallUtc: number, zone: string): number[] {
  const offsets = new Set<number>();
  for (let step = -56; step <= 56; step += 1) {
    offsets.add(zoneOffsetMinutes(wallUtc + step * 30 * MINUTE_MS, zone));
  }
  offsets.add(zoneOffsetMinutes(wallUtc, zone));
  return [...offsets];
}

export type ResolveLocalInput = {
  wall: string | WallParts;
  /** IANA zone; when omitted (and no fixed offset is given) the wall is read as UTC. */
  zone?: string | null;
  /** Explicit pass for an ambiguous fall-back hour; omitted => throw with candidates. */
  pass?: Pass | number | string | null;
  /** Fixed offset (minutes or `±HH:mm`); bypasses zone rule lookup when supplied. */
  offsetMinutes?: number | string | null;
};

/**
 * Resolve a person-entered local wall time to its absolute instant.
 *
 * - Unambiguous wall time -> one `ResolvedLocal`.
 * - Repeated fall-back hour with no explicit `pass` -> `AmbiguousLocalTimeError`
 *   carrying the ordered candidates (never an automatic guess).
 * - Spring-forward gap -> `NonexistentLocalTimeError`.
 */
export function resolveLocal(input: ResolveLocalInput): ResolvedLocal {
  const parts = parseWall(input.wall);
  const wall = formatWall(parts);
  const zoneInput = typeof input.zone === "string" && input.zone.trim() ? input.zone.trim() : null;
  const hasExplicitOffset = input.offsetMinutes !== undefined && input.offsetMinutes !== null && input.offsetMinutes !== "";
  const explicitOffset = hasExplicitOffset ? normalizeOffset(input.offsetMinutes as number | string) : null;

  if (zoneInput === null) {
    const offset = explicitOffset ?? 0;
    const at = wallToEpoch(wall, offset);
    return makeResolved(at, wall, "UTC", offset, null, false);
  }
  if (!isValidZone(zoneInput)) {
    throw new LocalTimeError("invalid-zone", `Unknown time zone "${zoneInput}". Use an IANA zone such as America/New_York.`);
  }
  if (explicitOffset !== null) {
    const at = wallToEpoch(wall, explicitOffset);
    return makeResolved(at, wall, zoneInput, explicitOffset, null, false);
  }

  const wallUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  const matches: ResolvedLocal[] = [];
  for (const offset of candidateOffsets(wallUtc, zoneInput)) {
    const at = wallUtc - offset * MINUTE_MS;
    const rendered = wallPartsAt(at, zoneInput);
    if (rendered.year === parts.year && rendered.month === parts.month && rendered.day === parts.day
        && rendered.hour === parts.hour && rendered.minute === parts.minute) {
      matches.push(makeResolved(at, wall, zoneInput, offset, null, false));
    }
  }
  const unique = [...new Map(matches.map(item => [item.at, item])).values()].sort((a, b) => a.at - b.at);

  if (unique.length === 0) throw new NonexistentLocalTimeError(wall, zoneInput);
  if (unique.length === 1) return unique[0];

  unique.forEach((candidate, index) => {
    candidate.ambiguous = true;
    candidate.pass = index as Pass;
    candidate.occurrenceLabel = occurrenceText(index, candidate);
  });
  const choice = normalizePassChoice(input.pass);
  if (choice === undefined) {
    throw new AmbiguousLocalTimeError(wall, zoneInput, unique);
  }
  const chosen = unique[Math.min(choice, unique.length - 1)];
  return { ...chosen, pass: choice, ambiguous: true, occurrenceLabel: occurrenceText(choice, chosen) };
}

export type Analysis =
  | { status: "resolved"; resolved: ResolvedLocal }
  | { status: "ambiguous"; candidates: ResolvedLocal[] }
  | { status: "invalid"; error: LocalTimeError };

/** Non-throwing analysis used by entry forms to render ambiguity choices. */
export function analyzeLocal(input: ResolveLocalInput): Analysis {
  try {
    return { status: "resolved", resolved: resolveLocal(input) };
  } catch (error) {
    if (isAmbiguousLocalTime(error)) return { status: "ambiguous", candidates: error.candidates };
    return { status: "invalid", error: error instanceof LocalTimeError ? error : new LocalTimeError("invalid-time", String(error)) };
  }
}

/** Build the persisted `LocalClock` descriptor from a resolved entry. */
export function localClockFromResolved(resolved: ResolvedLocal): LocalClock {
  return {
    wall: resolved.wall,
    zone: resolved.zone,
    offsetMinutes: resolved.offsetMinutes,
    pass: resolved.ambiguous ? resolved.pass : null,
    abbreviation: resolved.abbreviation,
  };
}

/**
 * Describe the local clock of an absolute instant in `zone` (default: the
 * device zone). The pass of a repeated hour is derived from the actual offset
 * in effect at that instant, so a device-clock capture during the fall-back
 * hour records the correct pass instead of guessing.
 */
export function localClockAt(at: number, zone: string = deviceTimeZone()): LocalClock {
  if (!Number.isFinite(at)) throw new LocalTimeError("invalid-instant", "A valid absolute time is required.");
  const zoneName = isValidZone(zone) ? zone : "UTC";
  const wall = formatWall(wallPartsAt(at, zoneName));
  const offsetMinutes = zoneOffsetMinutes(at, zoneName);
  const abbreviation = zoneAbbreviation(at, zoneName);
  let pass: Pass | null = null;
  try {
    const resolved = resolveLocal({ wall, zone: zoneName });
    pass = resolved.pass;
  } catch (error) {
    if (isAmbiguousLocalTime(error)) {
      const matching = error.candidates.find(candidate => candidate.offsetMinutes === offsetMinutes);
      pass = matching?.pass ?? (offsetMinutes <= error.candidates[0].offsetMinutes ? 0 : 1);
    } else {
      throw error;
    }
  }
  return { wall, zone: zoneName, offsetMinutes, pass, abbreviation };
}

/** Render a preserved clock exactly as entered, including offset and pass. */
export function formatClock(clock: LocalClock | null | undefined, options: { zone?: boolean; pass?: boolean } = {}): string {
  if (!clock) return "";
  const showZone = options.zone ?? false;
  const showPass = options.pass ?? true;
  const bits = [clock.wall, formatOffset(clock.offsetMinutes)];
  if (clock.abbreviation) bits.push(clock.abbreviation);
  if (showZone && clock.zone) bits.push(`(${clock.zone})`);
  let label = bits.join(" ");
  if (showPass && clock.pass === 0) label += " · first occurrence";
  if (showPass && clock.pass === 1) label += " · second occurrence";
  return label;
}

/** Short label for a stored record: the original local time when known, else UTC. */
export function recordTimeLabel(marker: { at: number; local?: LocalClock | null } | null | undefined): string {
  if (!marker) return "";
  if (marker.local?.wall) return formatClock(marker.local);
  return utcLabel(marker.at);
}

/** Render an absolute instant in an arbitrary zone (used for "current device zone" views). */
export function formatInstantInZone(at: number, zone: string): string {
  const clock = localClockAt(at, zone);
  return formatClock(clock, { pass: false });
}

/* ------------------------------------------------------------------ */
/* Chronology: absolute order vs. apparent wall-clock order            */
/* ------------------------------------------------------------------ */

export type TimeMarker = { at: number; local?: LocalClock | null };

export type ChronologyKind = "in-order" | "wall-clock-reversed" | "out-of-order";
export type Chronology = {
  ordered: boolean;
  deltaMs: number;
  wallReversed: boolean;
  kind: ChronologyKind;
  message: string;
};

/**
 * Compare two signed moments. Ordering is always decided on absolute instants
 * (`at`). A reversal of the preserved wall strings across zones is reported as
 * `wall-clock-reversed` (informational, still signable); only a negative
 * instant delta is a true sequence error.
 */
export function compareChronology(first: TimeMarker, second: TimeMarker): Chronology {
  const deltaMs = second.at - first.at;
  const wallReversed = Boolean(first.local?.wall && second.local?.wall && second.local!.wall < first.local!.wall);
  if (deltaMs < 0) {
    return {
      ordered: false, deltaMs, wallReversed, kind: "out-of-order",
      message: "The receipt instant is earlier than dispatch in absolute time, so the handover sequence is wrong.",
    };
  }
  if (wallReversed) {
    return {
      ordered: true, deltaMs, wallReversed: true, kind: "wall-clock-reversed",
      message: "The wall clocks look reversed because the sites use different UTC offsets; the absolute instants are in order, so the handover can be signed.",
    };
  }
  return {
    ordered: true, deltaMs, wallReversed: false, kind: "in-order",
    message: "Dispatch and receipt are in absolute time order.",
  };
}

/* ------------------------------------------------------------------ */
/* Tolerant input normalization at the command/storage boundary         */
/* ------------------------------------------------------------------ */

export type ClockLike = {
  wall?: unknown;
  wallTime?: unknown;
  localWall?: unknown;
  localTime?: unknown;
  text?: unknown;
  zone?: unknown;
  timeZone?: unknown;
  tz?: unknown;
  offsetMinutes?: unknown;
  utcOffsetMinutes?: unknown;
  offset?: unknown;
  utcOffset?: unknown;
  pass?: unknown;
  occurrence?: unknown;
  fold?: unknown;
  abbreviation?: unknown;
};

export type TimeDraftObject = ClockLike & {
  at?: unknown;
  epoch?: unknown;
  timestamp?: unknown;
  capturedAt?: unknown;
  when?: unknown;
  local?: LocalClock | ClockLike | string | null;
  localClock?: LocalClock | ClockLike | string | null;
  clock?: LocalClock | ClockLike | string | null;
};

export type TimeDraft = number | string | TimeDraftObject | null | undefined;

function finiteNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "" && /^[+-]?\d+(\.\d+)?$/.test(value.trim())) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function pickString(object: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = object[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function pickOffset(object: Record<string, unknown>): number | null {
  for (const key of ["offsetMinutes", "utcOffsetMinutes", "offset", "utcOffset"]) {
    const value = object[key];
    if (value !== undefined && value !== null && value !== "") {
      try {
        if (typeof value === "number" || typeof value === "string") return normalizeOffset(value);
      } catch {
        // try the next alias
      }
    }
  }
  return null;
}

function pickPass(object: Record<string, unknown>): Pass | undefined {
  for (const key of ["pass", "occurrence", "fold"]) {
    if (object[key] !== undefined && object[key] !== null && object[key] !== "") {
      return normalizePassChoice(object[key]);
    }
  }
  return undefined;
}

/** Normalize a descriptor supplied in any of the supported shapes. */
export function normalizeClock(
  input: LocalClock | ClockLike | string | null | undefined,
  siblings: ClockLike = {},
): LocalClock | null {
  if (input === null || input === undefined) {
    // Nothing explicit; siblings may still carry a wall+zone pair.
    if (!pickString(siblings as Record<string, unknown>, ["wall", "wallTime", "localWall", "localTime", "text"])) return null;
    return normalizeClock({ ...siblings } as ClockLike, {});
  }
  if (typeof input === "string") {
    const wall = input.trim();
    if (!wall) return null;
    const merged: ClockLike = { ...siblings, wall };
    return clockFromParts(merged);
  }
  // A fully formed LocalClock descriptor is authoritative: keep its pass and
  // offset instead of re-resolving it (an explicit offset would otherwise hide
  // the fall-back pass). Sibling wall fields still trigger a fresh resolution.
  const canonical = input as Partial<LocalClock>;
  const siblingWall = pickString(siblings as Record<string, unknown>,
    ["wall", "wallTime", "localWall", "localTime", "text"]);
  if (typeof canonical.wall === "string" && Number.isFinite(canonical.offsetMinutes) && !siblingWall) {
    return {
      wall: formatWall(parseWall(canonical.wall)),
      zone: typeof canonical.zone === "string" ? canonical.zone : null,
      offsetMinutes: Math.round(canonical.offsetMinutes as number),
      pass: canonical.pass === 0 || canonical.pass === 1 ? canonical.pass : null,
      abbreviation: typeof canonical.abbreviation === "string" ? canonical.abbreviation : null,
    };
  }
  const record = { ...(input as Record<string, unknown>), ...(siblings as Record<string, unknown>) } as Record<string, unknown>;
  return clockFromParts(record);
}

function clockFromParts(record: Record<string, unknown>): LocalClock | null {
  const wall = pickString(record, ["wall", "wallTime", "localWall", "localTime", "text"]);
  if (!wall) {
    // Already a canonical LocalClock-shaped descriptor without a wall alias.
    const canonical = record as Partial<LocalClock>;
    if (typeof canonical.wall === "string" && Number.isFinite(canonical.offsetMinutes)) {
      return {
        wall: formatWall(parseWall(canonical.wall)),
        zone: typeof canonical.zone === "string" ? canonical.zone : null,
        offsetMinutes: Math.round(canonical.offsetMinutes as number),
        pass: canonical.pass === 0 || canonical.pass === 1 ? canonical.pass : null,
        abbreviation: typeof canonical.abbreviation === "string" ? canonical.abbreviation : null,
      };
    }
    return null;
  }
  const zone = pickString(record, ["zone", "timeZone", "tz"]);
  const offset = pickOffset(record);
  const pass = pickPass(record);
  const analysis = analyzeLocal({
    wall,
    zone,
    offsetMinutes: offset ?? undefined,
    pass,
  });
  if (analysis.status === "resolved") return localClockFromResolved(analysis.resolved);
  if (analysis.status === "ambiguous") {
    // The boundary keeps the ambiguity as an error so callers cannot silently
    // persist a guessed pass. Callers that already chose a pass pass `pass`.
    throw new AmbiguousLocalTimeError(wall, zone ?? "UTC", analysis.candidates);
  }
  throw analysis.error;
}

function coerceStringTime(value: string): ResolvedTime {
  const text = value.trim();
  if (/^[+-]?\d+$/.test(text)) {
    const at = Number(text);
    if (Number.isFinite(at)) return { at, local: null };
  }
  if (WALL_RE.test(text)) {
    // Bare naive wall text keeps the historical UTC interpretation of parseTime.
    const resolved = resolveLocal({ wall: text, zone: "UTC" });
    return { at: resolved.at, local: localClockFromResolved(resolved) };
  }
  const parsed = Date.parse(text);
  if (Number.isFinite(parsed)) return { at: parsed, local: null };
  throw new LocalTimeError("invalid-time", "Enter a valid date, time, or local clock description.");
}

/**
 * Accepts a plain epoch number, an ISO string, a naive wall string (UTC), or a
 * draft object carrying `at`/`capturedAt` plus any supported local-clock
 * fields (`local`, `wall`, `zone`/`timeZone`, `offsetMinutes`/`offset`,
 * `pass`/`occurrence`/`fold`). Returns the absolute instant and the preserved
 * local descriptor when one was supplied or derivable.
 */
export function coerceTime(input: TimeDraft, options: { now?: number; zone?: string } = {}): ResolvedTime {
  const now = options.now ?? Date.now();
  const defaultZone = options.zone ?? deviceTimeZone();
  if (input === null || input === undefined || input === "") {
    return { at: now, local: localClockAt(now, defaultZone) };
  }
  if (typeof input === "number") {
    return Number.isFinite(input) ? { at: input, local: null } : { at: now, local: null };
  }
  if (typeof input === "string") return coerceStringTime(input);

  const record = input as Record<string, unknown>;
  const epoch = ["at", "epoch", "timestamp", "capturedAt", "when"]
    .map(key => finiteNumber(record[key]))
    .find(value => value !== null) ?? null;

  const descriptorKey = ["local", "localClock", "clock"].find(key => record[key] !== undefined && record[key] !== null);
  const descriptor = descriptorKey ? record[descriptorKey] : null;
  const hasWallSiblings = Boolean(pickString(record, ["wall", "wallTime", "localWall", "localTime", "text"]));
  const hasClock = descriptor !== null || hasWallSiblings;

  let clock: LocalClock | null = null;
  if (hasClock) {
    clock = normalizeClock(descriptor as LocalClock | ClockLike | string | null, record as ClockLike);
  }

  if (clock) {
    const derived = wallToEpoch(clock.wall, clock.offsetMinutes);
    return { at: epoch ?? derived, local: clock };
  }
  if (epoch !== null) return { at: epoch, local: null };
  return { at: now, local: null };
}

/* ------------------------------------------------------------------ */
/* Convenience aliases for the same vocabulary                         */
/* ------------------------------------------------------------------ */

export const parseLocalTime = parseWall;
export const parseLocalWall = parseWall;
export const localWallToEpoch = wallToEpoch;
export const timeZoneOffset = zoneOffsetMinutes;
export const getZoneOffset = zoneOffsetMinutes;
export const formatLocalClock = formatClock;
export const formatLocalTime = (clock: LocalClock | null | undefined) => formatClock(clock);
export const clockFromInstant = localClockAt;
export const describeLocalTime = resolveLocal;
export const resolveTime = coerceTime;
export const toLocalClock = localClockFromResolved;
