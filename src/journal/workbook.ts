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

export type Command =
  | CareCommand
  | { kind: "observe"; value: Omit<Observation, "id"> }
  | { kind: "read"; value: Omit<Reading, "id"> }
  | { kind: "explain"; value: Omit<Explanation, "id"> }
  | { kind: "dispatch"; value: { objectId: string; at: number; place: string } }
  | { kind: "receive"; value: { objectId: string; transferId: string; at: number; place: string } }
  | { kind: "round-start"; value: { objectId: string; label: string; operator: string; when: number; anchors: string[] } }
  | { kind: "round-point"; value: { objectId: string; roundId: string; anchorId: string; observationId: string; note: string; at: number; operator: string } }
  | { kind: "round-close"; value: { objectId: string; roundId: string; at: number; operator: string } };

export function applyCommand(book: Workbook, command: Command): Workbook {
  const object = book.objects.find(item => item.id === command.value.objectId);
  if (!object) throw new Error("The selected object is unavailable.");
  const next = { ...book, nextId: book.nextId + 1 };
  switch (command.kind) {
    case "care-open":
    case "care-close":
      return { ...next, care: applyCare(book, object, command) };
    case "round-start": {
      const round = beginRound(object, `round-${book.nextId}`, command.value);
      return { ...next, rounds: [...(book.rounds ?? []), round] };
    }
    case "round-point":
    case "round-close": {
      const round = book.rounds?.find(row => row.id === command.value.roundId && row.objectId === object.id);
      if (!round) throw new Error("This inspection round was not found.");
      const changed = command.kind === "round-point" ? noteRoundInspection(round, book.observations, command.value)
        : closeRound(round, command.value.at, command.value.operator);
      return { ...next, rounds: book.rounds?.map(row => row.id === round.id ? changed : row) };
    }
    case "observe": {
      const item = { ...command.value, id: `obs-${book.nextId}` };
      validateObservation(object, item);
      return { ...next, observations: [...book.observations, item] };
    }
    case "read": {
      const item = { ...command.value, id: `reading-${book.nextId}` };
      validateReading(item);
      return { ...next, readings: [...book.readings, item] };
    }
    case "explain": {
      const item = { ...command.value, id: `note-${book.nextId}`, text: command.value.text.trim() };
      if (!item.text || !Number.isFinite(item.at)) throw new Error("Enter a condition explanation.");
      return { ...next, notes: [...book.notes, item] };
    }
    case "dispatch": {
      if (book.transfers.some(item => item.objectId === object.id && !item.in)) {
        throw new Error("Receive the open transfer before dispatching again.");
      }
      const { at, place } = command.value;
      const transfer = dispatch(`transfer-${book.nextId}`, object, book.observations, at, place);
      return { ...next, transfers: [...book.transfers, transfer] };
    }
    case "receive": {
      const { transferId, at, place } = command.value;
      const transfer = book.transfers.find(item => item.id === transferId);
      if (!transfer) throw new Error("This transfer was not found.");
      const closed = receive(transfer, object, book.observations, at, place);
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
