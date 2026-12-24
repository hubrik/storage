// Everything at once: one photo, or one of each thing. Then check the list, pack it, scan the bin.
import { colors, radii } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PhotoListRow } from '@/components/photo-list-row';
import { PhotoStep } from '@/components/photo-step';
import { Body, Button, ErrorText, Field, Heading } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { useFeedback } from '@/lib/feedback';
import { usePhotoList, type Shot } from '@/lib/photo-list';
import { useStops, type Stop } from '@/lib/stops';

const things = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`;

export default function PhotographItAll() {
  const { pickupId, itemId } = useLocalSearchParams<{ pickupId: string; itemId?: string }>();
  const { stops } = useStops();
  const stop = stops.find((s) => s.id === pickupId);
  // To start from the booking, the booking has to be here first.
  if (itemId && !stop) return <SafeAreaView style={{ flex: 1 }} />;
  return <PackBins key={itemId} pickupId={pickupId} stop={stop} only={itemId} />;
}

function PackBins({ pickupId, stop, only }: { pickupId: string; stop?: Stop; only?: string }) {
  const list = usePhotoList(stop, only);
  const [step, setStep] = useState<'photo' | 'each' | 'check' | 'bin'>(only ? 'check' : 'photo');
  /** How the last photos were taken, to go on the same way. */
  const [camera, setCamera] = useState<'photo' | 'each'>('photo');
  const [packed, setPacked] = useState<string>();
  const [missed, setMissed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  // One id for this bin however often it is scanned, so a second try never loads it twice.
  const [loadId, setLoadId] = useState(() => Crypto.randomUUID());
  const feedback = useFeedback();

  const unnamed = list.rows.filter((r) => r.naming && !r.title.trim()).length;
  const last = list.rows.at(-1)?.picture;

  async function readPhoto(shot: Shot) {
    setStep('check');
    await list.read(shot);
    feedback.done();
  }

  async function choose() {
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'] });
    const photo = picked.canceled ? undefined : picked.assets[0];
    if (photo) await readPhoto(photo);
  }

  function openCamera(way: 'photo' | 'each') {
    setCamera(way);
    setStep(way);
  }

  function snap(shot: Shot) {
    feedback.ok();
    list.snap(shot);
  }

  async function chooseEach() {
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
    });
    if (!picked.canceled) picked.assets.forEach(list.snap);
  }

  function addMissed() {
    if (!missed.trim()) return;
    list.add(missed);
    setMissed('');
  }

  async function onBin(binCode: string) {
    const count = list.bin.length;
    const left = list.rows.length - count;
    setBusy(true);
    setError(undefined);
    const refused = await list.load({
      kind: 'load_bin',
      loadId,
      pickupId,
      binCode,
      things: list.bin.map((r) => ({
        id: r.id,
        title: r.title.trim(),
        size: r.size,
        brand: r.brand,
        model: r.model,
      })),
    });
    setBusy(false);
    if (refused) {
      feedback.error();
      setError(refused);
      return;
    }
    feedback.done();
    if (left === 0) {
      router.back();
      return;
    }
    // Something is still on the list: it may go in the next bin.
    setLoadId(Crypto.randomUUID());
    setPacked(`Packed ${things(count)}.`);
    setStep('check');
  }

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={{ padding: 20, gap: 14, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        {step === 'photo' && (
          <>
            <Heading>Photograph it all</Heading>
            <Body>Lay everything out so nothing is hidden, then get it all in one photo.</Body>
            <PhotoStep label="Take photo" many={readPhoto} />
            <Button
              label="Snap each thing instead"
              variant="secondary"
              onPress={() => openCamera('each')}
            />
            <Button
              label="Choose a photo from this phone"
              variant="secondary"
              onPress={() => void choose()}
            />
            {list.rows.length > 0 ? (
              <Button
                label="Back to the list"
                variant="secondary"
                onPress={() => setStep('check')}
              />
            ) : (
              <Button
                label="Type the list instead"
                variant="secondary"
                onPress={() => {
                  list.typeInstead();
                  setStep('check');
                }}
              />
            )}
          </>
        )}

        {step === 'each' && (
          <>
            <Heading>Snap each thing</Heading>
            <Body>One photo for each thing. Keep going: the names fill in by themselves.</Body>
            <PhotoStep label="Snap" each={snap} />
            {list.problem && <ErrorText>{list.problem}</ErrorText>}
            {list.snapped > 0 && (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  {last && (
                    <Image
                      source={{ uri: last.uri }}
                      style={{ width: 64, height: 64, borderRadius: radii.sm }}
                      contentFit="cover"
                      accessibilityLabel="The last photo"
                    />
                  )}
                  <Text style={{ flex: 1, fontSize: 20, fontWeight: '700', color: colors.ink }}>
                    {`${things(list.snapped)} snapped`}
                  </Text>
                </View>
                <Button label="Check the list" onPress={() => setStep('check')} />
                <Button
                  label="Take back the last one"
                  variant="secondary"
                  onPress={list.undoSnap}
                />
              </>
            )}
            {list.snapped === 0 && list.rows.length > 0 && (
              <Button
                label="Back to the list"
                variant="secondary"
                onPress={() => setStep('check')}
              />
            )}
            <Button
              label="Choose photos from this phone"
              variant="secondary"
              onPress={() => void chooseEach()}
            />
            <Button
              label="One photo of everything instead"
              variant="secondary"
              onPress={() => openCamera('photo')}
            />
          </>
        )}

        {step === 'check' && list.reading && (
          <>
            <Heading>Making the list…</Heading>
            <ActivityIndicator size="large" color={colors.green} />
            <Body>This can take a minute. You can start packing.</Body>
            <Button
              label="Type the list instead"
              variant="secondary"
              onPress={() => list.typeInstead()}
            />
          </>
        )}

        {step === 'check' && !list.reading && (
          <>
            <Heading>{packed ? 'What is left' : 'Check the list'}</Heading>
            {packed && (
              <Body>{`${packed} Tick what goes in the next bin, or tap Done if the rest stays.`}</Body>
            )}
            {list.problem && <ErrorText>{list.problem}</ErrorText>}
            {!packed && (
              <Body>
                Tick what goes in the first bin. Tap a name to fix it. After you pack it, you can
                put the rest in another bin.
              </Body>
            )}
            {unnamed > 0 && <Body>{`Finding names for ${things(unnamed)}…`}</Body>}
            {list.rows.length > 1 && (
              <Button
                label={list.rows.every((r) => r.taking) ? 'Untick all' : 'Tick all'}
                variant="secondary"
                onPress={() => list.tickAll(!list.rows.every((r) => r.taking))}
              />
            )}
            {list.rows.map((row) => (
              <PhotoListRow
                key={row.id}
                row={row}
                onChange={(to) => list.change(row.id, to)}
                onNameAgain={() => list.nameAgain(row.id)}
                onLabel={() =>
                  router.push({
                    pathname: '/pickups/label',
                    params: {
                      pickupId,
                      itemId: row.id,
                      title: row.title.trim(),
                      size: row.size,
                      ...(row.brand ? { brand: row.brand } : {}),
                      ...(row.model ? { model: row.model } : {}),
                      ...(stop?.things.some((t) => t.id === row.id) ? {} : { isNew: '1' }),
                    },
                  })
                }
              />
            ))}
            <Field
              label="Something missing? Type it"
              value={missed}
              onChangeText={setMissed}
              onSubmitEditing={addMissed}
              maxLength={120}
              returnKeyType="done"
            />
            {missed.trim() !== '' && <Button label="Add it" onPress={addMissed} />}
            <Button
              label={camera === 'each' ? 'Snap more things' : 'Take another photo'}
              variant="secondary"
              onPress={() => setStep(camera)}
            />
            <Button
              label={
                list.bin.length > 0
                  ? `Pack ${things(list.bin.length)} in a bin`
                  : unnamed > 0
                    ? 'Finding names…'
                    : 'Tick what goes in the bin'
              }
              variant="go"
              onPress={() => {
                if (list.bin.length > 0) setStep('bin');
              }}
            />
          </>
        )}

        {step === 'bin' && (
          <>
            <Heading>{`Pack ${things(list.bin.length)}`}</Heading>
            <Body>
              Put them all in one bin, then scan the bin&apos;s label. It can be a bin that already
              has this customer&apos;s things in it. New bin? Stick a blank label on it and scan
              that.
            </Body>
            {error && <ErrorText>{error}</ErrorText>}
            {busy ? (
              <View style={{ gap: 10, alignItems: 'center', padding: 30 }}>
                <ActivityIndicator size="large" color={colors.green} />
                <Text style={{ fontSize: 17, color: colors.ink }}>Saving…</Text>
              </View>
            ) : (
              <Scanner prompt="Scan the bin" onScan={(code) => void onBin(code)} />
            )}
            <Button label="Back to the list" variant="secondary" onPress={() => setStep('check')} />
          </>
        )}

        <Button
          label={packed ? 'Done' : 'Cancel'}
          variant="secondary"
          onPress={() => router.back()}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
