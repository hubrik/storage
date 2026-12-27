// Add things to a place of their own: a photo of each, one after another, and the names fill in.
import { count as counted, sharesLabel, thingsLeft } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { AiQuestion } from '@/components/ai-help';
import { BackScreen, goBack, SectionTitle } from '@/components/back-screen';
import { Choice } from '@/components/choice';
import { GetUnlimited } from '@/components/get-unlimited';
import { LineIcon } from '@/components/line-icon';
import { Body, Button, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { useOwnPlaces } from '@/lib/own-places';
import { useSession } from '@/lib/session';
import { useSnaps, type Row, type Shot } from '@/lib/snaps';
import { tapped } from '@/lib/tap';
import { useTeams } from '@/lib/teams';
import { themedStyles, useColors } from '@/lib/theme';

export default function AddThingsScreen() {
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  const own = useOwnPlaces();
  const ai = useSession().profile?.ai_allowed === true;
  const place = own.places.find((p) => p.id === id);
  const { rows, pending, problem, setProblem, snap, nameLate, addTyped, change, remove, save } =
    useSnaps(ai);
  const [saving, setSaving] = useState(false);
  const { mine } = useTeams();
  /** In a shared space: theirs, not the team's. */
  const [theirs, setTheirs] = useState(false);
  const count = rows.length + pending;
  const left = own.plan ? thingsLeft(own.plan) : null;

  async function choose() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
    });
    if (!picked.canceled) picked.assets.forEach(snap);
  }

  async function done() {
    if (!place) return;
    if (pending > 0 || rows.some((r) => r.naming && !r.title.trim()))
      return setProblem('Some names are still being found. Wait a moment, or type them.');
    if (rows.some((r) => !r.title.trim()))
      return setProblem('Give each thing a name, or take it off the list.');
    const adding = rows.filter((r) => !r.added).length;
    if (left !== null && adding > left)
      return setProblem(
        left === 0
          ? `The free plan has ${counted(own.plan?.free_things ?? 0, 'thing')}, and they are all used.`
          : `Only ${left} more ${left === 1 ? 'fits' : 'fit'} on the free plan. Take ${adding - left} off this list.`,
      );
    setSaving(true);
    const loose = !sharesLabel(place.kind);
    const ok = await save(place.id, place.kind === 'bin', place.shared && theirs);
    setSaving(false);
    if (!ok) return;
    // Things in no bin each need a label of their own.
    if (loose) router.replace('/places/needs-label');
    else if (from === 'add') router.replace({ pathname: '/places/[id]', params: { id: place.id } });
    else goBack();
  }

  return (
    <BackScreen
      title={place ? `Add to ${place.name}` : 'Add things'}
      detail={
        ai
          ? 'One photo of each thing. Keep going: the names fill in by themselves.'
          : 'One photo of each thing, and type its name.'
      }
      loading={own.loading}
      problem={own.problem}
      onReload={own.loading ? own.reload : undefined}
    >
      {left !== null && (
        <Body muted>
          {left === 0
            ? 'Your list is full. Take something off it to add more.'
            : `${counted(left, 'more thing')} can go on the list.`}
        </Body>
      )}
      {left === 0 && <GetUnlimited owner={own.owner} />}
      {place?.shared && (
        <View accessibilityRole="radiogroup" accessibilityLabel="Whose they are" style={{ gap: 8 }}>
          <SectionTitle>Whose are they?</SectionTitle>
          <Choice
            kind="radio"
            on={!theirs}
            label={own.team ?? mine.name ?? 'My team'}
            detail="They belong to all of you, like this space."
            onPress={() => setTheirs(false)}
          />
          <Choice
            kind="radio"
            on={theirs}
            label="Mine"
            detail="The team sees them in here. Only you can change or sell them."
            onPress={() => setTheirs(true)}
          />
        </View>
      )}
      <AiQuestion onAnswered={(yes) => yes && nameLate()} />
      <SnapCamera onSnap={snap} />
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
      {count > 0 && (
        <Button
          label={
            rows.some((r) => r.added)
              ? 'Send the photos again'
              : `Put ${count === 1 ? 'it' : `all ${count}`} in ${place?.name ?? 'here'}`
          }
          busy={saving}
          onPress={() => void done()}
        />
      )}
    </BackScreen>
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
