import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { comparisonSeries } from "../assessment/comparisons.ts";
import type { Comparison, ObjectRecord } from "../assessment/evidence.ts";
import type { Workbook } from "../journal/workbook.ts";
import { ComparisonView, EvidencePhoto } from "./Review.tsx";
import { Action, Panel, timeLabel, ui } from "./design.tsx";

const options = ["all", "stable", "uncertain", "longer", "shorter"] as const;
const views = ["any", "front", "reverse", "oblique"] as const;
const label: Record<typeof options[number], string> = {
  all: "All outcomes", uncertain: "Uncertain", stable: "Stable", longer: "Longer", shorter: "Shorter",
};

export function ComparisonHistory({ object, book }: { object: ObjectRecord; book: Workbook }) {
  const [anchorId, setAnchor] = useState(object.anchors[0]?.id ?? "");
  const [direction, setDirection] = useState<typeof views[number]>("any");
  const [kind, setKind] = useState<typeof options[number]>("all");
  const [detail, setDetail] = useState("");
  const [limit, setLimit] = useState(8);

  const review = useMemo(() => anchorId ? comparisonSeries(object, book.observations, anchorId, {
    view: direction === "any" ? undefined : direction, kind: kind === "all" ? undefined : kind,
  }) : null, [anchorId, book.observations, direction, kind, object]);

  function reset() {
    setDetail("");
    setLimit(8);
  }

  return <View style={ui.stack}>
    <Text style={ui.title}>Comparison history</Text>
    <Panel title="Select consecutive evidence">
      <View style={ui.row}>{object.anchors.map((row) => <Action key={row.id} text={row.label}
        selected={row.id === anchorId} onPress={() => { setAnchor(row.id); reset(); }} />)}</View>
      <Text style={ui.muted}>Filter photographs before pairing by direction.</Text>
      <View style={ui.row}>{views.map((row) => <Action key={row} text={row === "any" ? "Any direction" : row}
        selected={row === direction} onPress={() => { setDirection(row); reset(); }} />)}</View>
      <Text style={ui.muted}>Filter comparison outcomes.</Text>
      {review && <Text style={ui.muted}>
        {review.count ? "Pairs are ordered newest first." : "This inspection point has no photographs in that direction."}
      </Text>}
      <View style={ui.row}>{options.map((row) => <Action key={row} text={label[row]}
        selected={row === kind} onPress={() => { setKind(row); reset(); }} />)}</View>
    </Panel>
    {review && <Panel title={`${review.pairs.length} of ${review.totalPairs} comparisons`}>
      <Text style={ui.body}>{review.count} photos · {describe(review.counts)}</Text>
      {review.pairs.length === 0 && <Text style={ui.muted}>No consecutive observations match the chosen outcome.</Text>}
      {review.pairs.slice(0, limit).map((row) => {
        const id = row.before.id + "/" + row.after.id;
        return <View key={id} style={ui.stack}>
          <Text style={[ui.body, ui.bold]}>{row.before.id} → {row.after.id}</Text>
          <Text style={ui.muted}>{timeLabel(row.before.capturedAt)} to {timeLabel(row.after.capturedAt)}</Text>
          <Text style={ui.muted}>{row.days.toFixed(2)} days between photographs</Text>
          <ComparisonView result={row.result} />
          <Action text={detail === id ? "Hide paired photos" : "View paired photos"} selected={detail === id}
            onPress={() => setDetail(detail === id ? "" : id)} />
          {detail === id && <View style={ui.stack}>
            <Text style={ui.label}>Earlier photograph</Text>
            <EvidencePhoto observation={row.before} />
            <Text style={ui.label}>Later photograph</Text>
            <EvidencePhoto observation={row.after} />
          </View>}
        </View>;
      })}
      {limit < review.pairs.length && <Action text="Show more comparisons" onPress={() => setLimit(limit + 8)} />}
    </Panel>}
  </View>;
}

function describe(count: Record<Comparison["kind"], number>) {
  return [`${count.stable} stable`, `${count.uncertain} uncertain`,
    `${count.longer} longer`, `${count.shorter} shorter`].join(" · ");
}
