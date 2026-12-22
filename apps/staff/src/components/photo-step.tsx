// Take one photo with the back camera and keep it on the phone until it uploads.
import { colors, radii } from '@storage/ui';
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
}: {
  label: string;
  onPhoto: (photo: KeptPhoto) => void;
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
      const id = Crypto.randomUUID();
      onPhoto({ id, uri: await keepPhoto(shot.uri, id, shot.width, shot.height) });
    } catch {
      setError('The photo did not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 14 }}>
      <View style={styles.box}>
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
  box: { height: 320, borderRadius: radii.lg, overflow: 'hidden', backgroundColor: colors.ink },
});
