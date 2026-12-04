import type { ObjectRecord, Observation } from "./evidence.ts";
import type { LocalClock } from "../time/clock.ts";

export const carePriorities = ["routine", "soon", "urgent"] as const;
export type CarePriority = typeof carePriorities[number];

export type CareTask = {
  id: string;
  objectId: string;
  anchorId: string;
  evidenceId: string;
  action: string;
  openedBy: string;
  openedAt: number;
  openedLocal?: LocalClock | null;
  dueAt: number;
  dueLocal?: LocalClock | null;
  priority: CarePriority;
  note: string;
  closure?: { result: string; closedAt: number; closedLocal?: LocalClock | null; closedBy: string };
};

type Open = {
  anchorId: string; evidenceId: string; action: string; openedBy: string;
  openedAt: number; openedLocal?: LocalClock | null;
  dueAt: number; dueLocal?: LocalClock | null;
  priority: CarePriority; note: string;
};

type Close = { result: string; closedAt: number; closedLocal?: LocalClock | null; closedBy: string };
export type CareState = "overdue" | "open" | "completed";

function text(value: string, description: string, limit: number) {
  const normalized = value.trim();
  if (!normalized || normalized.length > limit) {
    throw new Error(`Enter ${description} using at most ${limit} characters.`);
  }
  return normalized;
}

function date(value: number) {
  if (!Number.isFinite(value) || Math.abs(value) > 8.64e15) throw new Error("An entered care date is invalid.");
  return value;
}

export function openCareTask(object: ObjectRecord, observations: readonly Observation[], id: string, input: Open): CareTask {
  const anchor = object.anchors.find((row) => row.id === input.anchorId);
  const evidence = observations.find((row) => row.id === input.evidenceId);
  if (!anchor || !evidence || evidence.objectId !== object.id
    || evidence.anchorId !== anchor.id || evidence.capturedAt > input.openedAt) {
    throw new Error("Use an existing photograph from this object and inspection point.");
  }
  if (!carePriorities.includes(input.priority)) throw new Error("Select a care priority.");
  const openedAt = date(input.openedAt);
  const dueAt = date(input.dueAt);
  if (dueAt < openedAt) throw new Error("The due date cannot precede assignment.");
  return {
    id,
    objectId: object.id,
    anchorId: anchor.id,
    evidenceId: evidence.id,
    action: text(input.action, "an action title", 100),
    openedBy: text(input.openedBy, "the conservator’s name", 100),
    openedAt,
    openedLocal: input.openedLocal ?? null,
    dueAt,
    dueLocal: input.dueLocal ?? null,
    priority: input.priority,
    note: text(input.note, "an explanation for the action", 800),
  };
}

export function finishCareTask(task: CareTask, input: Close): CareTask {
  if (task.closure) throw new Error("This action has already been completed.");
  const closedAt = date(input.closedAt);
  if (closedAt < task.openedAt) throw new Error("Completion cannot precede assignment.");
  return {
    ...task, closure: {
      closedAt, closedLocal: input.closedLocal ?? null,
      closedBy: text(input.closedBy, "the closing conservator’s name", 100),
      result: text(input.result, "the recorded outcome", 800),
    },
  };
}

function stateOf(item: CareTask, now: number): CareState {
  if (item.closure) return "completed";
  return item.dueAt < now ? "overdue" : "open";
}

export function careTaskRegister(object: ObjectRecord, items: readonly CareTask[], photos: readonly Observation[],
  filter: { kind?: CareState; priority?: CarePriority; search?: string; now: number }) {
  const labels = new Map(object.anchors.map((anchor) => [anchor.id, anchor.label]));
  const photo = new Map(photos.filter((item) => item.objectId === object.id).map((item) => [item.id, item]));
  const words = (filter.search ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const listed = items.filter((item) => item.objectId === object.id).map((item) => ({
    item,
    state: stateOf(item, filter.now),
    point: labels.get(item.anchorId) ?? item.anchorId,
    photo: photo.get(item.evidenceId),
  }));
  const order: Record<CareState, number> = { overdue: 0, open: 1, completed: 2 };
  const result = listed.filter((row) => (!filter.kind || row.state === filter.kind)
    && (!filter.priority || row.item.priority === filter.priority)
    && words.every((word) => [row.point, row.item.id, row.item.action, row.item.note, row.item.openedBy].join(" ")
      .toLowerCase().includes(word)));
  result.sort((a, b) => order[a.state] - order[b.state] || a.item.dueAt - b.item.dueAt
    || a.item.action.localeCompare(b.item.action));
  const counts: Record<CareState, number> = { open: 0, completed: 0, overdue: 0 };
  for (const row of listed) counts[row.state]++;
  return { counts, rows: result };
}
