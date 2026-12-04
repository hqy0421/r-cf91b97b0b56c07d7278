import type { ReactNode } from "react";
import type { Point, Size } from "../optics/geometry.ts";

export const markImageLabel = "Photograph. Tap to mark the active point.";

export type MarkablePhotoProps = {
  size: Size;
  onMark: (point: Point) => void;
  children: ReactNode;
};
