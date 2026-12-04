import { useState } from "react";
import { Text, View } from "react-native";
import { compare, measure, observationsFor } from "../assessment/evidence.ts";
import type { Comparison, Observation, ObjectRecord } from "../assessment/evidence.ts";
import type { Workbook } from "../journal/workbook.ts";
import { Action, Panel, timeLabel, ui } from "./design.tsx";
import { PhotoCanvas } from "./PhotoCanvas.tsx";

const labels: Record<string, string> = {
  "missing-observation": "A paired observation is missing",
  "different-anchor": "The photos show different inspection points",
  "invalid-order": "Select two observations in chronological order",
  "view-changed": "The camera direction changed",
  "missing-ruler": "No ruler was documented",
  "invalid-ruler": "Ruler points cannot establish a length",
  "unverified-ruler": "Ruler was not verified",
  "missing-trace": "A measured crack trace is missing",
};

export function comparisonReason(reason: string) {
  const [side, issue] = reason.includes(":") ? reason.split(":") : ["", reason];
  return (side === "before" ? "Before · " : side === "after" ? "After · " : "") + (labels[issue] ?? issue);
}

export function ComparisonView({ result }: { result: Comparison }) {
  return (
    <View style={result.kind === "uncertain" ? ui.warn : ui.standout}>
      <Text style={[ui.body, ui.bold]}>
        {{ uncertain: "Change uncertain", stable: "Within 0.50 mm", longer: "Crack longer", shorter: "Crack shorter" }[result.kind]}
      </Text>
      <Text style={ui.body}>Before {result.beforeMm?.toFixed(2) ?? "—"} mm · After {result.afterMm?.toFixed(2) ?? "—"} mm</Text>
      {result.deltaMm !== null && <Text style={ui.body}>Difference {result.deltaMm.toFixed(2)} mm</Text>}
      {result.reasons.map(reason => <Text key={reason} style={ui.muted}>{comparisonReason(reason)}</Text>)}
    </View>
  );
}

export function EvidencePhoto({ observation }: { observation: Observation }) {
  const length = measure(observation);
  return (
    <View style={ui.stack}>
      <PhotoCanvas media={observation.media}
        ruler={observation.ruler ? [observation.ruler.from, observation.ruler.to] : []} trace={observation.trace} />
      <Text style={ui.muted}>{observation.id} · {timeLabel(observation.capturedAt)} · {observation.view}</Text>
      <Text style={ui.body}>{length.millimeters !== null
        ? `Measured ${length.millimeters.toFixed(2)} mm`
        : length.issue ? comparisonReason(length.issue) : "No measured crack trace"}</Text>
      {observation.note ? <Text style={ui.body}>{observation.note}</Text> : null}
    </View>
  );
}

function Pairs({ items }: { items: Observation[] }) {
  const [left, setLeft] = useState<string>();
  const [right, setRight] = useState<string>();
  const before = items.find(item => item.id === left) ?? items[1];
  const after = items.find(item => item.id === right) ?? items[0];
  return (
    <>
      <Panel title="Choose the pair">
        {items.length === 0 && <Text style={ui.body}>Capture a photograph for this inspection point.</Text>}
        {items.map(item => (
          <View key={item.id} style={ui.stack}>
            <Text style={ui.muted}>{item.id} · {timeLabel(item.capturedAt)} · {item.view}</Text>
            <View style={ui.row}>
              <Action text={`Before ${item.id}`} selected={before?.id === item.id} onPress={() => setLeft(item.id)} />
              <Action text={`After ${item.id}`} selected={after?.id === item.id} onPress={() => setRight(item.id)} />
            </View>
          </View>
        ))}
        <ComparisonView result={compare(before, after)} />
      </Panel>
      {before && <Panel title="Before"><EvidencePhoto observation={before} /></Panel>}
      {after && <Panel title="After"><EvidencePhoto observation={after} /></Panel>}
    </>
  );
}

export function Review({ object, book }: { object: ObjectRecord; book: Workbook }) {
  const [anchorId, setAnchor] = useState(object.anchors[0].id);
  return (
    <View style={ui.stack}>
      <Text style={ui.title}>Reinspect condition</Text>
      <Panel title="Inspection point">
        <View style={ui.row}>
          {object.anchors.map(anchor =>
            <Action key={anchor.id} text={anchor.label} selected={anchor.id === anchorId} onPress={() => setAnchor(anchor.id)} />)}
        </View>
      </Panel>
      <Pairs key={anchorId} items={observationsFor(book.observations, object.id, anchorId)} />
    </View>
  );
}
