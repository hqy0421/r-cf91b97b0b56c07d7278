import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { plateInventory } from "../assessment/inventory.ts";
import type { ObjectRecord } from "../assessment/evidence.ts";
import type { View as PhotoView } from "../optics/geometry.ts";
import { orientationLabel, photoAnalysis } from "../optics/capture-quality.ts";
import type { Workbook } from "../journal/workbook.ts";
import { Action, Entry, Panel, recordTimeLabel, ui } from "./design.tsx";
import { ComparisonView, EvidencePhoto, comparisonReason } from "./Review.tsx";

const sourceOptions = ["all", "sample", "device"] as const;
const qualities = ["all", "measurable", "visual"] as const;
const directions = ["all", "front", "reverse", "oblique"] as const;
const page = 8;

export function PlateLibrary({ object, book }: { object: ObjectRecord; book: Workbook }) {
  const [anchor, setAnchor] = useState("");
  const [search, setSearch] = useState("");
  const [quality, setQuality] = useState<typeof qualities[number]>("all");
  const [view, setView] = useState<PhotoView | "all">("all");
  const [source, setSource] = useState<typeof sourceOptions[number]>("all");
  const [visible, setVisible] = useState(page);
  const [chosen, setChosen] = useState("");
  const result = useMemo(() => plateInventory(object, book.observations, {
    objectId: object.id,
    anchorId: anchor || undefined,
    quality: quality === "all" ? undefined : quality,
    view: view === "all" ? undefined : view,
    source: source === "all" ? undefined : source,
    text: search,
  }), [anchor, book.observations, object, quality, search, source, view]);
  const detail = result.observations.find((row) => row.item.id === chosen);
  const analysis = detail ? photoAnalysis(detail.item.media, detail.item.trace, detail.item.ruler) : null;

  function resetPage() {
    setVisible(page);
    setChosen("");
  }

  return <View style={ui.stack}>
    <Text style={ui.title}>Photo library</Text>
    <Panel title="Search the object’s evidence">
      <Entry label="Find record, point or note" value={search} onChange={(value) => { setSearch(value); resetPage(); }} />
      <View style={ui.row}>
        <Action text="All points" selected={!anchor} onPress={() => { setAnchor(""); resetPage(); }} />
        {object.anchors.map((item) => <Action key={item.id} text={item.label} selected={anchor === item.id}
          onPress={() => { setAnchor(item.id); resetPage(); }} />)}
      </View>
      <Text style={ui.muted}>Measurement</Text>
      <View style={ui.row}>
        {qualities.map((item) => <Action key={item} text={item === "all" ? "Any quality" : item}
          selected={quality === item} onPress={() => { setQuality(item); resetPage(); }} />)}
      </View>
      <Text style={ui.muted}>Direction</Text>
      <View style={ui.row}>
        {directions.map((item) => <Action key={item} text={item === "all" ? "Any view" : item}
          selected={view === item} onPress={() => { setView(item); resetPage(); }} />)}
      </View>
      <Text style={ui.muted}>Source</Text>
      <View style={ui.row}>
        {sourceOptions.map((item) => <Action key={item} text={item === "all" ? "Any source" : item}
          selected={source === item} onPress={() => { setSource(item); resetPage(); }} />)}
      </View>
    </Panel>
    {anchor && result.anchors.filter((row) => row.id === anchor).map((row) =>
      <Panel key={row.id} title={row.label}>
        <Text style={ui.body}>{row.measured} measured of {row.total} photographs</Text>
        {row.views.map(({ view, count }) => <Text key={view} style={ui.muted}>{view} · {count}</Text>)}
        <Text style={ui.body}>Most recent pair</Text>
        <ComparisonView result={row.comparison} />
      </Panel>)}
    <Panel title={`${result.observations.length} matching photos`}>
      {result.observations.length === 0 && <Text style={ui.body}>No evidence meets all of these filters.</Text>}
      {result.observations.slice(0, visible).map((row) =>
        <View key={row.item.id} style={ui.stack}>
          <Action text={`${row.item.id} · ${row.anchor}`} selected={chosen === row.item.id}
            onPress={() => setChosen(chosen === row.item.id ? "" : row.item.id)} />
          <Text style={ui.muted}>{recordTimeLabel(row.item)} · {row.item.view}</Text>
          <Text style={ui.body}>{row.lengthMm === null
            ? comparisonReason(row.reason ?? "missing-trace")
            : `${row.lengthMm.toFixed(2)} mm`}</Text>
        </View>)}
      {visible < result.observations.length && <Action text="Show more photographs"
        onPress={() => setVisible((size) => size + page)} />}
    </Panel>
    {detail && analysis && <Panel title="Selected photograph">
      <EvidencePhoto observation={detail.item} />
      <Text style={ui.body}>
        {orientationLabel(detail.item.media.width, detail.item.media.height)} · {detail.item.media.width} × {detail.item.media.height} px
      </Text>
      <Text style={ui.body}>{analysis.tracePoints} marked points · {analysis.tracePixelLength?.toFixed(1) ?? "—"} image pixels</Text>
      {analysis.pixelsPerMillimeter !== null && <Text style={ui.body}>{analysis.pixelsPerMillimeter.toFixed(3)} px per mm</Text>}
      {analysis.coveredFraction !== null && <Text style={ui.muted}>
        Trace spans {(analysis.coveredFraction * 100).toFixed(1)}% of the longest normalized image axis
      </Text>}
      {analysis.notes.map((note) => <Text key={note.message}
        style={note.level === "review" ? ui.error : ui.muted}>{note.message}</Text>)}
    </Panel>}
  </View>;
}
