// Reads the QR code on a label, or takes the code that is printed under it.
import { parseLabelCode } from '@storage/api';
import { photoColors, radii } from '@storage/ui';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Body, Button, ErrorText, Field } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { tapped } from '@/lib/tap';
import { themedStyles } from '@/lib/theme';

export function Scanner({
  prompt,
  busy,
  onScan,
}: {
  prompt: string;
  busy?: boolean;
  onScan: (code: string) => void;
}) {
  const styles = useStyles();
  const [permission, ask] = useCameraPermissions();
  const last = useRef<{ data: string; at: number }>(undefined);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string>();

  function read(data: string) {
    // The camera reads the same label many times a second.
    const now = Date.now();
    if (busy || (last.current?.data === data && now - last.current.at < 2500)) return;
    last.current = { data, at: now };
    const code = parseLabelCode(data);
    if (!code) return setError('That is not one of our labels.');
    setError(undefined);
    tapped();
    onScan(code);
  }

  function useTyped() {
    const code = parseLabelCode(typed.replace(/\s/g, ''));
    if (!code) return setError('That is the 8 letters and numbers under the square.');
    setError(undefined);
    onScan(code);
  }

  if (typing)
    return (
      <View style={{ gap: 10 }}>
        <Field
          label="Code on the label"
          value={typed}
          onChangeText={setTyped}
          autoCapitalize="characters"
          autoCorrect={false}
          autoFocus
          onSubmitEditing={useTyped}
          returnKeyType="done"
        />
        {error && <ErrorText>{error}</ErrorText>}
        <Button label="Use this code" busy={busy} onPress={useTyped} />
        <Button label="Use the camera" variant="secondary" onPress={() => setTyping(false)} />
      </View>
    );

  return (
    <View style={{ gap: 10 }}>
      {permission?.granted ? (
        <View style={styles.frame}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={busy ? undefined : ({ data }) => read(data)}
          />
          <View pointerEvents="none" style={styles.over}>
            <View style={styles.target} />
            <Text style={styles.prompt}>{prompt}</Text>
          </View>
        </View>
      ) : (
        permission && (
          <>
            <Body>{prompt}. The camera reads the label.</Body>
            {permission.canAskAgain ? (
              <Button label="Allow the camera" onPress={() => void ask()} />
            ) : (
              <Body muted>Allow the camera for STOR.IST in your phone’s Settings.</Body>
            )}
          </>
        )
      )}
      {error && <ErrorText>{error}</ErrorText>}
      <Button label="Type the code instead" variant="secondary" onPress={() => setTyping(true)} />
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  frame: {
    height: 340,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: photoColors.back,
  },
  over: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  target: {
    width: 190,
    height: 190,
    borderWidth: 3,
    borderColor: photoColors.text,
    borderRadius: radii.lg,
  },
  prompt: {
    fontFamily: type.semibold,
    fontSize: 16,
    color: photoColors.text,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
}));
