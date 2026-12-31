// Take in one thing after another: where it goes, a photo, what it is.
import { hostTakeIn } from '@storage/api';
import { radii } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image } from 'react-native';
import { HostScreen } from '@/components/host-screen';
import { HostTarget, type Target } from '@/components/host-target';
import { PhotoStep, type KeptPhoto } from '@/components/photo-step';
import { Body, Button, ErrorText, Field, Outcome } from '@/components/primitives';
import { useFeedback } from '@/lib/feedback';
import { useHostStay } from '@/lib/host';
import { forgetPhoto, readPhoto } from '@/lib/photos';
import { refusal } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';

export default function TakeInScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { found, error: unread, reload } = useHostStay(id);
  const feedback = useFeedback();
  const [target, setTarget] = useState<Target>();
  const [photo, setPhoto] = useState<KeptPhoto>();
  const [title, setTitle] = useState('');
  // The same for every try, so that sending it again never makes a second one.
  const [itemId, setItemId] = useState(() => Crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [last, setLast] = useState<{ title: string; target: Target }>();

  async function save() {
    if (!target || !photo) return;
    setBusy(true);
    setError(undefined);
    try {
      await hostTakeIn(supabase, {
        stayId: id,
        itemId,
        title: title.trim(),
        binId: target.binId,
        code: target.code,
        photo: { id: photo.id, jpeg: await readPhoto(photo.uri) },
      });
      forgetPhoto(photo.uri);
      feedback.done();
      setLast({ title: title.trim(), target });
      setTarget(undefined);
      setPhoto(undefined);
      setTitle('');
      setItemId(Crypto.randomUUID());
      reload();
    } catch (e) {
      feedback.error();
      setError(refusal(e));
    } finally {
      setBusy(false);
    }
  }

  const stay = found?.stay;
  const step = last ? 'saved' : !target ? 'where' : !photo ? 'photo' : 'name';
  const heading = {
    saved: 'It is in',
    where: 'Where does it go?',
    photo: 'Take a photo',
    name: 'What is it?',
  }[step];

  function back() {
    setError(undefined);
    if (step === 'name') {
      if (photo) forgetPhoto(photo.uri);
      setPhoto(undefined);
    } else if (step === 'photo') setTarget(undefined);
    else router.back();
  }

  return (
    <HostScreen
      title={heading}
      loading={found === undefined}
      error={unread}
      onReload={reload}
      back={step === 'saved' ? 'Done' : 'Back'}
      onBack={back}
    >
      {!stay ? (
        <Body>They no longer store here.</Body>
      ) : stay.cannot_take_in ? (
        <Body>{`${stay.cannot_take_in}.`}</Body>
      ) : last ? (
        <>
          <Outcome
            ok
            text={`${last.title} is ${last.target.binId ? 'in ' : ''}${last.target.name}.`}
          />
          {last.target.binId && (
            <Button
              label="Next thing in the same bin"
              variant="go"
              onPress={() => {
                setTarget(last.target);
                setLast(undefined);
              }}
            />
          )}
          <Button
            label={last.target.binId ? 'Next thing somewhere else' : 'Next thing'}
            onPress={() => setLast(undefined)}
          />
        </>
      ) : !target ? (
        <HostTarget stay={stay} onTarget={setTarget} onAdded={reload} />
      ) : !photo ? (
        <>
          <Body>Get all of it in the photo. Show scratches and marks.</Body>
          <PhotoStep label="Take the photo" onPhoto={setPhoto} />
        </>
      ) : (
        <>
          <Image
            source={{ uri: photo.uri }}
            accessibilityLabel="The photo you took"
            resizeMode="contain"
            style={{ height: 220, borderRadius: radii.md }}
          />
          <Field
            label="Name"
            placeholder="Blue camping tent"
            value={title}
            onChangeText={setTitle}
            maxLength={200}
            autoFocus
          />
          {error && <ErrorText>{error}</ErrorText>}
          {error && target.code && (
            <Button
              label="Scan another label"
              onPress={() => {
                setError(undefined);
                setTarget(undefined);
              }}
            />
          )}
          <Button
            label="Save"
            variant="go"
            busy={busy}
            onPress={() => (title.trim() ? void save() : setError('Say what it is.'))}
          />
        </>
      )}
    </HostScreen>
  );
}
