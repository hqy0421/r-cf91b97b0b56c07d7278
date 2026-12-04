import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import {
  analyzeLocal,
  deviceTimeZone,
  formatClock,
  localClockAt,
  localClockFromResolved,
  utcLabel,
} from "../time/clock.ts";
import type { Analysis, LocalClock, Pass, ResolvedLocal } from "../time/clock.ts";
import { Action, Entry, ui, colors } from "./design.tsx";

const COMMON_ZONES = ["Asia/Shanghai", "Europe/London", "America/New_York", "UTC"];

export type Moment = { at: number; local: LocalClock | null };

export type LocalTimeDraft = {
  text: string;
  zone: string;
  pass: Pass | null;
  setText: (value: string) => void;
  setZone: (value: string) => void;
  choosePass: (pass: Pass) => void;
  reset: () => void;
  /** Resolution with the currently selected pass (used for the live preview). */
  selection: Analysis | null;
  /** Zone/wall survey without a pass choice (always exposes both fall-back candidates). */
  survey: Analysis | null;
  /** Resolve the draft to the absolute instant + preserved clock, or throw. */
  resolve: () => Moment;
};

/**
 * Controller for a local-time entry field. The wall text is the time the
 * operator sees on the site clock; `zone` is the device/site IANA zone. For a
 * repeated autumn hour the operator must pick a pass; the controller never
 * chooses one implicitly.
 */
export function useLocalTimeDraft(initial: { text?: string; zone?: string } = {}): LocalTimeDraft {
  const [text, setTextState] = useState(initial.text ?? "");
  const [zone, setZoneState] = useState(initial.zone ?? deviceTimeZone());
  const [pass, setPass] = useState<Pass | null>(null);

  const survey = useMemo<Analysis | null>(() => {
    if (!text.trim()) return null;
    return analyzeLocal({ wall: text, zone });
  }, [text, zone]);

  const selection = useMemo<Analysis | null>(() => {
    if (!text.trim()) return null;
    return analyzeLocal({ wall: text, zone, pass: pass ?? undefined });
  }, [text, zone, pass]);

  function setText(value: string) {
    setTextState(value);
    // Editing the wall time invalidates any previous pass decision.
    setPass(null);
  }
  function setZone(value: string) {
    setZoneState(value);
    setPass(null);
  }
  function choosePass(next: Pass) {
    setPass(next);
  }
  function reset() {
    setTextState("");
    setPass(null);
  }
  function resolve(): Moment {
    if (!text.trim()) {
      const at = Date.now();
      return { at, local: localClockAt(at, zone.trim() || deviceTimeZone()) };
    }
    const resolved: ResolvedLocal = (() => {
      const analysis = analyzeLocal({ wall: text, zone, pass: pass ?? undefined });
      if (analysis.status === "resolved") return analysis.resolved;
      if (analysis.status === "ambiguous") {
        // Surface the candidate choice to the caller as an error; the field
        // renders the two buttons so the operator can disambiguate.
        const error = new Error(
          `That local time occurs twice when clocks fall back. Choose the first or second occurrence in the time field.`,
        ) as Error & { candidates?: ResolvedLocal[] };
        error.candidates = analysis.candidates;
        throw error;
      }
      throw analysis.error;
    })();
    return { at: resolved.at, local: localClockFromResolved(resolved) };
  }

  return { text, zone, pass, setText, setZone, choosePass, reset, selection, survey, resolve };
}

export function LocalTimeField({ draft, label = "Local time (YYYY-MM-DD HH:mm, blank = device clock)" }: {
  draft: LocalTimeDraft;
  label?: string;
}) {
  const ambiguous = draft.survey?.status === "ambiguous" ? draft.survey.candidates : [];
  const invalid = draft.survey?.status === "invalid" ? draft.survey.error : null;
  const resolved = draft.selection?.status === "resolved" ? draft.selection.resolved : null;
  return (
    <View style={{ gap: 6 }}>
      <Entry label={label} value={draft.text} onChange={draft.setText} />
      <Entry label="Time zone (IANA, e.g. America/New_York)" value={draft.zone} onChange={draft.setZone} />
      <View style={ui.row}>
        {COMMON_ZONES.map(zone => (
          <Action key={zone} text={zone} selected={draft.zone === zone} onPress={() => draft.setZone(zone)} />
        ))}
      </View>
      {invalid ? <Text style={ui.error} accessibilityRole="alert">{invalid.message}</Text> : null}
      {ambiguous.length > 0 && (
        <View style={[ui.card, { backgroundColor: colors.warm, gap: 8 }]}>
          <Text style={ui.bold}>This wall hour occurs twice on the autumn clock change — record which pass:</Text>
          <View style={ui.row}>
            {ambiguous.map(candidate => (
              <Action
                key={candidate.at}
                text={`${candidate.occurrenceLabel} · ${utcLabel(candidate.at)}`}
                selected={draft.pass === candidate.pass}
                onPress={() => draft.choosePass(candidate.pass as Pass)}
              />
            ))}
          </View>
          <Text style={ui.muted}>The app keeps the offset of the pass you choose and never guesses it.</Text>
        </View>
      )}
      {resolved ? (
        <Text style={ui.muted}>
          Recorded as {formatClock({
            wall: resolved.wall, zone: resolved.zone, offsetMinutes: resolved.offsetMinutes,
            pass: resolved.ambiguous ? resolved.pass : null, abbreviation: resolved.abbreviation,
          })} · absolute {utcLabel(resolved.at)}
        </Text>
      ) : !draft.text.trim() ? (
        <Text style={ui.muted}>Blank uses the device clock at the current zone ({draft.zone}); the local offset is saved.</Text>
      ) : null}
    </View>
  );
}
