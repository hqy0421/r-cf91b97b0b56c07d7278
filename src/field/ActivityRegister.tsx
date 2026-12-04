import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { workbookActivity } from "../journal/activity.ts";
import type { ActivityType } from "../journal/activity.ts";
import { workbookAudit } from "../journal/notebook-audit.ts";
import type { Workbook } from "../journal/workbook.ts";
import type { ObjectRecord } from "../assessment/evidence.ts";
import { EvidencePhoto } from "./Review.tsx";
import { Action, Entry, Panel, recordTimeLabel, ui } from "./design.tsx";

const options: { id: ActivityType | "all"; label: string }[] = [
  { id: "all", label: "All activity" }, { id: "photo", label: "Photos" },
  { id: "reading", label: "Readings" }, { id: "note", label: "Explanations" },
  { id: "dispatch", label: "Dispatches" }, { id: "receive", label: "Receipts" },
  { id: "round", label: "Rounds" }, { id: "care", label: "Care actions" },
];
const labels: Record<ActivityType, string> = {
  photo: "Photograph", reading: "Condition reading", note: "Explanation", dispatch: "Dispatch", receive: "Receipt", round: "Inspection round", care: "Care action",
};

export function ActivityRegister({ object, book }: { object: ObjectRecord; book: Workbook }) {
  const [allObjects, setAll] = useState(false);
  const [kind, setKind] = useState<ActivityType | "all">("all");
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(12);
  const [expanded, setExpanded] = useState("");
  const [report, setReport] = useState(false);
  const [issuesOnly, setIssuesOnly] = useState(false);
  const objectId = allObjects ? undefined : object.id;
  const activity = useMemo(() => workbookActivity(book, {
    objectId, type: kind === "all" ? undefined : kind, terms: search, limit,
  }), [book, kind, limit, objectId, search]);
  const audit = useMemo(() => report ? workbookAudit(book, objectId) : undefined, [book, objectId, report]);
  const findings = audit?.issues.filter((item) => !issuesOnly || item.severity === "issue") ?? [];

  function reset() {
    setLimit(12);
    setExpanded("");
  }
  return <View style={ui.stack}>
    <Text style={ui.title}>Workbook activity</Text>
    <Panel title="Find an entry">
      <View style={ui.row}>
        <Action text="Selected object" selected={!allObjects} onPress={() => { setAll(false); reset(); }} />
        <Action text="All collection objects" selected={allObjects} onPress={() => { setAll(true); reset(); }} />
      </View>
      <View style={ui.row}>{options.map((item) => <Action key={item.id} text={item.label} selected={kind === item.id}
        onPress={() => { setKind(item.id); reset(); }} />)}</View>
      <Entry label="Find ID, object, location or note" value={search}
        onChange={(value) => { setSearch(value); reset(); }} />
    </Panel>
    <Panel title={`Showing ${activity.events.length} of ${activity.total} entries`}>
      {activity.events.length === 0 && <Text style={ui.body}>No entries match these filters.</Text>}
      {activity.events.map((event) => <View key={event.key} style={ui.standout}>
        <Text style={[ui.body, ui.bold]}>{labels[event.type]} · {event.title}</Text>
        <Text style={ui.muted}>{event.object} · {event.id} · {recordTimeLabel(event)}</Text>
        <Text style={ui.body}>{event.detail}</Text>
        {event.photo && <Action text={expanded === event.key ? "Hide photo" : "Open photo"}
          selected={expanded === event.key} onPress={() => setExpanded(expanded === event.key ? "" : event.key)} />}
        {event.photo && expanded === event.key && <EvidencePhoto observation={event.photo} />}
      </View>)}
      {activity.events.length < activity.total &&
        <Action text="Show more activity" onPress={() => setLimit(limit + 12)} />}
    </Panel>
    <Panel title="Notebook integrity">
      <Action text={report ? "Close integrity view" : "Check references"} onPress={() => setReport(!report)} />
      {audit && <>
        <Text style={ui.body}>{audit.verifiedReferences} record references inspected · {audit.needsReview} issues</Text>
        <Action text="Show issues only" selected={issuesOnly} onPress={() => setIssuesOnly(!issuesOnly)} />
        {findings.length === 0 && <Text style={ui.muted}>No issues in this selection.</Text>}
        {findings.map((row, index) => <View key={`${row.code}/${row.reference}/${index}`}
          style={row.severity === "issue" ? ui.warn : ui.standout}>
          <Text style={[ui.body, ui.bold]}>{row.reference} · {row.object}</Text>
          <Text style={ui.body}>{row.detail}</Text>
        </View>)}
      </>}
    </Panel>
  </View>;
}
