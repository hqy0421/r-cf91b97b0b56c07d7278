import { validateObservation } from "../assessment/evidence.ts";
import type { ObjectRecord, Observation } from "../assessment/evidence.ts";
import { validateReading } from "../climate/conditions.ts";
import type { Explanation, Reading } from "../climate/conditions.ts";
import { dispatch, receive } from "../custody/transfer.ts";
import type { Transfer } from "../custody/transfer.ts";

import { beginRound, closeRound, noteRoundInspection } from "../assessment/rounds.ts";
import type { InspectionRound } from "../assessment/rounds.ts";
import type { CareTask } from "../assessment/care-tasks.ts";
import { applyCare } from "./care.ts";
import type { CareCommand } from "./care.ts";
import { coerceTime, localClockAt, wallToEpoch, MINUTE_MS } from "../time/clock.ts";
import type { LocalClock, TimeDraft } from "../time/clock.ts";

export type Workbook = {
  version: 1;
  nextId: number;
  objects: ObjectRecord[];
  observations: Observation[];
  readings: Reading[];
  notes: Explanation[];
  transfers: Transfer[];
  rounds?: InspectionRound[];
  care?: CareTask[];
};

/**
 * Resolve a command time field. Numeric epochs stay the absolute ordering
 * value; rich drafts (wall text + zone + explicit pass) are resolved through
 * the timezone model, and any supplied LocalClock descriptor is preserved.
 */
function resolveMoment(at: unknown, local: unknown): { at: number; local: LocalClock | null } {
  const resolved = coerceTime(at as TimeDraft);
  let clock: LocalClock | null = null;
  if (local && typeof local === "object") {
    const candidate = local as LocalClock;
    if (typeof candidate.wall === "string" && Number.isFinite(candidate.offsetMinutes)) {
      clock = {
        wall: candidate.wall,
        zone: typeof candidate.zone === "string" ? candidate.zone : null,
        offsetMinutes: Math.round(candidate.offsetMinutes),
        pass: candidate.pass === 0 || candidate.pass === 1 ? candidate.pass : null,
        abbreviation: typeof candidate.abbreviation === "string" ? candidate.abbreviation : null,
      };
    }
  }
  return { at: resolved.at, local: clock ?? resolved.local };
}

/**
 * Keep the preserved local descriptor truthful with the absolute instant.
 * Normally the form sends a consistent pair. If the instant was changed while
 * reusing a descriptor (for example a replayed draft), re-describe that exact
 * instant in the same zone instead of keeping a wall time from another moment.
 */
function reconcileClock(at: number, clock: LocalClock | null): LocalClock | null {
  if (!clock) return null;
  const implied = wallToEpoch(clock.wall, clock.offsetMinutes);
  if (Math.abs(implied - at) <= MINUTE_MS) return clock;
  return localClockAt(at, clock.zone ?? "UTC");
}

export type Command =
  | CareCommand
  | { kind: "observe"; value: Omit<Observation, "id"> }
  | { kind: "read"; value: Omit<Reading, "id"> }
  | { kind: "explain"; value: Omit<Explanation, "id"> }
  | { kind: "dispatch"; value: { objectId: string; at: number; place: string; local?: LocalClock | null } }
  | { kind: "receive"; value: { objectId: string; transferId: string; at: number; place: string; local?: LocalClock | null } }
  | { kind: "round-start"; value: { objectId: string; label: string; operator: string; when: number; whenLocal?: LocalClock | null; anchors: string[] } }
  | { kind: "round-point"; value: { objectId: string; roundId: string; anchorId: string; observationId: string; note: string; at: number; local?: LocalClock | null; operator: string } }
  | { kind: "round-close"; value: { objectId: string; roundId: string; at: number; local?: LocalClock | null; operator: string } };

