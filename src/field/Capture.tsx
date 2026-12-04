import { useState } from "react";
import { Platform, Text, View } from "react-native";
import type { Media, ObjectRecord } from "../assessment/evidence.ts";
import { calibrate, traceLength } from "../optics/geometry.ts";
import type { Point, Ruler, View as Direction } from "../optics/geometry.ts";
import { photosFor } from "../journal/sample.ts";
import type { Session } from "../journal/workbook.ts";
import { localClockAt } from "../time/clock.ts";
import { Action, Entry, Panel, errorText, ui } from "./design.tsx";
import { CameraPanel } from "./CameraPanel";
import { PhotoCanvas } from "./PhotoCanvas.tsx";

const names: Record<string, string> = {
  "vessel-initial": "Front",
  "vessel-repeat": "Front follow-up",
  "vessel-oblique": "Oblique",
  "paper-front": "Paper study",
};

export function Capture({ object, session }: { object: ObjectRecord; session: Session }) {
  const [anchor, setAnchor] = useState(object.anchors[0].id);
  const [media, setMedia] = useState<Media | null>(null);
  const [view, setView] = useState<Direction>("front");
  const [marks, setMarks] = useState<Point[]>([]);
  const [trace, setTrace] = useState<Point[]>([]);
  const [mode, setMode] = useState<"ruler" | "trace">("ruler");
  const [verified, setVerified] = useState(false);
  const [mm, setMm] = useState("");
  const [note, setNote] = useState("");
  const [camera, setCamera] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const ruler: Ruler | null = marks.length === 2
    ? { from: marks[0], to: marks[1], millimeters: Number(mm), verified }
    : null;
  const length = media ? traceLength(media, trace, calibrate(media, ruler)) : null;

  function selectPhoto(photo: Media | null) {
    setMedia(photo);
    setView(photo?.ref === "vessel-oblique" ? "oblique" : "front");
    setMarks([]);
    setTrace([]);
    setMm("");
    setVerified(false);
    setMode("ruler");
    setMessage("");
    setError("");
  }

  async function save() {
    if (!media || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (marks.length === 1 || (!ruler && (mm.trim() || verified))) {
        throw new Error("Complete both ruler points or clear the ruler.");
      }
      const capturedAt = Date.now();
      const result = await session.submit({
        kind: "observe",
        value: { objectId: object.id, anchorId: anchor, media, view, ruler, trace, note: note.trim(),
          capturedAt, local: localClockAt(capturedAt) },
      });
      selectPhoto(null);
      setNote("");
      setMessage(`Saved ${result.observations.at(-1)?.id} for ${object.anchors.find(item => item.id === anchor)?.label}.`);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={ui.stack}>
      <Text style={ui.title}>Capture condition</Text>
      <Panel title="Inspection point">
        <View style={ui.row}>
          {object.anchors.map(item => <Action key={item.id} text={item.label} selected={anchor === item.id}
            disabled={busy} onPress={() => {
              if (item.id === anchor) return;
              setAnchor(item.id);
              selectPhoto(null);
              setNote("");
              setCamera(false);
            }} />)}
        </View>
        <Text style={ui.muted}>{object.anchors.find(item => item.id === anchor)?.description}</Text>
      </Panel>
      <Panel title="Photograph">
        <View style={ui.row}>
          {Platform.OS !== "web" && <Action text="Open camera" disabled={busy || camera} onPress={() => setCamera(true)} />}
          {photosFor(object).map(photo => <Action key={photo.ref} text={names[photo.ref]}
            selected={media?.ref === photo.ref} disabled={busy} onPress={() => { setCamera(false); selectPhoto(photo); }} />)}
        </View>
        <Text style={ui.muted}>Sample photographs are included for offline practice.</Text>
      </Panel>
      {camera && <CameraPanel onClose={() => setCamera(false)} onPhoto={photo => { selectPhoto(photo); setCamera(false); }} />}
      {media && !camera && (
        <Panel title="Scale and crack trace">
          <View style={ui.row}>
            {(["front", "reverse", "oblique"] as const).map(direction =>
              <Action key={direction} text={direction} selected={view === direction} disabled={busy} onPress={() => setView(direction)} />)}
          </View>
          <View style={ui.row}>
            <Action text="Ruler points" selected={mode === "ruler"} disabled={busy} onPress={() => setMode("ruler")} />
            <Action text="Crack points" selected={mode === "trace"} disabled={busy} onPress={() => setMode("trace")} />
            <Action text={mode === "ruler" ? "Clear ruler" : "Clear crack"} disabled={busy}
              onPress={() => {
                if (mode === "ruler") { setMarks([]); setMm(""); setVerified(false); }
                else setTrace([]);
              }} />
          </View>
          <Text style={ui.muted}>{mode === "ruler"
            ? "Tap two marks a known distance apart on the ruler (gold)."
            : "Tap along the visible crack in order (red). Leave blank if it cannot be traced."}</Text>
          <PhotoCanvas media={media} ruler={marks} trace={trace} onMark={busy ? undefined : point => {
            if (mode === "trace") setTrace([...trace, point]);
            else { setMarks(marks.length === 2 ? [point] : [...marks, point]); setVerified(false); }
          }} />
          <Entry label="Ruler distance (mm)" value={mm} onChange={value => { setMm(value); setVerified(false); }} decimal />
          <Action text="Ruler verified in the object plane" selected={verified}
            disabled={busy || marks.length !== 2} onPress={() => setVerified(!verified)} />
          <Text style={ui.body}>{length === null ? "No reliable crack length." : `Crack length ${length.toFixed(2)} mm`}</Text>
          <Entry label="Observation note" value={note} onChange={setNote} multiline />
          <Action text="Save observation" onPress={() => void save()} disabled={busy} primary />
        </Panel>
      )}
      {message ? <Text style={ui.body} accessibilityLiveRegion="polite">{message}</Text> : null}
      {error ? <Text style={ui.error} accessibilityRole="alert">{error}</Text> : null}
    </View>
  );
}
