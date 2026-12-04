import { useEffect, useRef, useState } from "react";
import { CameraView, useCameraPermissions } from "expo-camera";
import { Text } from "react-native";
import type { CameraPanelProps } from "./cameraProps.ts";
import { Action, Panel, errorText, ui } from "./design.tsx";
import { keepPhoto } from "./photo.ts";

export function CameraPanel({ onPhoto, onClose }: CameraPanelProps) {
  const [permission, request] = useCameraPermissions();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const camera = useRef<CameraView>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function photograph() {
    if (!camera.current || !ready || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await camera.current.takePictureAsync({ quality: 0.72 });
      if (!result) throw new Error("The camera returned no image.");
      if (!mounted.current) return;
      const media = await keepPhoto(result);
      if (mounted.current) onPhoto(media);
    } catch (failure) {
      if (mounted.current) setError(errorText(failure));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <Panel title="Camera">
      {permission?.granted ? (
        <>
          <CameraView ref={camera} facing="back" onCameraReady={() => setReady(true)}
            onMountError={event => setError(event.message)} style={{ height: 300, borderRadius: 8 }} />
          <Action text="Take photo" onPress={() => void photograph()} disabled={!ready || busy} primary />
        </>
      ) : (
        <>
          <Text style={ui.body}>Camera access is required for a live photograph.</Text>
          <Action text="Allow camera" disabled={permission?.canAskAgain === false}
            onPress={() => void request().catch(failure => setError(errorText(failure)))} />
          {permission?.canAskAgain === false && <Text style={ui.muted}>Enable camera access in device settings.</Text>}
        </>
      )}
      {error ? <Text style={ui.error} accessibilityRole="alert">{error}</Text> : null}
      <Action text="Close camera" onPress={onClose} />
    </Panel>
  );
}
