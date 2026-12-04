import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import type { ObjectRecord } from "../assessment/evidence.ts";
import { transferStations } from "../custody/stations.ts";
import { excursions } from "../climate/conditions.ts";
import type { Workbook } from "../journal/workbook.ts";
import { Action, Panel, recordTimeLabel, timeLabel, ui } from "./design.tsx";

export function JourneyView({ object, book }: { object: ObjectRecord; book: Workbook }) {
  const journeys = useMemo(() => book.transfers.filter((row) => row.objectId === object.id)
    .sort((a, b) => b.out.at - a.out.at), [book.transfers, object.id]);
  const [choice, setChoice] = useState("");
  const [site, setSite] = useState("");
  const [flaggedOnly, setFlagged] = useState(false);
  const [limit, setLimit] = useState(12);
  const item = journeys.find((row) => row.id === choice) ?? journeys[0];
  const derived = item && transferStations(item, object, book.readings, book.notes, Date.now());
  const selected = derived?.points.find((row) => row.label === site);

  return <View style={ui.stack}>
    <Text style={ui.title}>Journey conditions</Text>
    <Panel title="Transfer period">
      {journeys.length ? <View style={ui.row}>{journeys.map((row) => <Action key={row.id}
        text={`${row.id} · ${row.out.place}`} selected={item?.id === row.id}
        onPress={() => { setChoice(row.id); setSite(""); setLimit(12); }} />)}</View>
        : <Text style={ui.body}>Sign a dispatch to review journey conditions here.</Text>}
      {item && derived && <Text style={ui.muted}>
        {timeLabel(derived.timeWindow.first)} to {timeLabel(derived.timeWindow.last)}
        {item.in ? " · Signed receipt" : " · Journey remains open"}
      </Text>}
    </Panel>
    {derived && <Panel title={`${derived.readingCount} readings during the journey`}>
      {derived.points.map((row) => <View key={row.label} style={row.outside.length > 0 ? ui.warn : ui.standout}>
        <Action text={row.label} selected={site === row.label}
          onPress={() => { setSite(site === row.label ? "" : row.label); setLimit(12); }} />
        {row.readings.length ? <>
          <Text style={ui.body}>{row.readings.length} readings · {row.outside.length} outside limits</Text>
          <Text style={ui.muted}>
            {row.temperature?.low}–{row.temperature?.high} °C · peak {row.peakRH}% RH
            {row.elapsed !== null ? ` · ${row.elapsed.toFixed(1)} min between first and last observation` : ""}
          </Text>
        </> : <Text style={ui.muted}>No reading was recorded at this station during the journey.</Text>}
      </View>)}
    </Panel>}
    {selected && <Panel title={selected.label}>
      <Action text="Outside limits only" selected={flaggedOnly} onPress={() => { setFlagged(!flaggedOnly); setLimit(12); }} />
      {(!flaggedOnly ? selected.readings : selected.outside).slice(0, limit).map((row) =>
        <View key={row.id} style={ui.stack}>
          <Text style={ui.body}>{row.celsius} °C · {row.humidity}% RH</Text>
          <Text style={ui.muted}>{row.id} · {recordTimeLabel(row)}</Text>
          <Text style={ui.muted}>{excursions(object.material, row).join(" and ") || "Inside limits"}</Text>
        </View>)}
      {(flaggedOnly ? selected.outside : selected.readings).length > limit &&
        <Action text="Show more station readings" onPress={() => setLimit(limit + 12)} />}
    </Panel>}
    {derived && <Panel title="Travel notes">
      {derived.notes.length === 0 && <Text style={ui.muted}>No notes recorded in the journey window.</Text>}
      {derived.notes.map((row) => <View key={row.id} style={ui.stack}>
        <Text style={ui.muted}>{recordTimeLabel(row)} · {row.id}</Text>
        <Text style={ui.body}>{row.text}</Text>
      </View>)}
    </Panel>}
  </View>;
}
