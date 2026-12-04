import { useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import type { ObjectRecord } from "../assessment/evidence.ts";
import { viewRound } from "../assessment/rounds.ts";
import type { RoundPoint } from "../assessment/rounds.ts";
import type { Command, Session, Workbook } from "../journal/workbook.ts";
import { ComparisonView, EvidencePhoto } from "./Review.tsx";
import { Action, Entry, Panel, errorText, recordTimeLabel, ui } from "./design.tsx";
import { localClockAt } from "../time/clock.ts";

export function InspectionRounds({ object, book, session }: { object: ObjectRecord; book: Workbook; session: Session }) {
  const own = useMemo(() => (book.rounds ?? []).filter((row) => row.objectId === object.id).reverse(),
    [book.rounds, object.id]);
  const [selected, choose] = useState("");
  const [name, setName] = useState("");
  const [operator, setOperator] = useState("");
  const [points, setPoints] = useState(() => object.anchors.map((row) => row.id));
  const [entryId, setEntry] = useState("");
  const [showClosed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const active = useRef(false);
  const eligible = own.filter((row) => showClosed || !row.completion);
  const round = eligible.find((row) => row.id === selected) ?? eligible[0];
  const view = round && viewRound(round, object, book.observations);

  function toggle(id: string) {
    setPoints((old) => old.includes(id) ? old.filter((row) => row !== id) : [...old, id]);
  }

  async function write(command: Command, message: string) {
    if (active.current) return undefined;
    active.current = true;
    setBusy(true);
    setNotice("");
    try {
      const next = await session.submit(command);
      setNotice(message);
      return next;
    } catch (error) {
      setNotice(errorText(error));
      return undefined;
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  async function begin() {
    const when = Date.now();
    const next = await write({
      kind: "round-start", value: { objectId: object.id, label: name, operator, anchors: points, when,
        whenLocal: localClockAt(when) },
    }, "Inspection round started.");
    if (!next) return;
    choose(next.rounds?.at(-1)?.id ?? "");
    setName("");
    setEntry("");
  }

  async function note(point: RoundPoint, photo: string, memo: string, staff: string) {
    if (!round) return;
    const at = Date.now();
    const next = await write({
      kind: "round-point",
      value: { objectId: object.id, roundId: round.id, anchorId: point.id, observationId: photo,
        note: memo, operator: staff, at, local: localClockAt(at) },
    }, "Inspection recorded.");
    if (next) setEntry("");
  }

  async function close() {
    if (!round || !view || view.pending.length || view.needsRecovery) return;
    const at = Date.now();
    const next = await write({
      kind: "round-close", value: { objectId: object.id, roundId: round.id, operator, at,
        local: localClockAt(at) },
    }, "Round finished.");
    if (next) setClosed(true);
  }

  return <View style={ui.stack}>
    <Text style={ui.title}>Inspection rounds</Text>
    <Panel title="Start a local round">
      <Entry label="Round title" value={name} onChange={setName} />
      <Entry label="Inspector for starting or closing a round" value={operator} onChange={setOperator} />
      <View style={ui.row}>{object.anchors.map((anchor) => <Action key={anchor.id} text={anchor.label}
        selected={points.includes(anchor.id)} onPress={() => toggle(anchor.id)} />)}</View>
      <Action text="Start inspection round" primary disabled={busy || !name.trim() || !operator.trim() || !points.length}
        onPress={() => void begin()} />
    </Panel>
    <Panel title="Recorded rounds">
      <Action text="Include closed rounds" selected={showClosed} onPress={() => { setClosed(!showClosed); setEntry(""); }} />
      {eligible.length === 0 && <Text style={ui.body}>No rounds meet this selection.</Text>}
      <View style={ui.row}>{eligible.map((item) => <Action key={item.id} text={`${item.label} · ${item.id}`}
        selected={round?.id === item.id} onPress={() => { choose(item.id); setEntry(""); }} />)}</View>
      {round && view && <>
        <Text style={ui.body}>{view.recorded} of {view.points.length} assigned points visited · {view.measured} comparable with earlier photos</Text>
        <Text style={ui.muted}>Opened by {round.operator} · {recordTimeLabel({ at: round.formation, local: round.formationLocal })}</Text>
        {round.completion ? <Text style={ui.muted}>
          Closed by {round.completion.operator} · {recordTimeLabel(round.completion)}
        </Text> : <Action text="Close completed round" disabled={busy || view.pending.length > 0 ||
          view.needsRecovery || !operator.trim()} onPress={() => void close()} />}
      </>}
      {notice ? <Text style={ui.body} accessibilityLiveRegion="polite">{notice}</Text> : null}
    </Panel>
    {view?.points.map((point) => <Panel title={point.label} key={`${round?.id}/${point.id}`}>
      <Text style={point.state === "missing-evidence" ? ui.error : ui.muted}>
        {point.state === "pending" ? "Awaiting an inspection" :
          point.state === "complete" ? "Inspection recorded" : "Original photograph is unavailable"}
      </Text>
      {point.visit && <>
        <Text style={ui.body}>{point.visit.note}</Text>
        <Text style={ui.muted}>{point.visit.operator} · {recordTimeLabel(point.visit)} · {point.visit.observationId}</Text>
      </>}
      {point.comparison && <ComparisonView result={point.comparison} />}
      {(point.state === "pending" && !round?.completion || point.observation) && <Action
        text={entryId === point.id ? "Close evidence" : point.observation ? "Show evidence" : "Record point"}
        selected={entryId === point.id} onPress={() => setEntry(entryId === point.id ? "" : point.id)} />}
      {entryId === point.id && point.observation && <EvidencePhoto observation={point.observation} />}
      {entryId === point.id && point.state === "pending" && !round?.completion &&
        <InspectForm point={point} busy={busy} inspector={operator}
          save={(photo, memo, staff) => void note(point, photo, memo, staff)} />}
    </Panel>)}
  </View>;
}

function InspectForm({ point, busy, inspector, save }: {
  point: RoundPoint;
  busy: boolean;
  inspector: string;
  save: (id: string, note: string, operator: string) => void;
}) {
  const [selected, setSelected] = useState("");
  const [text, setText] = useState("");
  const [staff, setStaff] = useState(inspector);
  const [from, setFrom] = useState(0);
  const shown = 6;
  const options = point.alternatives.slice(from, from + shown);
  return <View style={ui.stack}>
    {point.alternatives.length === 0 && <Text style={ui.muted}>
      Capture a photograph of this point before recording the inspection.
    </Text>}
    <View style={ui.row}>{options.map((photo) => <Action key={photo.id}
      text={`${photo.id} · ${recordTimeLabel(photo)}`} selected={photo.id === selected}
      onPress={() => setSelected(photo.id)} />)}</View>
    <View style={ui.row}>
      {from > 0 && <Action text="Newer photos" onPress={() => setFrom(from - shown)} />}
      {from + shown < point.alternatives.length && <Action text="Older photos" onPress={() => setFrom(from + shown)} />}
    </View>
    {selected && <Text style={ui.muted}>Chosen photograph {selected}</Text>}
    <Entry label="Inspector" value={staff} onChange={setStaff} />
    <Entry label="Condition note" value={text} onChange={setText} multiline />
    <Action text="Save this inspection" primary disabled={busy || !selected || !staff.trim() || !text.trim()}
      onPress={() => save(selected, text, staff)} />
  </View>;
}
