import { useMemo, useState } from "react";
import { Share, Text, View } from "react-native";
import type { ObjectRecord } from "../assessment/evidence.ts";
import { inspectionDocument, dossierText } from "../custody/dossier.ts";
import { needsReview, transferInventory } from "../custody/inventory.ts";
import type { TransferRow } from "../custody/inventory.ts";
import type { Workbook } from "../journal/workbook.ts";
import { Action, Entry, Panel, errorText, recordTimeLabel, timeLabel, ui } from "./design.tsx";

const statuses = ["all", "in-transit", "received"] as const;

export function CustodyRegister({ object, book }: { object: ObjectRecord; book: Workbook }) {
  const [status, setStatus] = useState<typeof statuses[number]>("all");
  const [notes, setNotes] = useState(false);
  const [text, setText] = useState("");
  const [focus, setFocus] = useState("");
  const [limit, setLimit] = useState(7);
  const [notice, setNotice] = useState("");
  const [now, setNow] = useState(Date.now);
  function refreshOpenTransfers() {
    setNow(Date.now());
    setNotice("Open journey durations refreshed.");
  }
  const result = useMemo(() => transferInventory({
    object, transfers: book.transfers, observations: book.observations, readings: book.readings,
    notes: book.notes, now,
  }, { state: status === "all" ? undefined : status, text, attentionOnly: notes }),
    [book.notes, book.observations, book.readings, book.transfers, notes, now, object, status, text]);
  const row = result.rows.find((item) => item.transfer.id === focus);
  const document = row ? inspectionDocument(object, row.transfer, book.observations, book.readings, book.notes, now) : null;
  const labels = (ids: readonly string[]) => ids.map((id) => object.anchors.find((anchor) => anchor.id === id)?.label ?? id);

  function clearDetails() {
    setFocus("");
    setNotice("");
    setLimit(7);
  }

  async function share() {
    if (!document) return;
    try {
      await Share.share({ title: `Transfer ${document.transfer}`, message: dossierText(document) });
    } catch (error) {
      setNotice(errorText(error));
    }
  }

  return <View style={ui.stack}>
    <Text style={ui.title}>Custody register</Text>
    <Panel title="Find a transfer">
      <Entry label="Transfer reference, station or original local time" value={text} onChange={(value) => { setText(value); clearDetails(); }} />
      <View style={ui.row}>
        {statuses.map((item) => <Action key={item} text={item === "all" ? "All transfers" : item.replace("-", " ")}
          selected={status === item} onPress={() => { setStatus(item); clearDetails(); }} />)}
        <Action text="Needs review" selected={notes} onPress={() => { setNotes(!notes); clearDetails(); }} />
      </View>
      <Text style={ui.muted}>{result.total} transfers · {result.active} open · {result.review} with findings</Text>
      {result.active > 0 && <>
        <Action text="Refresh open journeys" onPress={refreshOpenTransfers} />
        <Text style={ui.muted}>Open durations as of {timeLabel(now)}</Text>
      </>}
      {notice && <Text style={ui.body} accessibilityLiveRegion="polite">{notice}</Text>}
    </Panel>
    <Panel title={`${result.rows.length} matching transfers`}>
      {result.rows.length === 0 && <Text style={ui.body}>No transfers match these filters.</Text>}
      {result.rows.slice(0, limit).map((item) => <View key={item.transfer.id} style={needsReview(item) ? ui.warn : ui.standout}>
        <Text style={[ui.body, ui.bold]}>{item.transfer.out.place} → {item.transfer.in?.place ?? "Awaiting receipt"}</Text>
        <Text style={ui.muted}>{item.transfer.id} · out {recordTimeLabel(item.transfer.out)}
          {item.transfer.in ? ` · in ${recordTimeLabel(item.transfer.in)}` : ""} · {item.elapsedMinutes} min</Text>
        <Text style={ui.body}>{item.departureReady} dispatch photos · {item.arrivalReady} receipt photos · {item.excursions} environmental flags</Text>
        <Findings item={item} labels={labels} />
        <Action text={`Open ${item.transfer.id}`} selected={focus === item.transfer.id}
          onPress={() => { setFocus(item.transfer.id); setNotice(""); }} />
      </View>)}
      {limit < result.rows.length && <Action text="Show more transfers" onPress={() => setLimit(limit + 7)} />}
    </Panel>
    {document && <Panel title="Transfer report">
      <Action text="Share report as text" onPress={() => void share()} />
      <Text selectable style={ui.body}>{dossierText(document)}</Text>
    </Panel>}
  </View>;
}

function Findings({ item, labels }: { item: TransferRow; labels: (value: readonly string[]) => string[] }) {
  const groups = [
    ["Missing", item.missingAnchors], ["Uncertain", item.uncertainAnchors],
    ["Longer trace", item.longerAnchors], ["Shorter trace", item.shorterAnchors],
  ] as const;
  return <>
    {groups.filter(([, ids]) => ids.length > 0).map(([name, ids]) =>
      <Text key={name} style={ui.error}>{name} · {labels(ids).join(", ")}</Text>)}
  </>;
}
