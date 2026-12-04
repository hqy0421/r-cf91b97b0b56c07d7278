import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";
import type { Media } from "../assessment/evidence.ts";
import { fittedSize } from "../optics/geometry.ts";
import type { Point } from "../optics/geometry.ts";
import { MarkablePhoto } from "./MarkablePhoto";
import { colors } from "./design.tsx";
import { photoSource } from "./photo.ts";

function Mark({ point, color }: { point: Point; color: string }) {
  return <View style={[styles.mark, { left: `${point.x * 100}%`, top: `${point.y * 100}%`, backgroundColor: color }]} />;
}

export function PhotoCanvas({ media, ruler, trace, onMark }: {
  media: Media;
  ruler: readonly Point[];
  trace: readonly Point[];
  onMark?: (point: Point) => void;
}) {
  const [width, setWidth] = useState(0);
  const fitted = fittedSize(media, { width, height: 300 });
  const content = (
    <>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Image accessibilityLabel="Condition photograph" source={photoSource(media)}
          style={StyleSheet.absoluteFill} resizeMode="stretch" />
        {ruler.map((point, index) => <Mark key={index} point={point} color="#ffe089" />)}
        {trace.map((point, index) => <Mark key={index} point={point} color="#de4b31" />)}
      </View>
    </>
  );
  return (
    <View onLayout={event => setWidth(event.nativeEvent.layout.width)} style={styles.viewport}>
      {fitted.width > 0 && (onMark ? (
        <MarkablePhoto size={fitted} onMark={onMark}>{content}</MarkablePhoto>
      ) : <View style={fitted}>{content}</View>)}
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: { minHeight: 90, alignItems: "center", justifyContent: "center", borderRadius: 8, overflow: "hidden", backgroundColor: colors.light },
  mark: { position: "absolute", width: 11, height: 11, borderRadius: 8, marginLeft: -5, marginTop: -5, borderWidth: 1, borderColor: "#211805" },
});
