// Take one photo with the back camera and keep it on the phone until it uploads.
import { photoColors, radii } from '@storage/ui';
import { CameraView } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { keepPhoto } from '@/lib/photos';
import { Button, ErrorText } from './primitives';

export type KeptPhoto = { id: string; uri: string };

export function PhotoStep({
  label,
  onPhoto,
  many,
  each,
}: {
  label: string;
  onPhoto?: (photo: KeptPhoto) => void;
  /** One photo of many things: a taller view, and the photo is handed over as it was taken. */
  many?: (shot: { uri: string; width: number; height: number }) => Promise<void>;
  /** One thing after another: the camera stays open, and each photo is handed over at once. */
  each?: (shot: { uri: string; width: number; height: number }) => void;
}) {
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function take() {
    if (!camera.current || !ready) return;
    setBusy(true);
    setError(undefined);
    try {
      const shot = await camera.current.takePictureAsync({ quality: 0.8 });
      if (each) {
        each(shot);
        return;
      }
      if (many) {
        await many(shot);
        return;
      }
      const id = Crypto.randomUUID();
      onPhoto?.({ id, uri: await keepPhoto(shot.uri, id, shot.width, shot.height) });
    } catch {
      setError('The photo did not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={[styles.box, many && styles.tall]}>
        <CameraView
          ref={camera}
          style={StyleSheet.absoluteFill}
          facing="back"
          onCameraReady={() => setReady(true)}
        />
      </View>
      <Button
        label={ready ? label : 'Camera starting…'}
        variant="go"
        busy={busy}
        onPress={() => void take()}
      />
      {error && <ErrorText>{error}</ErrorText>}
    </View>
  );
}

const styles = StyleSheet.create({
  tall: { height: 460 },
  box: {
    height: 320,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: photoColors.back,
  },
});
