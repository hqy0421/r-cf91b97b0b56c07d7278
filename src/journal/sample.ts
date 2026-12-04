import type { Media, ObjectRecord, Observation } from "../assessment/evidence.ts";
import { dispatch, receive } from "../custody/transfer.ts";
import type { Workbook } from "./workbook.ts";

export const OBJECTS: ObjectRecord[] = [
  {
    id: "vessel", accession: "CF 014", title: "Glazed storage jar", material: "glazed-ceramic",
    anchors: [
      { id: "rim", label: "Rim", description: "Break in the glaze just below the mouth" },
      { id: "foot", label: "Foot ring", description: "Outer edge on the underside" },
    ],
  },
  {
    id: "plate", accession: "CF 028", title: "Study of a fern", material: "paper",
    anchors: [
      { id: "fold", label: "Center fold", description: "Vertical crease across the impression" },
      { id: "corner", label: "Lower corner", description: "Right edge beside the plate mark" },
    ],
  },
];

export const SAMPLE_PHOTOS: Record<string, Media> = Object.fromEntries(
  ["vessel-initial", "vessel-repeat", "vessel-oblique", "paper-front"].map(ref =>
    [ref, { location: "sample", ref, width: 600, height: 420 }]),
);

export function photosFor(object: ObjectRecord): Media[] {
  const prefix = object.id === "vessel" ? "vessel-" : "paper-";
  return Object.values(SAMPLE_PHOTOS).filter(photo => photo.ref.startsWith(prefix));
}

export const sampleTime = Date.UTC(2026, 10, 14, 9);

function observation(id: number, data: Partial<Observation>): Observation {
  return {
    id: `obs-${id}`,
    objectId: "vessel",
    anchorId: "rim",
    capturedAt: sampleTime,
    view: "front",
    media: SAMPLE_PHOTOS["vessel-initial"],
    ruler: { from: { x: 0.1, y: 0.88 }, to: { x: 0.3, y: 0.88 }, millimeters: 20, verified: true },
    trace: [{ x: 0.4, y: 0.32 }, { x: 0.44, y: 0.38 }, { x: 0.48, y: 0.42 }],
    note: "",
    ...data,
  };
}

export function sampleWorkbook(): Workbook {
  const hour = 3_600_000;
  const first = observation(1, { note: "Rim fissure before packing." });
  const second = observation(2, {
    capturedAt: sampleTime + hour,
    ruler: { ...first.ruler!, verified: false },
    note: "Old ruler slipped while the jar was supported.",
  });
  const arrival = observation(3, {
    capturedAt: sampleTime + hour * 5,
    view: "oblique",
    media: SAMPLE_PHOTOS["vessel-oblique"],
    trace: [{ x: 0.38, y: 0.32 }, { x: 0.43, y: 0.41 }, { x: 0.55, y: 0.48 }],
    note: "Arrival orientation was limited by the mount.",
  });
  const repeat = observation(4, {
    capturedAt: sampleTime + hour * 8,
    media: SAMPLE_PHOTOS["vessel-repeat"],
    trace: [...first.trace, { x: 0.53, y: 0.47 }],
    note: "Front-on follow-up after the jar was dismounted.",
  });
  const print = observation(5, {
    objectId: "plate", anchorId: "fold", media: SAMPLE_PHOTOS["paper-front"], ruler: null,
    trace: [{ x: 0.51, y: 0.30 }, { x: 0.51, y: 0.64 }],
    note: "Crease photographed through its mount.",
  });
  const observations = [first, second, arrival, repeat, print];
  const outbound = dispatch("transfer-6", OBJECTS[0], observations, sampleTime + hour * 2, "Study store");
  const inbound = receive(outbound, OBJECTS[0], observations, sampleTime + hour * 6, "North gallery");
  return {
    version: 1,
    nextId: 11,
    objects: OBJECTS.map(object => ({ ...object, anchors: object.anchors.map(anchor => ({ ...anchor })) })),
    observations,
    transfers: [inbound],
    readings: [
      { id: "reading-7", objectId: "vessel", at: sampleTime + hour * 2, celsius: 20, humidity: 52, location: "Study store" },
      { id: "reading-8", objectId: "vessel", at: sampleTime + hour * 4, celsius: 22, humidity: 68, location: "Loading bay" },
      { id: "reading-9", objectId: "vessel", at: sampleTime + hour * 7, celsius: 21, humidity: 50, location: "North gallery" },
    ],
    notes: [
      { id: "note-10", objectId: "vessel", at: sampleTime + hour * 5, text: "Arrival photo was taken through the packing aperture." },
    ],
  };
}
