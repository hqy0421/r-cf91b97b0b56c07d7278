import { useState } from "react";
import { Text, View } from "react-native";
import type { ObjectRecord } from "../assessment/evidence.ts";
import { conditionLimits, excursions } from "../climate/conditions.ts";
import type { Command, Session, Workbook } from "../journal/workbook.ts";
import { Action, Entry, Panel, errorText, recordTimeLabel, ui } from "./design.tsx";
import { LocalTimeField, useLocalTimeDraft } from "./TimeEntry.tsx";

export function Conditions({ object, book, session }: { object: ObjectRecord; book: Workbook; session: Session }) {
  const [place, setPlace] = useState("");
  const [celsius, setCelsius] = useState("");
  const [rh, setRh] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const clock = useLocalTimeDraft();
  const limits = conditionLimits(object.material);

  async function save(kind: "read" | "explain") {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const moment = clock.resolve();
      if (kind === "read" && (!celsius.trim() || !rh.trim())) throw new Error("Enter both a temperature and humidity.");
      const command: Command = kind === "read"
        ? { kind, value: { objectId: object.id, at: moment.at, local: moment.local,
          celsius: Number(celsius), humidity: Number(rh), location: place.trim() } }
        : { kind, value: { objectId: object.id, at: moment.at, local: moment.local, text: note } };
      await session.submit(command);
      if (kind === "read") { setPlace(""); setCelsius(""); setRh(""); }
      else setNote("");
      clock.reset();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  const readings = book.readings.filter(item => item.objectId === object.id).sort((a, b) => b.at - a.at);
  const notes = book.notes.filter(item => item.objectId === object.id).sort((a, b) => b.at - a.at);
  return (
    <View style={ui.stack}>
      <Text style={ui.title}>Conditions and explanations</Text>
      <Panel title="Field entry">
        <LocalTimeField draft={clock} />
        <Text style={ui.muted}>Material limits · {limits.minC}–{limits.maxC} °C · {limits.minRH}–{limits.maxRH}% RH</Text>
        <Entry label="Reading location" value={place} onChange={setPlace} />
        <Entry label="Temperature (°C)" value={celsius} onChange={setCelsius} decimal />
        <Entry label="Relative humidity (%)" value={rh} onChange={setRh} decimal />
        <Action text="Save reading" onPress={() => void save("read")} disabled={busy} primary />
        <Entry label="Explanation of observed change" value={note} onChange={setNote} multiline />
        <Action text="Save explanation" onPress={() => void save("explain")} disabled={busy} />
        {error ? <Text style={ui.error} accessibilityRole="alert">{error}</Text> : null}
      </Panel>
      <Panel title="Recorded conditions">
        {readings.length === 0 && <Text style={ui.muted}>No readings recorded.</Text>}
        {readings.map(item => {
          const flags = excursions(object.material, item);
          return (
            <View key={item.id} style={flags.length ? ui.warn : ui.standout}>
              <Text style={ui.body}>{item.location} · {item.celsius} °C / {item.humidity}% RH</Text>
              <Text style={ui.muted}>{recordTimeLabel(item)}{flags.length ? ` · Outside limits: ${flags.join(", ")}` : ""}</Text>
            </View>
          );
        })}
      </Panel>
      <Panel title="Change explanations">
        {notes.length === 0 && <Text style={ui.muted}>No explanations recorded.</Text>}
        {notes.map(item => <Text key={item.id} style={ui.body}>{recordTimeLabel(item)} · {item.text}</Text>)}
      </Panel>
    </View>
  );
}
