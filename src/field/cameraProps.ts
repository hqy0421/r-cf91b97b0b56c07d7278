import type { Media } from "../assessment/evidence.ts";

export type CameraPanelProps = {
  onPhoto: (media: Media) => void;
  onClose: () => void;
};
