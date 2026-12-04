import { Pressable } from "react-native";
import { toImagePoint } from "../optics/geometry.ts";
import { markImageLabel } from "./markablePhotoProps.ts";
import type { MarkablePhotoProps } from "./markablePhotoProps.ts";

export function MarkablePhoto({ size, onMark, children }: MarkablePhotoProps) {
  return (
    <Pressable accessibilityLabel={markImageLabel} style={size} onPress={event => {
      const point = toImagePoint({ x: event.nativeEvent.locationX, y: event.nativeEvent.locationY }, size);
      if (point) onMark(point);
    }}>
      {children}
    </Pressable>
  );
}