export function applyCommand(book: Workbook, command: Command): Workbook {
  const object = book.objects.find(item => item.id === command.value.objectId);
  if (!object) throw new Error("The selected object is unavailable.");
  const next = { ...book, nextId: book.nextId + 1 };
  switch (command.kind) {
    case "care-open":
    case "care-close":
      return { ...next, care: applyCare(book, object, command) };
    case "round-start": {
      const moment = resolveMoment(command.value.when, command.value.whenLocal);
      const round = beginRound(object, `round-${book.nextId}`, {
        ...command.value,
        when: moment.at,
        whenLocal: reconcileClock(moment.at, moment.local),
      });
      return { ...next, rounds: [...(book.rounds ?? []), round] };
    }
    case "round-point":
    case "round-close": {
      const round = book.rounds?.find(row => row.id === command.value.roundId && row.objectId === object.id);
      if (!round) throw new Error("This inspection round was not found.");
      let changed: InspectionRound;
      if (command.kind === "round-point") {
        const moment = resolveMoment(command.value.at, command.value.local);
        changed = noteRoundInspection(round, book.observations, {
          ...command.value,
          at: moment.at,
          local: reconcileClock(moment.at, moment.local),
        });
      } else {
        const moment = resolveMoment(command.value.at, command.value.local);
        changed = closeRound(round, moment.at, command.value.operator, reconcileClock(moment.at, moment.local));
      }
      return { ...next, rounds: book.rounds?.map(row => row.id === round.id ? changed : row) };
    }
    case "observe": {
      const moment = resolveMoment(command.value.capturedAt, command.value.local);
      const item = {
        ...command.value,
        capturedAt: moment.at,
        local: reconcileClock(moment.at, moment.local),
        id: `obs-${book.nextId}`,
      };
      validateObservation(object, item);
      return { ...next, observations: [...book.observations, item] };
    }
    case "read": {
      const moment = resolveMoment(command.value.at, command.value.local);
      const item = {
        ...command.value,
        at: moment.at,
        local: reconcileClock(moment.at, moment.local),
        id: `reading-${book.nextId}`,
      };
      validateReading(item);
      return { ...next, readings: [...book.readings, item] };
    }
    case "explain": {
      const moment = resolveMoment(command.value.at, command.value.local);
      const item = {
        ...command.value,
        at: moment.at,
        local: reconcileClock(moment.at, moment.local),
        id: `note-${book.nextId}`,
        text: command.value.text.trim(),
      };
      if (!item.text || !Number.isFinite(item.at)) throw new Error("Enter a condition explanation.");
      return { ...next, notes: [...book.notes, item] };
    }
    case "dispatch": {
      if (book.transfers.some(item => item.objectId === object.id && !item.in)) {
        throw new Error("Receive the open transfer before dispatching again.");
      }
      const moment = resolveMoment(command.value.at, command.value.local);
      const transfer = dispatch(
        `transfer-${book.nextId}`, object, book.observations, moment.at, command.value.place,
        reconcileClock(moment.at, moment.local),
      );
      return { ...next, transfers: [...book.transfers, transfer] };
    }
    case "receive": {
      const { transferId, place } = command.value;
      const transfer = book.transfers.find(item => item.id === transferId);
      if (!transfer) throw new Error("This transfer was not found.");
      const moment = resolveMoment(command.value.at, command.value.local);
      const closed = receive(
        transfer, object, book.observations, moment.at, place,
        reconcileClock(moment.at, moment.local),
      );
      return { ...next, transfers: book.transfers.map(item => item.id === transferId ? closed : item) };
    }
  }
}

export type Storage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

export const WORKBOOK_KEY = "conservefield/workbook";

export function decode(raw: string): Workbook {
  const candidate = JSON.parse(raw);
  if (!candidate || candidate.version !== 1 || !Number.isSafeInteger(candidate.nextId)
      || candidate.nextId < 1 || !Array.isArray(candidate.objects) || candidate.objects.length === 0
      || !Array.isArray(candidate.observations) || !Array.isArray(candidate.readings)
      || !Array.isArray(candidate.notes) || !Array.isArray(candidate.transfers)
      || (candidate.rounds !== undefined && !Array.isArray(candidate.rounds))
      || (candidate.care !== undefined && !Array.isArray(candidate.care))) {
    throw new Error("The local workbook format is unavailable.");
  }
  return candidate as Workbook;
}

export async function openWorkbook(storage: Storage, seed: () => Workbook) {
  const raw = await storage.getItem(WORKBOOK_KEY);
  let book = raw === null ? seed() : decode(raw);
  if (raw === null) await storage.setItem(WORKBOOK_KEY, JSON.stringify(book));
  let queue: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();
  return {
    snapshot: () => book,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    submit(command: Command): Promise<Workbook> {
      const result = queue.then(async () => {
        const next = applyCommand(book, command);
        await storage.setItem(WORKBOOK_KEY, JSON.stringify(next));
        book = next;
        listeners.forEach(listener => listener());
        return next;
      });
      queue = result.catch(() => undefined);
      return result;
    },
  };
}

export type Session = Awaited<ReturnType<typeof openWorkbook>>;
