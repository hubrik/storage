// Things to add, before they are saved: the list, then the camera, photos from the phone or a typed name.
import { radii, touch } from '@storage/ui';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useIsFocused } from 'expo-router';
import { type ReactNode, useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { AiQuestion } from '@/components/ai-help';
import { SectionTitle } from '@/components/back-screen';
import { LineIcon } from '@/components/line-icon';
import { Body, Button, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import type { Row, Shot, Snaps } from '@/lib/snaps';
import { tapped } from '@/lib/tap';
import { themedStyles, useColors } from '@/lib/theme';

export function SnapList({
  snaps,
  ai,
  children,
}: {
  snaps: Snaps;
  ai: boolean;
  /** What to do with the list, right under it. Only there once something is on it. */
  children: ReactNode;
}) {
  const styles = useStyles();
  const { rows, pending, snap, nameLate, addTyped, change, remove, problem } = snaps;
  const count = rows.length + pending;
  // A tab stays there under the next one. Its camera does not.
  const open = useIsFocused();

  async function choose() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
    });
    if (!picked.canceled) picked.assets.forEach(snap);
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
      <SectionTitle>{count > 0 ? 'Add more things' : 'Add things'}</SectionTitle>
      {open ? <SnapCamera onSnap={snap} /> : <View style={styles.camera} />}
      <Button
        label="Choose photos from this phone"
        variant="secondary"
        onPress={() => void choose()}
      />
      <Button label="Type one without a photo" variant="secondary" onPress={addTyped} />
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
function SnapCamera({ onSnap }: { onSnap: (shot: Shot) => void }) {
  const styles = useStyles();
  const [permission, ask] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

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
      <View style={styles.camera}>
        <CameraView
          ref={camera}
          style={StyleSheet.absoluteFill}
          facing="back"
          onCameraReady={() => setReady(true)}
        />
      </View>
      <Button label="Take a photo" busy={busy || !ready} onPress={() => void take()} />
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
  camera: {
    height: 320,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: colors.ink,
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
