// Things to add, before they are saved: the list, then a photo or a typed name. Photos are taken with the
// phone's own camera, which has the flash and the lenses. The Camera tab has one that reads labels too.
import { photoColors, radii, touch } from '@storage/ui';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useIsFocused } from 'expo-router';
import { type ReactNode, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { AiQuestion } from '@/components/ai-help';
import { SectionTitle } from '@/components/back-screen';
import { LineIcon } from '@/components/line-icon';
import { Body, Button, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { useLabelReader } from '@/lib/labels';
import type { Row, Shot, Snaps } from '@/lib/snaps';
import { tapped } from '@/lib/tap';
import { themedStyles, useColors } from '@/lib/theme';

/** The height of the camera beside a list. */
const CAMERA = 320;
const SHUTTER = 72;

/** What the camera on the Camera tab does with labels. */
type Labels = {
  onRead: (code: string) => void;
  /** Looking one up. */
  busy: boolean;
  /** Why the last one leads nowhere. */
  problem?: string;
};

export function SnapList({
  snaps,
  ai,
  labels,
  children,
}: {
  snaps: Snaps;
  ai: boolean;
  /** On the Camera tab: a camera in the screen, that reads labels too. */
  labels?: Labels;
  /** What to do with the list, right under it. Only there once something is on it. */
  children: ReactNode;
}) {
  const styles = useStyles();
  const colors = useColors();
  const { rows, pending, snap, nameLate, addTyped, change, remove, problem } = snaps;
  const count = rows.length + pending;
  // A tab stays there under the next one. Its camera does not.
  const open = useIsFocused();
  // Most of the screen, until there is a list to see.
  const tall = Math.max(CAMERA, Math.round(useWindowDimensions().height * 0.5));
  const height = count === 0 ? tall : CAMERA;

  async function choose() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
    });
    if (!picked.canceled) picked.assets.forEach(snap);
  }

  async function take() {
    snaps.setProblem(undefined);
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted)
        return snaps.setProblem(
          'Allow the camera for STOR.IST in your phone’s Settings to take photos here.',
        );
      const taken = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (!taken.canceled) taken.assets.forEach(snap);
    } catch {
      snaps.setProblem('The camera did not open. Try again, or choose a photo from this phone.');
    }
  }

  return (
    <>
      <AiQuestion onAnswered={(yes) => yes && nameLate()} />
      {count > 0 && <SectionTitle>{`On the list (${count})`}</SectionTitle>}
      {[...rows].reverse().map((row) => (
        <ThingLine
          key={row.id}
          row={row}
          onName={(title) => change(row.id, { title })}
          onRemove={() => remove(row.id)}
        />
      ))}
      {problem && <Outcome text={problem} />}
      {count > 0 && children}
      {(count > 0 || !labels) && (
        <SectionTitle>{count > 0 ? 'Add more things' : 'Add things'}</SectionTitle>
      )}
      {labels ? (
        <>
          <Pressable
            accessibilityRole="button"
            onPress={() => void choose()}
            style={({ pressed }) => [styles.choose, pressed && { opacity: 0.6 }]}
          >
            <LineIcon name="picture" size={18} color={colors.green} />
            <Text style={styles.chooseText}>Choose photos from this phone</Text>
          </Pressable>
          {open ? (
            <SnapCamera height={height} labels={labels} onSnap={snap} />
          ) : (
            <View style={[styles.camera, { height }]} />
          )}
          <Button label="Type one without a photo" variant="secondary" onPress={addTyped} />
        </>
      ) : (
        <>
          <Button
            label="Choose photos from phone"
            icon="picture"
            variant="secondary"
            onPress={() => void choose()}
          />
          <Button label="Open camera" icon="camera" onPress={() => void take()} />
          <Button label="Add item without a photo" variant="secondary" onPress={addTyped} />
        </>
      )}
      {ai && (
        <Body muted>
          To find the names, the photos go to an AI service (Anthropic). Your name and address do
          not.
        </Body>
      )}
    </>
  );
}

