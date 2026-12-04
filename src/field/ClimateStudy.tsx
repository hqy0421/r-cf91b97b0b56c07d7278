import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import type { ObjectRecord } from "../assessment/evidence.ts";
import { environmentalSeries } from "../climate/series.ts";
import type { Workbook } from "../journal/workbook.ts";
import { Action, Entry, Panel, errorText, parseTime, recordTimeLabel, timeLabel, ui } from "./design.tsx";

type Dates = { from?: number; through?: number };
const empty = { from: "", through: "" };

export function ClimateStudy({ object, book }: { object: ObjectRecord; book: Workbook }) {
  const [draft, setDraft] = useState(empty);
  const [filter, setFilter] = useState<Dates>({});
  const [site, setSite] = useState("");
  const [outside, setOutside] = useState(false);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(10);
  const report = useMemo(() => environmentalSeries(object, book.readings, book.notes,
    { ...filter, location: site || undefined, outsideOnly: outside }), [book.notes, book.readings, filter, object, outside, site]);

  function apply() {
    try {
      const from = draft.from.trim() ? parseTime(draft.from) : undefined;
      const through = draft.through.trim() ? parseTime(draft.through) : undefined;
      if (from !== undefined && through !== undefined && from > through) {
        throw new Error("The first timestamp must be before the last.");
      }
      setFilter({ from, through });
      setSite("");
      setLimit(10);
      setError("");
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  function clear() {
    setDraft(empty);
    setFilter({});
    setOutside(false);
    setSite("");
    setError("");
    setLimit(10);
  }

  return <View style={ui.stack}>
    <Text style={ui.title}>Environment review</Text>
    <Panel title="Time window">
      <Text style={ui.muted}>Filter bounds use UTC minute dates. Record lines show the originally entered local time and offset. Blank fields include all available readings on that side.</Text>
      <Entry label="From (YYYY-MM-DD HH:mm)" value={draft.from}
        onChange={(from) => setDraft((value) => ({ ...value, from }))} />
      <Entry label="Through (YYYY-MM-DD HH:mm)" value={draft.through}
        onChange={(through) => setDraft((value) => ({ ...value, through }))} />
      <View style={ui.row}>
        <Action text="Apply window" onPress={apply} primary />
        <Action text="Clear window" onPress={clear} />
      </View>
      {error ? <Text style={ui.error} accessibilityRole="alert">{error}</Text> : null}
    </Panel>
    <Panel title="Location summaries">
      {report.locations.length === 0 && <Text style={ui.body}>No readings in the selected time window.</Text>}
      <Text style={ui.body}>
        Material limits {report.limits.minC}–{report.limits.maxC} °C · {report.limits.minRH}–{report.limits.maxRH}% RH
      </Text>
      <Text style={ui.muted}>{report.recordCount} readings · {report.concernCount} outside limits</Text>
      {report.locations.map((row) => <View key={row.location} style={ui.stack}>
        <Action text={row.location} selected={site === row.location}
          onPress={() => { setSite(site === row.location ? "" : row.location); setLimit(10); }} />
        <Text style={ui.body}>
          {row.readings} readings · {row.flags} flagged · {timeLabel(row.first)} to {timeLabel(row.last)}
        </Text>
        <Text style={ui.muted}>Temperature {describe(row.temperature, "°C")}</Text>
        <Text style={ui.muted}>Humidity {describe(row.humidity, "% RH")}</Text>
      </View>)}
    </Panel>
    <Panel title={site ? `Readings at ${site}` : "Readings at all locations"}>
      <Action text="Outside material limits only" selected={outside} onPress={() => { setOutside(!outside); setLimit(10); }} />
      <Text style={ui.muted}>Showing {Math.min(limit, report.selected)} of {report.selected}</Text>
      {report.readings.slice(0, limit).map((row) => <View key={row.reading.id} style={row.concerns.length > 0 ? ui.warn : ui.standout}>
        <Text style={ui.body}>
          {row.reading.location} · {row.reading.celsius} °C · {row.reading.humidity}% RH
        </Text>
        <Text style={ui.muted}>{row.reading.id} · {recordTimeLabel(row.reading)}</Text>
        {row.minutesSincePrior !== null && <Text style={ui.muted}>
          {row.minutesSincePrior.toFixed(1)} min since the previous reading at this location
        </Text>}
        {row.concerns.length > 0 && <Text style={ui.error}>{row.concerns.join(" and ")}</Text>}
      </View>)}
      {limit < report.selected && <Action text="Show more readings" onPress={() => setLimit(limit + 10)} />}
    </Panel>
    <Panel title="Condition explanations">
      {report.notes.length === 0 && <Text style={ui.body}>No explanation in this window.</Text>}
      {report.notes.map((note) => <View key={note.id} style={ui.stack}>
        <Text style={ui.muted}>{recordTimeLabel(note)} · {note.id}</Text>
        <Text style={ui.body}>{note.text}</Text>
      </View>)}
    </Panel>
  </View>;
}

function describe(values: { min: number; max: number; mean: number }, units: string) {
  return `${values.min}–${values.max} ${units} · mean ${values.mean.toFixed(1)} ${units}`;
}
