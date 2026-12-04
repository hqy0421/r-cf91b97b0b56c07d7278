import { finishCareTask, openCareTask } from "../assessment/care-tasks.ts";
import type { CareTask } from "../assessment/care-tasks.ts";
import type { ObjectRecord } from "../assessment/evidence.ts";
import type { Workbook } from "./workbook.ts";

type Common = { objectId: string };
export type CareCommand =
  | { kind: "care-open"; value: Common & Parameters<typeof openCareTask>[3] }
  | { kind: "care-close"; value: Common & { taskId: string } & Parameters<typeof finishCareTask>[1] };

export function applyCare(book: Workbook, object: ObjectRecord, command: CareCommand): CareTask[] {
  const tasks = book.care ?? [];
  if (command.kind === "care-open") {
    const opened = openCareTask(object, book.observations, `care-${book.nextId}`, command.value);
    return [...tasks, opened];
  }
  const closed = tasks.find((item) => item.id === command.value.taskId && item.objectId === object.id);
  if (!closed) throw new Error("The care action is unavailable for this object.");
  return tasks.map((item) => item.id === closed.id ? finishCareTask(item, command.value) : item);
}