/** Stays open between photos. */
function SnapCamera({
  height,
  labels,
  onSnap,
}: {
  height: number;
  labels: Labels;
  onSnap: (shot: Shot) => void;
}) {
  const styles = useStyles();
  const [permission, ask] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // Any other code, such as on a box from a shop, is only part of the picture.
  const read = useLabelReader((code) => labels.onRead(code));
  const off = busy || !ready || labels.busy;

  async function take() {
    if (!camera.current) return;
    setBusy(true);
    setError(undefined);
    try {
      const shot = await camera.current.takePictureAsync({ quality: 0.8 });
      tapped();
      onSnap(shot);
    } catch {
      setError('That photo did not work. Try again.');
    } finally {
      setBusy(false);
    }
  }

  if (!permission) return null;
  if (!permission.granted)
    return permission.canAskAgain ? (
      <Button label="Allow the camera" onPress={() => void ask()} />
    ) : (
      <Body muted>Allow the camera for STOR.IST in your phone’s Settings to take photos here.</Body>
    );
  return (
    <>
      <View style={[styles.camera, { height }]}>
        <CameraView
          ref={camera}
          style={StyleSheet.absoluteFill}
          facing="back"
          onCameraReady={() => setReady(true)}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={!off ? ({ data }) => read(data) : undefined}
        />
        <View pointerEvents="none" style={styles.hint}>
          <Text accessibilityLiveRegion="polite" style={styles.hintText}>
            {labels.busy
              ? 'Looking up the label…'
              : (labels.problem ?? 'Point at a label, or take a photo of a thing')}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Take a photo"
          disabled={off}
          onPress={() => void take()}
          style={({ pressed }) => [styles.shutter, (pressed || off) && { opacity: 0.6 }]}
        >
          <View style={styles.shutterInside} />
        </Pressable>
      </View>
      {error && <Outcome text={error} />}
    </>
  );
}

function ThingLine({
  row,
  onName,
  onRemove,
}: {
  row: Row;
  onName: (title: string) => void;
  onRemove: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.line}>
      {row.picture && (
        <Image
          source={{ uri: row.picture.uri }}
          style={styles.picture}
          contentFit="cover"
          accessibilityLabel={`Photo of ${row.title || 'this thing'}`}
        />
      )}
      <TextInput
        accessibilityLabel="Name"
        value={row.title}
        editable={!row.added}
        onChangeText={onName}
        maxLength={120}
        placeholder={row.naming ? 'Finding its name…' : 'Type its name'}
        placeholderTextColor={colors.muted}
        style={styles.input}
      />
      {!row.added && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Take ${row.title || 'this'} off the list`}
          onPress={onRemove}
          style={styles.remove}
        >
          <LineIcon name="close" size={18} />
        </Pressable>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  choose: {
    alignSelf: 'flex-start',
    minHeight: touch.min,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingRight: 12,
  },
  chooseText: { fontFamily: type.semibold, fontSize: 15, color: colors.green },
  hint: { position: 'absolute', top: 12, left: 12, right: 12, alignItems: 'center' },
  hintText: {
    fontFamily: type.semibold,
    fontSize: 15,
    lineHeight: 21,
    textAlign: 'center',
    color: photoColors.text,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.md,
    overflow: 'hidden',
  },
  shutter: {
    position: 'absolute',
    bottom: 14,
    alignSelf: 'center',
    width: SHUTTER,
    height: SHUTTER,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: SHUTTER / 2,
    borderWidth: 4,
    borderColor: photoColors.button,
  },
  shutterInside: {
    width: SHUTTER - 18,
    height: SHUTTER - 18,
    borderRadius: SHUTTER / 2,
    backgroundColor: photoColors.button,
  },
  camera: {
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: photoColors.back,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  picture: { width: 52, height: 52, borderRadius: radii.sm },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    fontFamily: type.body,
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.white,
  },
  remove: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
}));
