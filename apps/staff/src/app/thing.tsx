// One thing in storage: what it is, whose it is, moving it, and taking it out for good.
import {
  getOwnerUnpaid,
  getStoredThing,
  moveItem,
  photoUrls,
  takeOutOfStorage,
  thingPhoto,
} from '@storage/api';
import {
  CUSTOMER_STATUS_LABELS,
  formatCents,
  makeText,
  TEAM_PLACE,
  teamLabelWord,
  type ItemStatus,
} from '@storage/core';
import { radii } from '@storage/ui';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Confirm } from '@/components/confirm';
import { Body, Button, ErrorText, Heading, Screen, Subheading } from '@/components/primitives';
import { holderKind, placeName } from '@/components/place-picker';
import { Scanner } from '@/components/scanner';
import { checkLabel } from '@/lib/check-label';
import { useFeedback } from '@/lib/feedback';
import { useLoad } from '@/lib/load';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

type Step = 'look' | 'where' | 'move' | 'label' | 'home' | 'mistake';

/** Why a thing cannot be taken out here, and what to do instead. */
const ELSEWHERE: Partial<Record<ItemStatus, string>> = {
  expected: 'It has not been picked up yet.',
  in_transit: 'It is not stored yet. Use Receive a pickup.',
  sold: 'It is sold. Use the pick list to pull it for its buyer.',
  ready: 'It is waiting to be collected. Use Hand over.',
  handed_over: 'Its buyer has it.',
  returned: 'It is back with its owner.',
};

