// The intake loop on one screen: scan a bin, add items (photo, size, confirm), scan the shelf.
// Opened from a bin that was looked up, it adds to that bin, which stays where it is, and goes back.
import {
  SIZE_LABELS,
  intakeReducer,
  newIntakeSession,
  sizesFor,
  type ContainerKind,
  type SizeCategory,
} from '@storage/core';
import { radii, touch } from '@storage/ui';
import { CameraView } from 'expo-camera';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useReducer, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, Field, Heading } from '@/components/primitives';
import { Confirm } from '@/components/confirm';
import { LabelThing } from '@/components/label-thing';
import { holderKind, placeTitle } from '@/components/place-picker';
import { Scanner } from '@/components/scanner';
import { SnapIntoBin } from '@/components/snap-into-bin';
import { SyncBanner } from '@/components/sync-banner';
import { checkLabel } from '@/lib/check-label';
import { useFeedback } from '@/lib/feedback';
import { keepPhoto } from '@/lib/photos';
import { useQueue } from '@/lib/queue';
import { themedStyles, useColors } from '@/lib/theme';

type Photo = { id: string; uri: string };
type NewItem = { size: SizeCategory; title: string; photo: Photo };

export default function IntakeSession() {
  const colors = useColors();
  const styles = useStyles();
  const { customerId, name, intoCode, intoName, intoKind } = useLocalSearchParams<{
    customerId: string;
    name?: string;
    intoCode?: string;
    intoName?: string;
    intoKind?: ContainerKind;
  }>();
  const [state, dispatch] = useReducer(intakeReducer, undefined, () =>
    intoCode && intoKind
      ? intakeReducer(newIntakeSession(), {
          type: 'container_scanned',
          code: intoCode,
          kind: intoKind,
          checked: true,
        })
      : newIntakeSession(),
  );
  const [containerName, setContainerName] = useState<string | undefined>(intoName);
  const [unknownCode, setUnknownCode] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string>();
  /** Chosen by the person. Until then, snapping needs a signal, because the names do. */
  const [byHand, setByHand] = useState<boolean>();
  /** Snapped, and not in the bin yet. */
  const [waiting, setWaiting] = useState(0);
  const [leaving, setLeaving] = useState(false);
  /** For a shelf: photographed, and waiting for its own label. */
  const [toLabel, setToLabel] = useState<NewItem>();
  /** Labels in the queue, which the server does not know about yet. */
  const [used, setUsed] = useState<string[]>([]);
  const queue = useQueue();
  const feedback = useFeedback();

  async function onContainer(code: string) {
    setChecking(true);
    setMessage(undefined);
    const label = await checkLabel(code);
    setChecking(false);
    if (label === null) {
      // No signal: staff say what it is; the server checks when the queue sends.
      feedback.ok();
      setUnknownCode(code);
      return;
    }
    const kind = holderKind(label);
    if (!kind) {
      feedback.error();
      setMessage(
        label.found
          ? `That is a ${label.target_type ?? 'blank'} label. Scan a bin, a shelf or a floor spot.`
          : 'Not a STOR.IST label.',
      );
      return;
    }
    feedback.ok();
    setContainerName(label.location_name ?? code);
    dispatch({ type: 'container_scanned', code, kind, checked: true });
  }

  function addItem({ size, title, photo }: NewItem, itemLabelCode?: string) {
    const { container } = state;
    if (!container) return;
    const itemId = Crypto.randomUUID();
    queue.add({
      kind: 'intake',
      itemId,
      containerCode: container.code,
      ownerId: customerId,
      size,
      title: title || undefined,
      itemLabelCode,
    });
    queue.add({ kind: 'photo', itemId, photoId: photo.id, uri: photo.uri });
    feedback.ok();
    dispatch({ type: 'item_added' });
  }

  function chooseKind(kind: ContainerKind) {
    if (!unknownCode) return;
    setContainerName(unknownCode);
    dispatch({ type: 'container_scanned', code: unknownCode, kind, checked: false });
    setUnknownCode(undefined);
  }

  async function onShelf(code: string) {
    if (!state.container) return;
    if (code === state.container.code) {
      // The bin's own label, caught again: easy to do, and the server would refuse it later.
      feedback.error();
      setMessage(`That is ${containerName ?? 'the bin'} again. Scan the shelf label.`);
      return;
    }
    setChecking(true);
    const label = await checkLabel(code);
    setChecking(false);
    if (label && (!label.found || label.target_type !== 'shelf')) {
      feedback.error();
      setMessage('That is not a shelf label. Scan the shelf this bin goes on.');
      return;
    }
    queue.add({ kind: 'move_bin', binCode: state.container.code, shelfCode: code });
    feedback.done();
    setMessage(
      `${containerName ?? 'Bin'} is on ${label?.location_name ?? 'the shelf'}. Scan the next bin.`,
    );
    dispatch({ type: 'shelf_scanned' });
  }

  const snapping =
    state.step === 'items' &&
    state.container?.kind === 'bin' &&
    !(byHand ?? !state.container.checked);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <View style={styles.page}>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.customer}>{name || 'Customer'}</Text>
            <Text style={styles.count}>
              {state.totalItems} {state.totalItems === 1 ? 'item' : 'items'}
              {intoCode ? ' added' : ` · ${state.containers} done`}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (snapping && waiting > 0) setLeaving(true);
              else router.back();
            }}
            style={styles.finish}
          >
            <Text style={styles.finishText}>Finish</Text>
          </Pressable>
        </View>
        <SyncBanner />
        {leaving && (
          <Confirm
            question={`${waiting} ${waiting === 1 ? 'thing is' : 'things are'} not in the bin yet.`}
            detail="Leaving now loses the photos."
            yes="Leave without them"
            no="Go back"
            onYes={() => router.back()}
            onNo={() => setLeaving(false)}
          />
        )}

        {state.step === 'container' && !unknownCode && (
          <>
            <Scanner
              prompt="Scan a bin, shelf or spot"
              onScan={(c) => void onContainer(c)}
              paused={checking}
            />
            {message && <Body>{message}</Body>}
          </>
        )}

        {state.step === 'container' && unknownCode && (
          <View style={{ gap: 14 }}>
            <Heading>No signal</Heading>
            <Body>Label {unknownCode} saved. Is it a bin, a shelf or a floor spot?</Body>
            <Button label="A bin" variant="go" onPress={() => chooseKind('bin')} />
            <Button label="A shelf" onPress={() => chooseKind('shelf')} />
            <Button label="A floor spot (oversized)" onPress={() => chooseKind('spot')} />
            <Button
              label="Scan again"
              variant="secondary"
              onPress={() => setUnknownCode(undefined)}
            />
          </View>
        )}

        {snapping && state.container && (
          <SnapIntoBin
            key={state.container.code}
            containerName={containerName ?? state.container.code}
            containerCode={state.container.code}
            ownerId={customerId}
            count={state.itemsInContainer}
            onAdded={(n) => {
              for (let i = 0; i < n; i++) dispatch({ type: 'item_added' });
            }}
            onWaiting={setWaiting}
            onByHand={() => setByHand(true)}
            doneLabel={intoCode ? 'Done' : undefined}
            onDone={() => {
              if (intoCode) return router.back();
              setMessage(undefined);
              dispatch({ type: 'container_done' });
            }}
          />
        )}

        {toLabel && state.container && (
          <ScrollView contentContainerStyle={{ gap: 14 }} keyboardShouldPersistTaps="handled">
            <LabelThing
              title={toLabel.title || 'it'}
              place={`shelf ${containerName ?? state.container.code}`}
              used={[state.container.code, ...used]}
              onLabel={(code) => {
                addItem(toLabel, code);
                setUsed([...used, code]);
                setToLabel(undefined);
              }}
              onBack={() => setToLabel(undefined)}
            />
          </ScrollView>
        )}

        {state.step === 'items' && !snapping && !toLabel && state.container && (
          <ItemStep
            containerName={containerName ?? state.container.code}
            kind={state.container.kind}
            count={state.itemsInContainer}
            onSnap={state.container.kind === 'bin' ? () => setByHand(false) : undefined}
            onAdd={(item) => {
              if (state.container?.kind === 'shelf') setToLabel(item);
              else addItem(item);
            }}
            doneLabel={intoCode ? 'Done' : undefined}
            onDone={() => {
              if (intoCode) return router.back();
              setMessage(undefined);
              if (state.container?.kind !== 'bin' && state.itemsInContainer > 0) feedback.done();
              dispatch({ type: 'container_done' });
            }}
          />
        )}

        {state.step === 'shelf' && (
          <>
            <Scanner
              prompt={`Scan the shelf for ${containerName}`}
              onScan={(c) => void onShelf(c)}
              paused={checking}
            />
            {message && <ErrorText>{message}</ErrorText>}
            <Button
              label="Add one more item"
              variant="secondary"
              onPress={() => dispatch({ type: 'cancel_container' })}
            />
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

function ItemStep({
  containerName,
  kind,
  count,
  onAdd,
  onSnap,
  doneLabel,
  onDone,
}: {
  containerName: string;
  kind: ContainerKind;
  count: number;
  onAdd: (item: NewItem) => void;
  /** Bins only. */
  onSnap?: () => void;
  /** When there is no shelf to scan next. */
  doneLabel?: string;
  onDone: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const camera = useRef<CameraView>(null);
  const [photo, setPhoto] = useState<Photo>();
  const [size, setSize] = useState<SizeCategory>();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();

  async function takePhoto() {
    if (!camera.current || !ready) return;
    setBusy(true);
    setError(undefined);
    try {
      const shot = await camera.current.takePictureAsync({ quality: 0.8 });
      const id = Crypto.randomUUID();
      const uri = await keepPhoto(shot.uri, id, shot.width, shot.height);
      setPhoto({ id, uri });
    } catch (e) {
      if (__DEV__) console.warn('photo failed', e);
      setError('The photo did not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function add() {
    if (!photo || !size) return;
    onAdd({ size, title: title.trim(), photo });
    setReady(false);
    setPhoto(undefined);
    setSize(undefined);
    setTitle('');
  }

  return (
    <ScrollView
      contentContainerStyle={{ gap: 14 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Text style={styles.container}>
        {placeTitle({ kind, name: containerName })} · {count}{' '}
        {doneLabel ? 'added' : kind === 'shelf' ? 'on it' : 'in it'}
      </Text>
      <View style={styles.cameraBox}>
        {photo ? (
          <Image source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <CameraView
            ref={camera}
            style={StyleSheet.absoluteFill}
            facing="back"
            onCameraReady={() => setReady(true)}
          />
        )}
      </View>
      {photo ? (
        <Button
          label="Retake photo"
          variant="secondary"
          onPress={() => {
            setReady(false);
            setPhoto(undefined);
          }}
        />
      ) : (
        <Button
          label={ready ? 'Take photo' : 'Camera starting…'}
          busy={busy}
          onPress={() => void takePhoto()}
        />
      )}
      {error && <ErrorText>{error}</ErrorText>}
      <View style={styles.sizes} accessibilityRole="radiogroup">
        {sizesFor(kind).map((s) => (
          <Pressable
            key={s}
            accessibilityRole="radio"
            accessibilityState={{ selected: size === s }}
            onPress={() => setSize(s)}
            style={[styles.size, size === s && styles.sizeOn]}
          >
            <Text style={[styles.sizeText, size === s && { color: colors.white }]}>
              {SIZE_LABELS[s]}
            </Text>
          </Pressable>
        ))}
      </View>
      <Field
        label="What is it? (optional)"
        value={title}
        onChangeText={setTitle}
        returnKeyType="done"
      />
      <Button
        label={photo && size ? 'Add item' : 'Photo and size first'}
        variant="go"
        onPress={add}
      />
      {onSnap && !photo && (
        <Button label="Snap each thing instead" variant="secondary" onPress={onSnap} />
      )}
      <Button
        label={
          doneLabel ??
          (count === 0
            ? 'Wrong bin? Scan again'
            : kind === 'bin'
              ? `Done with ${containerName}: scan shelf`
              : `Done with ${containerName}`)
        }
        variant="secondary"
        onPress={onDone}
      />
    </ScrollView>
  );
}

const useStyles = themedStyles((colors) => ({
  page: { flex: 1, padding: 16, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  customer: { fontSize: 22, fontWeight: '700', color: colors.ink },
  count: { fontSize: 16, color: colors.muted },
  finish: {
    minHeight: touch.staff,
    minWidth: 96,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  finishText: { fontSize: 17, fontWeight: '700', color: colors.ink },
  container: { fontSize: 20, fontWeight: '700', color: colors.ink },
  cameraBox: {
    height: 300,
    borderRadius: radii.lg,
    overflow: 'hidden',
    backgroundColor: colors.ink,
  },
  sizes: { flexDirection: 'row', gap: 10 },
  size: {
    flex: 1,
    minHeight: touch.staff,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    borderWidth: 2,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  sizeOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  sizeText: { fontSize: 18, fontWeight: '700', color: colors.ink },
}));
