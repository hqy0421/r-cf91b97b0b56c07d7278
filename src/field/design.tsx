import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { formatClock, utcLabel } from "../time/clock.ts";
import type { LocalClock } from "../time/clock.ts";

export const colors = {
  ink: "#231e1b", muted: "#5d5148", paper: "#f7f3eb", card: "#fffdf9",
  border: "#d8cec1", accent: "#304b3d", light: "#e3ece3",
  rust: "#8b3f29", warm: "#f7e8db",
};

export const ui = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" },
  stack: { gap: 12 },
  title: { color: colors.ink, fontSize: 25, fontWeight: "700" },
  label: { color: colors.ink, fontSize: 17, fontWeight: "700" },
  body: { color: colors.ink, fontSize: 15, lineHeight: 22 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  error: { color: colors.rust, fontSize: 15, lineHeight: 22 },
  bold: { fontWeight: "700" },
  card: { backgroundColor: colors.card, borderRadius: 12, borderWidth: 1, borderColor: colors.border, padding: 15, gap: 10 },
  standout: { backgroundColor: colors.light, borderRadius: 10, padding: 13, gap: 5 },
  warn: { backgroundColor: colors.warm, borderRadius: 10, padding: 13, gap: 5 },
  button: { borderColor: colors.border, borderWidth: 1, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 13, minHeight: 44, justifyContent: "center" },
  primary: { backgroundColor: colors.accent, borderColor: colors.accent },
  selected: { backgroundColor: colors.light, borderColor: colors.accent },
  disabled: { opacity: 0.48 },
  input: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 10, borderRadius: 8, minHeight: 44, color: colors.ink, fontSize: 16 },
});

export function Action({ text, onPress, selected, primary, disabled }: {
  text: string;
  onPress: () => void;
  selected?: boolean;
  primary?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }}
      onPress={onPress} disabled={disabled}
      style={[ui.button, selected && ui.selected, primary && ui.primary, disabled && ui.disabled]}>
      <Text style={[ui.body, ui.bold, primary && { color: colors.card }]}>{text}</Text>
    </Pressable>
  );
}

export function Entry({ label, value, onChange, decimal = false, multiline = false }: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  decimal?: boolean;
  multiline?: boolean;
}) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={ui.muted}>{label}</Text>
      <TextInput accessibilityLabel={label} style={ui.input} value={value} onChangeText={onChange}
        multiline={multiline} keyboardType={decimal ? "numbers-and-punctuation" : "default"} />
    </View>
  );
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <View style={ui.card}><Text style={ui.label}>{title}</Text>{children}</View>;
}

/** Absolute instant rendered as the legacy UTC label (used for range bounds and "now"). */
export function timeLabel(ms: number): string {
  return utcLabel(ms);
}

/**
 * Label for a signed record: the original local wall time + offset the person
 * entered, including the fall-back pass; falls back to UTC for older records
 * that only carry an epoch.
 */
export function recordTimeLabel(marker: {
  at?: number;
  capturedAt?: number;
  local?: LocalClock | null;
} | null | undefined): string {
  if (!marker) return "";
  const at = marker.at ?? marker.capturedAt;
  if (at === undefined) return "";
  if (marker.local?.wall) return formatClock(marker.local);
  return timeLabel(at);
}

export function parseTime(value: string): number {
  if (!value.trim()) return Date.now();
  const input = value.trim();
  const match = /^(\d{4}-\d\d-\d\d)\s+(\d\d:\d\d)$/.exec(input);
  if (!match) throw new Error("Use YYYY-MM-DD HH:mm in UTC, or leave the time blank.");
  const timestamp = Date.parse(`${match[1]}T${match[2]}:00Z`);
  if (!Number.isFinite(timestamp) || timeLabel(timestamp).slice(0, 16) !== `${match[1]} ${match[2]}`) {
    throw new Error("Enter a valid UTC date and time.");
  }
  return timestamp;
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : "The local action failed.";
}
