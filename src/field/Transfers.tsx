import { useState } from "react";
import { Text, View } from "react-native";
import type { ObjectRecord } from "../assessment/evidence.ts";
import { inspectTransfer } from "../custody/transfer.ts";
import type { Transfer } from "../custody/transfer.ts";
import type { Session, Workbook } from "../journal/workbook.ts";
import { Action, Entry, Panel, errorText, parseTime, timeLabel, ui } from "./design.tsx";
import { ComparisonView, EvidencePhoto } from "./Review.tsx";

function Dossier({ transfer, object, book }: { transfer: Transfer; object: ObjectRecord; book: Workbook }) {
  const result = inspectTransfer(transfer, object, book.observations, book.readings, book.notes, Date.now());
  const [photoId, setPhotoId] = useState<string>();
  const photo = book.observations.find(item => item.id === photoId && item.objectId === object.id);
  return (
    <>
      {result.rows.map(row => (
        <Panel key={row.anchorId} title={object.anchors.find(item => item.id === row.anchorId)?.label ?? row.anchorId}>
          <View style={ui.row}>
            {row.departureId
              ? <Action text={`Dispatch ${row.departureId}`} selected={photoId === row.departureId} onPress={() => setPhotoId(row.departureId!)} />
              : <Text style={ui.muted}>Dispatch evidence missing</Text>}
            {row.arrivalId
              ? <Action text={`Receipt ${row.arrivalId}`} selected={photoId === row.arrivalId} onPress={() => setPhotoId(row.arrivalId!)} />
              : <Text style={ui.muted}>Receipt evidence missing</Text>}
          </View>
          <ComparisonView result={row.comparison} />
        </Panel>
      ))}
      {photo && <Panel title="Checkpoint photograph"><EvidencePhoto observation={photo} /></Panel>}
      <Panel title="Conditions during transfer">
        <Text style={ui.body}>{result.climate.readings.length} readings · {result.climate.flagged.length} outside material limits</Text>
        {result.climate.flagged.map(({ reading, flags }) => (
          <Text key={reading.id} style={ui.error}>
            {reading.location} · {timeLabel(reading.at)} · {reading.celsius} °C / {reading.humidity}% RH · {flags.join(", ")}
          </Text>
        ))}
        {result.climate.notes.map(note => <Text key={note.id} style={ui.muted}>{timeLabel(note.at)} · {note.text}</Text>)}
      </Panel>
    </>
  );
}

export function Transfers({ object, book, session }: { object: ObjectRecord; book: Workbook; session: Session }) {
  const [selection, setSelection] = useState<string>();
  const [place, setPlace] = useState("");
  const [time, setTime] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const relevant = book.transfers.filter(item => item.objectId === object.id).reverse();
  const active = relevant.find(item => !item.in);
  const selected = relevant.find(item => item.id === selection) ?? relevant[0];

  async function sign() {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const value = { at: parseTime(time), place, objectId: object.id };
      const result = await session.submit(active
        ? { kind: "receive", value: { ...value, transferId: active.id } }
        : { kind: "dispatch", value });
      setSelection(active?.id ?? result.transfers.at(-1)?.id);
      setPlace("");
      setTime("");
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={ui.stack}>
      <Text style={ui.title}>Transfer condition</Text>
      <Panel title={active ? "Receive open transfer" : "Dispatch object"}>
        <Text style={ui.body}>{active
          ? `Open since ${timeLabel(active.out.at)} · ${active.out.place}`
          : "Dispatch records the latest evidence available at the checkpoint for each inspection point."}</Text>
        <Entry label={active ? "Receipt location" : "Dispatch location"} value={place} onChange={setPlace} />
        <Entry label="UTC time (YYYY-MM-DD HH:mm, optional)" value={time} onChange={setTime} />
        <Action text={active ? "Sign receipt" : "Sign dispatch"} onPress={() => void sign()} disabled={busy} primary />
        {error ? <Text style={ui.error} accessibilityRole="alert">{error}</Text> : null}
      </Panel>
      {relevant.length > 0 && (
        <Panel title="Checkpoints">
          <View style={ui.row}>
            {relevant.map(item => (
              <Action key={item.id} text={`${item.out.place} · ${item.id}`} selected={selected?.id === item.id}
                onPress={() => setSelection(item.id)} />
            ))}
          </View>
          {selected && (
            <>
              <Text style={ui.body}>Dispatch · {selected.out.place} · {timeLabel(selected.out.at)}</Text>
              <Text style={ui.body}>{selected.in
                ? `Receipt · ${selected.in.place} · ${timeLabel(selected.in.at)}`
                : "Awaiting receipt"}</Text>
            </>
          )}
        </Panel>
      )}
      {selected && <Dossier key={selected.id} transfer={selected} object={object} book={book} />}
    </View>
  );
}