export default function Thing() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const thing = await getStoredThing(supabase, id);
      const path = thing && thingPhoto(thing)?.storage_path;
      const urls = path ? await photoUrls(supabase, [path]).catch(() => undefined) : undefined;
      return { thing, path, photo: path ? urls?.[path] : undefined };
    }, [id]),
  );
  const [step, setStep] = useState<Step>('look');
  /** The shelf or spot it goes on, while its new label is scanned. */
  const [spot, setSpot] = useState<{ id: string; name: string }>();
  const [unpaid, setUnpaid] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const feedback = useFeedback();

  const go = (to: Step) => {
    setProblem(undefined);
    setStep(to);
  };

  /** Needs a signal, so nothing is half done. Goes back to the list when it worked. */
  async function run(change: () => Promise<unknown>, leave = true) {
    setBusy(true);
    setProblem(undefined);
    try {
      await change();
      if (!leave) return;
      feedback.done();
      router.back();
    } catch (e) {
      feedback.error();
      setProblem(plainError(e, 'No signal. Try again in a moment.'));
    } finally {
      setBusy(false);
    }
  }

  if (!data?.thing)
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <Screen>
          {error ? (
            <>
              <ErrorText>{error}</ErrorText>
              <Button label="Try again" onPress={reload} />
            </>
          ) : data ? (
            <Body>This thing is not here any more.</Body>
          ) : (
            <ActivityIndicator color={colors.green} />
          )}
          <Button label="Back" variant="secondary" onPress={() => router.back()} />
        </Screen>
      </SafeAreaView>
    );

  const { thing, photo, path } = data;
  const title = thing.title ?? 'Unnamed thing';
  const make = makeText({ brand: thing.brand ?? undefined, model: thing.model ?? undefined });
  const owner = thing.owner.full_name ?? thing.owner.email ?? 'its owner';
  const place = thing.location;
  const placeText = place && `${teamLabelWord(place.kind)} ${place.name}`;

  /** On a shelf or spot a thing needs its own label, unless it has one. In a bin it shares the bin's. */
  async function onPlace(code: string) {
    let needsLabel = false;
    await run(async () => {
      const label = await checkLabel(code, 6000);
      if (!label) throw new Error('No signal. Try again in a moment.');
      const { target_id: to, retired } = label;
      const kind = holderKind(label);
      if (!kind || !to || retired)
        throw new Error('That is not a bin, locker or spot label. Scan the place it goes.');
      if (to === place?.id) throw new Error(`That is the ${TEAM_PLACE[kind]} it is in already.`);
      if (kind !== 'bin' && !thing.label) {
        needsLabel = true;
        setSpot({ id: to, name: placeName({ kind, name: label.location_name ?? code }) });
        go('label');
        return;
      }
      await moveItem(supabase, thing.id, to);
      feedback.done();
      router.back();
    }, false);
    if (needsLabel) feedback.ok();
  }

  if (step === 'move')
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <Screen>
          <Heading>{`Move ${title}`}</Heading>
          <Body>Put it in its new bin, or in its locker or spot, then scan that label.</Body>
          {problem && <ErrorText>{problem}</ErrorText>}
          <Scanner
            key="place"
            prompt="Scan where it goes"
            paused={busy}
            onScan={(c) => void onPlace(c)}
          />
          <Button label="Back" variant="secondary" onPress={() => go('look')} />
        </Screen>
      </SafeAreaView>
    );

  if (step === 'label' && spot)
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <Screen>
          <Heading>{`Label ${title}`}</Heading>
          <Body>{`In ${spot.name} it needs its own label. Stick a new one on it, then scan it.`}</Body>
          {problem && <ErrorText>{problem}</ErrorText>}
          <Scanner
            key="label"
            prompt="Scan its new label"
            paused={busy}
            onScan={(c) => void run(() => moveItem(supabase, thing.id, spot.id, c))}
          />
          <Button label="Back" variant="secondary" onPress={() => go('move')} />
        </Screen>
      </SafeAreaView>
    );

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14 }}>
        <Heading>{title}</Heading>
        {photo && (
          <Image
            source={{ uri: photo, cacheKey: path ?? undefined }}
            accessibilityLabel={`Photo of ${title}`}
            contentFit="contain"
            style={{
              width: '100%',
              height: step === 'look' ? 260 : 140,
              borderRadius: radii.lg,
              backgroundColor: colors.soldTint,
            }}
          />
        )}
        {step === 'look' && (
          <>
            {make !== '' && <Body>{make}</Body>}
            <Body>{CUSTOMER_STATUS_LABELS[thing.status]}</Body>
            <Body>{`Belongs to ${owner}`}</Body>
            {place && <Body>{`In ${placeText}`}</Body>}
            {thing.label && <Body>{`Its own label is ${thing.label.code}`}</Body>}
            {ELSEWHERE[thing.status] ? (
              <Body muted>{ELSEWHERE[thing.status]}</Body>
            ) : (
              <>
                {place && <Button label="Move it" onPress={() => go('move')} />}
                <Button
                  label="Take it out of storage"
                  variant="secondary"
                  onPress={() => go('where')}
                />
              </>
            )}
          </>
        )}
        {problem && <ErrorText>{problem}</ErrorText>}
        {step === 'where' && (
          <>
            <Subheading>Where is it going?</Subheading>
            {thing.status === 'for_sale' ? (
              <Body muted>
                It is for sale. Its owner has to take it off sale in the app before it can go home.
              </Body>
            ) : (
              <>
                <Button
                  label="Home with its owner"
                  busy={busy}
                  onPress={() =>
                    void run(async () => {
                      setUnpaid(await getOwnerUnpaid(supabase, thing.id));
                      go('home');
                    }, false)
                  }
                />
                <Button
                  label="Nowhere: it was listed by mistake"
                  variant="secondary"
                  onPress={() => go('mistake')}
                />
              </>
            )}
          </>
        )}
        {step === 'home' && (
          <Confirm
            question={`Is ${title} going home with ${owner} now?`}
            detail={
              unpaid > 0
                ? `They owe ${formatCents(unpaid)} on past bills. Check with an admin before you hand it over.`
                : 'It leaves storage, and shows as returned in their app.'
            }
            yes="Yes, they have it"
            no="Not now"
            busy={busy}
            onYes={() => void run(() => takeOutOfStorage(supabase, thing.id, false))}
            onNo={() => go('where')}
          />
        )}
        {step === 'mistake' && (
          <Confirm
            question={`Take ${title} off the list?`}
            detail={`It goes from ${owner}'s things in the app. If it had its own intake fee, they get that back.`}
            yes="Take it off the list"
            no="Keep it"
            busy={busy}
            onYes={() => void run(() => takeOutOfStorage(supabase, thing.id, true))}
            onNo={() => go('where')}
          />
        )}
        <Button
          label="Back"
          variant="secondary"
          onPress={() => (step === 'look' ? router.back() : go('look'))}
        />
      </ScrollView>
    </SafeAreaView>
  );
}
