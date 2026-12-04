import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import type { ObjectRecord } from "../assessment/evidence.ts";
import { excursionEpisodes } from "../climate/episodes.ts";
import type { Workbook } from "../journal/workbook.ts";
import { Action, Entry, Panel, errorText, recordTimeLabel, ui } from "./design.tsx";

const scopes = ["all", "temperature", "humidity"] as const;

export function ExcursionReview({ object, book }: { object: ObjectRecord; book: Workbook }) {
  const [location, setLocation] = useState("");
  const [scope, setScope] = useState<typeof scopes[number]>("all");
  const [maximum, setMaximum] = useState("60");
  const [span, setSpan] = useState(60);
  const [error, setError] = useState("");
  const [selection, setSelection] = useState<number>();
  const [limit, setLimit] = useState(8);
  const record = useMemo(() => excursionEpisodes(object, book.readings, {
    sameSite: location || undefined, windowMinutes: span,
  }), [book.readings, location, object, span]);
  const rows = record.episodes.filter((episode) => scope === "all" || episode.metric === scope);

  function adjust() {
    try {
      const next = Number(maximum);
      if (!/^\d+$/.test(maximum) || next < 1 || next > 10_080) {
        throw new Error("Enter an interval in minutes between 1 and 10,080.");
      }
      setError("");
      setSpan(next);
      setLimit(8);
      setSelection(undefined);
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  return <View style={ui.stack}>
    <Text style={ui.title}>Environmental excursions</Text>
    <Panel title="Group nearby out-of-limit readings">
      <Entry label="Largest gap between readings in the same episode (minutes)" value={maximum}
        onChange={setMaximum} decimal />
      <Action text="Apply grouping interval" onPress={adjust} />
      {error ? <Text style={ui.error} accessibilityRole="alert">{error}</Text> : null}
      <View style={ui.row}>
        <Action text="All locations" selected={!location} onPress={() => { setLocation(""); setSelection(undefined); }} />
        {record.locations.map((item) => <Action key={item} text={item} selected={location === item}
          onPress={() => { setLocation(item); setSelection(undefined); }} />)}
      </View>
      <View style={ui.row}>{scopes.map((item) => <Action key={item} text={item === "all" ? "Both measurements" : item}
        selected={scope === item} onPress={() => { setScope(item); setSelection(undefined); }} />)}</View>
      <Text style={ui.muted}>{record.flagged} of {record.selected} readings outside the limits</Text>
    </Panel>
    <Panel title={`${rows.length} episodes`}>
      <Text style={ui.body}>The start and end are the times of the first and last flagged readings.</Text>
      {rows.slice(0, limit).map((row, index) => <View key={`${row.location}/${row.metric}/${row.from}/${index}`} style={ui.warn}>
        <Text style={[ui.body, ui.bold]}>{row.location} · {row.direction} {row.metric}</Text>
        <Text style={ui.body}>{recordTimeLabel({ at: row.from, local: row.fromLocal })} to {recordTimeLabel({ at: row.to, local: row.toLocal })}</Text>
        <Text style={ui.muted}>
          Extreme {row.extremum}{row.metric === "temperature" ? " °C" : "% RH"} · limit {row.boundary} · {row.readings.length} readings
        </Text>
        <Action text={selection === index ? "Hide reading references" : "Show reading references"}
          selected={selection === index} onPress={() => setSelection(selection === index ? undefined : index)} />
        {selection === index && <Text selectable style={ui.body}>
          {row.readings.join(", ")} · Longest observed gap {row.maximumGap.toFixed(1)} min
        </Text>}
      </View>)}
      {limit < rows.length && <Action text="Show more episodes" onPress={() => setLimit(limit + 8)} />}
    </Panel>
  </View>;
}
