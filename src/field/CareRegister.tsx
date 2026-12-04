import { useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { carePriorities, careTaskRegister } from "../assessment/care-tasks.ts";
import type { CarePriority, CareState, CareTask } from "../assessment/care-tasks.ts";
import type { ObjectRecord, Observation } from "../assessment/evidence.ts";
import { observationsFor } from "../assessment/evidence.ts";
import type { CareCommand } from "../journal/care.ts";
import type { Session, Workbook } from "../journal/workbook.ts";
import { EvidencePhoto } from "./Review.tsx";
import { Action, Entry, Panel, errorText, parseTime, recordTimeLabel, ui } from "./design.tsx";
import { localClockAt } from "../time/clock.ts";

const states = ["all", "overdue", "open", "completed"] as const;

export function CareRegister({ object, book, session }: { object: ObjectRecord; book: Workbook; session: Session }) {
  const [kind, setKind] = useState<typeof states[number]>("all");
  const [priority, setPriority] = useState<CarePriority | "all">("all");
  const [search, setSearch] = useState("");
  const [chosen, choose] = useState("");
  const [open, showForm] = useState(false);
  const [page, setPage] = useState(8);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const pending = useRef(false);
  const record = careTaskRegister(object, book.care ?? [], book.observations, {
    kind: kind === "all" ? undefined : kind, priority: priority === "all" ? undefined : priority, search, now: Date.now(),
  });
  const selection = record.rows.find((item) => item.item.id === chosen);

  async function submit(command: CareCommand, message: string) {
    if (pending.current) return false;
    setNotice("");
    pending.current = true;
    setBusy(true);
    try {
      const saved = await session.submit(command);
      if (command.kind === "care-open") {
        choose(saved.care?.at(-1)?.id ?? "");
        setKind("all");
        setSearch("");
        showForm(false);
      }
      setNotice(message);
      return true;
    } catch (error) {
      setNotice(errorText(error));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <View style={ui.stack}>
    <Text style={ui.title}>Conservation actions</Text>
    <Panel title="Follow up after inspection">
      <Text style={ui.body}>
        {record.counts.open} open · {record.counts.overdue} overdue · {record.counts.completed} completed
      </Text>
      <Action text={open ? "Close new action form" : "Assign a care action"}
        selected={open} onPress={() => showForm(!open)} />
      {notice && <Text style={ui.body} accessibilityLiveRegion="polite">{notice}</Text>}
    </Panel>
    {open && <CareForm object={object} photos={book.observations} busy={busy} submit={submit} />}
    <Panel title="Search actions">
      <Entry label="Action title, evidence point or conservator" value={search}
        onChange={(value) => { setSearch(value); setPage(8); }} />
      <View style={ui.row}>{states.map((state) => <Action key={state} text={state}
        selected={state === kind} onPress={() => { setKind(state); setPage(8); }} />)}</View>
      <Text style={ui.muted}>Priority</Text>
      <View style={ui.row}>
        <Action text="All priorities" selected={priority === "all"} onPress={() => { setPriority("all"); setPage(8); }} />
        {carePriorities.map((item) => <Action key={item} text={item} selected={priority === item}
          onPress={() => { setPriority(item); setPage(8); }} />)}
      </View>
      {record.rows.length === 0 && <Text style={ui.muted}>No care actions match the current selection.</Text>}
      {record.rows.slice(0, page).map((row) => <View key={row.item.id} style={row.state === "overdue" ? ui.warn : ui.standout}>
        <Text style={[ui.body, ui.bold]}>{row.item.action} · {row.point}</Text>
        <Text style={ui.muted}>{row.item.priority} · {row.state} · Due {recordTimeLabel({ at: row.item.dueAt, local: row.item.dueLocal })}</Text>
        <Action text={`Open ${row.item.id}`} selected={row.item.id === chosen} onPress={() => choose(row.item.id)} />
      </View>)}
      {page < record.rows.length && <Action text="Show more actions" onPress={() => setPage(page + 8)} />}
    </Panel>
    {selection && <CareDetail key={selection.item.id} item={selection.item} photo={selection.photo}
      point={selection.point} state={selection.state} busy={busy} submit={submit} />}
  </View>;
}

type Submit = (payload: CareCommand, success: string) => Promise<boolean>;

function CareForm({ object, photos, busy, submit }: {
  object: ObjectRecord;
  photos: readonly Observation[];
  busy: boolean;
  submit: Submit;
}) {
  const [anchorId, setAnchor] = useState(object.anchors[0]?.id ?? "");
  const [photoId, setPhoto] = useState("");
  const [priority, setPriority] = useState<CarePriority>("routine");
  const [action, setAction] = useState("");
  const [operator, setOperator] = useState("");
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [offset, setOffset] = useState(0);
  const rows = useMemo(() => observationsFor(photos, object.id, anchorId), [anchorId, object.id, photos]);

  async function save() {
    setError("");
    try {
      const openedAt = Date.now();
      const dueAt = parseTime(due);
      await submit({
        kind: "care-open",
        value: { objectId: object.id, anchorId, evidenceId: photoId, action, openedBy: operator,
          openedAt, openedLocal: localClockAt(openedAt),
          dueAt, dueLocal: localClockAt(dueAt, "UTC"), priority, note },
      }, "Care action assigned.");
    } catch (error) {
      setError(errorText(error));
    }
  }

  return <Panel title="New care action">
    <View style={ui.row}>{object.anchors.map((row) => <Action key={row.id} text={row.label}
      selected={row.id === anchorId} onPress={() => { setAnchor(row.id); setPhoto(""); setOffset(0); }} />)}</View>
    <Text style={ui.muted}>Choose the photograph that prompted the action.</Text>
    <View style={ui.row}>{rows.slice(offset, offset + 6).map((row) => <Action key={row.id}
      text={`${row.id} · ${recordTimeLabel(row)}`} selected={photoId === row.id} onPress={() => setPhoto(row.id)} />)}</View>
    <View style={ui.row}>
      {offset > 0 && <Action text="Newer photos" onPress={() => setOffset(offset - 6)} />}
      {offset + 6 < rows.length && <Action text="Older photos" onPress={() => setOffset(offset + 6)} />}
    </View>
    {photoId && <Text style={ui.muted}>{photoId} selected</Text>}
    <View style={ui.row}>{carePriorities.map((item) => <Action key={item} text={item} selected={priority === item}
      onPress={() => setPriority(item)} />)}</View>
    <Entry label="Action title" value={action} onChange={setAction} />
    <Entry label="Conservator" value={operator} onChange={setOperator} />
    <Entry label="Due (UTC YYYY-MM-DD HH:mm)" value={due} onChange={setDue} />
    <Entry label="Why this work is needed" value={note} onChange={setNote} multiline />
    <Action text="Assign action" primary disabled={busy || !photoId || !action.trim() || !operator.trim() ||
      !due.trim() || !note.trim()} onPress={() => void save()} />
    {error ? <Text style={ui.error} accessibilityRole="alert">{error}</Text> : null}
  </Panel>;
}

function CareDetail({ item, point, state, photo, busy, submit }: {
  item: CareTask;
  point: string;
  state: CareState;
  photo?: Observation;
  busy: boolean;
  submit: Submit;
}) {
  const [show, setShow] = useState(false);
  const [operator, setOperator] = useState("");
  const [note, setNote] = useState("");
  const [close, showClose] = useState(false);

  async function complete() {
    const closedAt = Date.now();
    const changed = await submit({
      kind: "care-close",
      value: { objectId: item.objectId, taskId: item.id, closedAt, closedBy: operator,
        closedLocal: localClockAt(closedAt), result: note },
    }, "Care action completed.");
    if (changed) showClose(false);
  }

  return <Panel title={item.action}>
    <Text style={ui.body}>{item.id} · {point} · {item.priority} · {state}</Text>
    <Text style={ui.body}>{item.note}</Text>
    <Text style={ui.muted}>Assigned by {item.openedBy} · {recordTimeLabel({ at: item.openedAt, local: item.openedLocal })}</Text>
    <Text style={ui.muted}>Due {recordTimeLabel({ at: item.dueAt, local: item.dueLocal })}</Text>
    <Text style={photo ? ui.muted : ui.error}>
      {photo ? `Original evidence ${item.evidenceId}` : `Original evidence ${item.evidenceId} unavailable`}
    </Text>
    {photo && <Action text={show ? "Hide photograph" : "Show original photograph"}
      selected={show} onPress={() => setShow(!show)} />}
    {photo && show && <EvidencePhoto observation={photo} />}
    {item.closure ? <>
      <Text style={ui.body}>{item.closure.result}</Text>
      <Text style={ui.muted}>Completed by {item.closure.closedBy} · {recordTimeLabel({ at: item.closure.closedAt, local: item.closure.closedLocal })}</Text>
    </> : <>
      <Action text={close ? "Cancel completion" : "Record completion"} selected={close}
        onPress={() => showClose(!close)} />
      {close && <>
        <Entry label="Completed by" value={operator} onChange={setOperator} />
        <Entry label="Action outcome" value={note} onChange={setNote} multiline />
        <Action text="Complete action" primary disabled={busy || !operator.trim() || !note.trim()}
          onPress={() => void complete()} />
      </>}
    </>}
  </Panel>;
}
