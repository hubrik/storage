// Photos first: snap things or choose photos from the phone, check the names, then say where they go.
import { colors } from '@storage/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Confirm } from '@/components/confirm';
import { CustomerPicker } from '@/components/customer-picker';
import { NewCustomerForm } from '@/components/new-customer-form';
import { PhotoListRow } from '@/components/photo-list-row';
import { PlacePicker, placeName, type ChosenPlace } from '@/components/place-picker';
import { Body, Button, ErrorText, Heading } from '@/components/primitives';
import { SnapEach } from '@/components/snap-each';
import { SyncBanner } from '@/components/sync-banner';
import { useBinList } from '@/lib/bin-list';
import { useFeedback } from '@/lib/feedback';

const things = (n: number) => `${n} ${n === 1 ? 'thing' : 'things'}`;

type Step = 'photos' | 'check' | 'place' | 'owner' | 'new-owner' | 'confirm';

export default function AddThings() {
  const list = useBinList();
  const [step, setStep] = useState<Step>('photos');
  const [place, setPlace] = useState<ChosenPlace>();
  const [added, setAdded] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  const feedback = useFeedback();

  const named = list.bin.length + list.own.length;
  const unnamed = list.rows.filter((r) => r.naming && !r.title.trim()).length;
  const waiting = Math.max(list.snapped, list.rows.filter((r) => r.taking).length);

  function setOwner(owner: NonNullable<ChosenPlace['owner']>) {
    if (!place) return;
    setPlace({ ...place, owner });
    setStep('confirm');
  }

  function add(into: ChosenPlace, ownerId: string) {
    const count = list.addAll({ code: into.code, kind: into.kind, ownerId });
    const left = list.rows.length - count;
    feedback.done();
    setAdded(`${things(count)} added to ${placeName(into)}.`);
    setPlace(undefined);
    setStep(left > 0 ? 'check' : 'photos');
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView
        key={step}
        contentContainerStyle={{ padding: 20, gap: 14 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <SyncBanner />
        {added && (step === 'photos' || step === 'check') && (
          <Text
            accessibilityRole="alert"
            style={{ fontSize: 18, fontWeight: '700', color: colors.green }}
          >
            {added}
          </Text>
        )}

        {step === 'photos' && (
          <>
            <SnapEach list={list} onCheck={() => setStep('check')} />
            {leaving ? (
              <Confirm
                question={`${things(waiting)} not in storage yet.`}
                detail="Leaving now loses the photos."
                yes="Leave without them"
                no="Go back"
                onYes={() => router.back()}
                onNo={() => setLeaving(false)}
              />
            ) : (
              <Button
                label="Home"
                variant="secondary"
                onPress={() => (waiting > 0 ? setLeaving(true) : router.back())}
              />
            )}
          </>
        )}

        {step === 'check' && (
          <>
            <Heading>Check the list</Heading>
            <Body>Tap a name to fix it. Untick what is not going in.</Body>
            {list.problem && <ErrorText>{list.problem}</ErrorText>}
            {unnamed > 0 && <Body>{`Finding names for ${things(unnamed)}…`}</Body>}
            {list.rows.map((row) => (
              <PhotoListRow
                key={row.id}
                row={row}
                spotNext
                onChange={(to) => list.change(row.id, to)}
                onNameAgain={() => list.nameAgain(row.id)}
              />
            ))}
            {named > 0 && (
              <Button
                label={`Choose where ${things(named)} ${named === 1 ? 'goes' : 'go'}`}
                variant="go"
                onPress={() => setStep('place')}
              />
            )}
            <Button label="More photos" variant="secondary" onPress={() => setStep('photos')} />
          </>
        )}

        {step === 'place' && (
          <>
            <PlacePicker
              onPlace={(chosen) => {
                setPlace(chosen);
                setStep(chosen.owner ? 'confirm' : 'owner');
              }}
            />
            <Button label="Back to the list" variant="secondary" onPress={() => setStep('check')} />
          </>
        )}

        {step === 'owner' && place && (
          <>
            <Body>{`Nothing is in ${placeName(place)} yet, so it needs a customer.`}</Body>
            <CustomerPicker onPick={setOwner} onNew={() => setStep('new-owner')} />
            <Button label="Another place" variant="secondary" onPress={() => setStep('place')} />
          </>
        )}

        {step === 'new-owner' && (
          <NewCustomerForm
            saveLabel="Add this customer"
            onSaved={setOwner}
            onBack={() => setStep('owner')}
          />
        )}

        {step === 'confirm' && place?.owner && (
          <ConfirmPlace
            place={place}
            ownerName={place.owner.full_name ?? place.owner.email ?? 'a customer with no name'}
            fits={place.kind === 'bin' ? list.bin.length : named}
            tooBig={place.kind === 'bin' ? list.own.length : 0}
            onAdd={() => add(place, place.owner!.id)}
            onOther={() => setStep('place')}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** Whose bin it is comes from the bin, so show it before anything is billed to that person. */
function ConfirmPlace({
  place,
  ownerName,
  fits,
  tooBig,
  onAdd,
  onOther,
}: {
  place: ChosenPlace;
  ownerName: string;
  fits: number;
  tooBig: number;
  onAdd: () => void;
  onOther: () => void;
}) {
  return (
    <>
      <Heading>{place.kind === 'bin' ? `Bin ${place.name}` : `Spot ${place.name}`}</Heading>
      <Body>{`For ${ownerName}.`}</Body>
      {tooBig > 0 && (
        <Body>
          {`${things(tooBig)} ${tooBig === 1 ? 'is' : 'are'} too big for a bin and ${tooBig === 1 ? 'stays' : 'stay'} on the list. Choose a floor spot next.`}
        </Body>
      )}
      {fits > 0 && (
        <Button label={`Add ${things(fits)} to ${placeName(place)}`} variant="go" onPress={onAdd} />
      )}
      <Button label="Another place" variant="secondary" onPress={onOther} />
    </>
  );
}
