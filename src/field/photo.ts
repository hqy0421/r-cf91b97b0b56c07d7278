import { Platform } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import type { CameraCapturedPicture } from "expo-camera";
import type { Media } from "../assessment/evidence.ts";

const samples: Record<string, number> = {
  "vessel-initial": require("../../assets/vessel-initial.png"),
  "vessel-repeat": require("../../assets/vessel-repeat.png"),
  "vessel-oblique": require("../../assets/vessel-oblique.png"),
  "paper-front": require("../../assets/paper-front.png"),
};

export function photoSource(media: Media) {
  if (media.location === "sample") return samples[media.ref];
  return { uri: `${FileSystem.documentDirectory ?? ""}evidence/${media.ref}` };
}

export async function keepPhoto(picture: CameraCapturedPicture): Promise<Media> {
  if (Platform.OS === "web" || !FileSystem.documentDirectory) {
    throw new Error("Use the native app to save a camera photo.");
  }
  const root = `${FileSystem.documentDirectory}evidence/`;
  const directory = await FileSystem.getInfoAsync(root);
  if (!directory.exists) await FileSystem.makeDirectoryAsync(root, { intermediates: true });
  const ref = picture.uri.split("/").at(-1);
  if (!ref || !/^[\w.-]+\.jpe?g$/i.test(ref)) throw new Error("Camera photo has an unsupported file name.");
  await FileSystem.copyAsync({ from: picture.uri, to: root + ref });
  return { location: "device", ref, width: picture.width, height: picture.height };
}
