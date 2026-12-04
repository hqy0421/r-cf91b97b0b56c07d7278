import type { Workbook } from "./workbook.ts";
import type { Observation } from "../assessment/evidence.ts";

export type ActivityType = "photo" | "reading" | "note" | "dispatch" | "receive" | "round" | "care";
export type Event = {
  key: string;
  id: string;
  at: number;
  object: string;
  type: ActivityType;
  title: string;
  detail: string;
  photo?: Observation;
};

export function workbookActivity(book: Workbook, query: {
  objectId?: string;
  type?: ActivityType;
  terms?: string;
  limit?: number;
}) {
  const objects = new Map(book.objects.map((object) => [object.id, object]));
  const events: Event[] = [];
  for (const observation of book.observations) {
    if (query.objectId && observation.objectId !== query.objectId) continue;
    const object = objects.get(observation.objectId);
    const anchor = object?.anchors.find((item) => item.id === observation.anchorId);
    events.push({
      key: "photo/" + observation.id, id: observation.id,
      at: observation.capturedAt, object: object?.title ?? observation.objectId,
      type: "photo", title: anchor?.label ?? observation.anchorId,
      detail: [observation.view, observation.note].filter(Boolean).join(" · "), photo: observation,
    });
  }
  for (const reading of book.readings) {
    if (query.objectId && reading.objectId !== query.objectId) continue;
    events.push({
      key: "reading/" + reading.id, id: reading.id, at: reading.at,
      object: objects.get(reading.objectId)?.title ?? reading.objectId, type: "reading",
      title: reading.location, detail: `${reading.celsius} °C · ${reading.humidity}% RH`,
    });
  }
  for (const note of book.notes) {
    if (query.objectId && note.objectId !== query.objectId) continue;
    events.push({
      key: "note/" + note.id, id: note.id, at: note.at,
      object: objects.get(note.objectId)?.title ?? note.objectId,
      type: "note", title: "Condition explanation", detail: note.text,
    });
  }
  for (const transfer of book.transfers) {
    if (query.objectId && transfer.objectId !== query.objectId) continue;
    const name = objects.get(transfer.objectId)?.title ?? transfer.objectId;
    const stages = [["dispatch", transfer.out], ["receive", transfer.in]] as const;
    for (const [type, item] of stages) {
      if (!item) continue;
      events.push({
        key: type + "/" + transfer.id, id: transfer.id, at: item.at, object: name, type,
        title: item.place,
        detail: `${item.evidence.filter((row) => row.observationId).length} of ${item.evidence.length} evidence points`,
      });
    }
  }
  for (const round of book.rounds ?? []) {
    if (query.objectId && round.objectId !== query.objectId) continue;
    const title = objects.get(round.objectId)?.title ?? round.objectId;
    events.push({ key: "round/" + round.id, id: round.id, type: "round", object: title,
      at: round.formation, title: round.label, detail: "Started by " + round.operator });
    if (round.completion) {
      events.push({ key: "closed/" + round.id, id: round.id, type: "round", object: title,
        at: round.completion.at, title: round.label, detail: "Closed by " + round.completion.operator });
    }
  }
  for (const task of book.care ?? []) {
    if (query.objectId && task.objectId !== query.objectId) continue;
    const title = objects.get(task.objectId)?.title ?? task.objectId;
    events.push({ key: "care/" + task.id, id: task.id, type: "care", object: title,
      at: task.openedAt, title: task.action, detail: "Assigned by " + task.openedBy + " · " + task.evidenceId });
    if (task.closure) {
      events.push({ key: "complete/" + task.id, id: task.id, type: "care", object: title,
        at: task.closure.closedAt, title: task.action, detail: "Completed by " + task.closure.closedBy + " · " + task.closure.result });
    }
  }
  const terms = (query.terms ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const selected = events.filter((entry) => (!query.type || entry.type === query.type)
    && terms.every((term) => [entry.id, entry.title, entry.detail, entry.object].join(" ").toLowerCase().includes(term)));
  selected.sort((a, b) => b.at - a.at || a.key.localeCompare(b.key));
  return { events: selected.slice(0, query.limit ?? 25), total: selected.length };
}
