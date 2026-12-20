// Full-width QR scanner. Calls onScan once per label; the same label is ignored for two seconds.
import { parseLabelCode } from '@storage/api';
import { colors, radii } from '@storage/ui';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFeedback } from '@/lib/feedback';
import { Body, Button, Field } from './primitives';

export function Scanner({
  prompt,
  onScan,
  paused,
}: {
  prompt: string;
  onScan: (code: string) => void;
  paused?: boolean;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const last = useRef<{ code: string; at: number } | null>(null);
  const feedback = useFeedback();
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');

  // A torn or wet label: type the code printed under the QR code.
  const typedEntry = typing ? (
    <View style={{ gap: 10 }}>
      <Field
        label="Label code"
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="characters"
        autoCorrect={false}
        autoFocus
        onSubmitEditing={submitTyped}
        returnKeyType="done"
      />
      <Button label="Use this code" onPress={submitTyped} />
    </View>
  ) : (
    <Button label="Type the code instead" variant="secondary" onPress={() => setTyping(true)} />
  );

  function submitTyped() {
    const code = parseLabelCode(typed);
    if (!code) {
      feedback.error();
      return;
    }
    setTyped('');
    setTyping(false);
    onScan(code);
  }

  if (!permission) return <View style={styles.frame} />;
  if (!permission.granted) {
    return (
      <View style={[styles.frame, styles.centered]}>
        <Body>The camera reads the labels.</Body>
        <Button label="Allow the camera" onPress={() => void requestPermission()} />
        {typedEntry}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, gap: 12 }}>
      <View style={styles.frame}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={
            paused
              ? undefined
              : ({ data }) => {
                  const now = Date.now();
                  if (last.current && last.current.code === data && now - last.current.at < 2000)
                    return;
                  last.current = { code: data, at: now };
                  const code = parseLabelCode(data);
                  if (!code) {
                    feedback.error();
                    return;
                  }
                  onScan(code);
                }
          }
        />
        <View pointerEvents="none" style={styles.overlay}>
          <View style={styles.target} />
          <Text style={styles.prompt}>{prompt}</Text>
        </View>
      </View>
      {!paused && typedEntry}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    flex: 1,
    minHeight: 280,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: colors.ink,
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
    gap: 16,
    backgroundColor: colors.white,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  target: {
    width: 220,
    height: 220,
    borderWidth: 4,
    borderColor: colors.greenLight,
    borderRadius: radii.lg,
  },
  prompt: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.white,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
});
