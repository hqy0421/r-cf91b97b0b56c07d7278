import { toImagePoint } from "../optics/geometry.ts";
import { markImageLabel } from "./markablePhotoProps.ts";
import type { MarkablePhotoProps } from "./markablePhotoProps.ts";

export function MarkablePhoto({ size, onMark, children }: MarkablePhotoProps) {
  return (
    <button type="button" aria-label={markImageLabel}
      style={{
        ...size, position: "relative", padding: 0, border: 0,
        background: "transparent", display: "block", cursor: "crosshair", touchAction: "manipulation",
      }}
      onPointerDown={event => {
        if (!event.isPrimary || event.button !== 0) return;
        const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
        const point = toImagePoint({ x: event.clientX - left, y: event.clientY - top }, { width, height });
        if (point) onMark(point);
      }}>
      {children}
    </button>
  );
}
