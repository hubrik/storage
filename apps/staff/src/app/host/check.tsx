// A surprise check: for each closed bin we name, a new photo with the code of this check on paper,
// and the number on its seal.
import { addHostPhoto, answerHostCheck } from '@storage/api';
import { sealNumber, stop, visitWhen } from '@storage/core';
import { radii } from '@storage/ui';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image } from 'react-native';
import { HostRow, HostScreen } from '@/components/host-screen';
import { PhotoStep, type KeptPhoto } from '@/components/photo-step';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { useFeedback } from '@/lib/feedback';
import { useHostWork } from '@/lib/host';
import { forgetPhoto, readPhoto } from '@/lib/photos';
import { refusal } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function CheckScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useHostWork();
  const me = useSession().session?.user.id;
  const feedback = useFeedback();
  const [binId, setBinId] = useState<string>();
  const [photo, setPhoto] = useState<KeptPhoto>();
  const [seal, setSeal] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean }>();
  const place = data?.find((p) => p.checks.some((c) => c.id === id));
  const check = place?.checks.find((c) => c.id === id);
  const bin = check?.bins.find((b) => b.id === binId);

  async function send() {
    if (!photo || !bin || !me) return;
    if (!sealNumber(seal)) return setResult({ text: 'Type the number that is on the seal.' });
    setBusy(true);
    setResult(undefined);
    try {
      const path = await addHostPhoto(supabase, {
        userId: me,
        id: photo.id,
        jpeg: await readPhoto(photo.uri),
      });
      await answerHostCheck(supabase, { checkId: id, binId: bin.id, seal, photo: path });
      forgetPhoto(photo.uri);
      feedback.done();
      setResult({ text: `${bin.name} is done.`, ok: true });
      setBinId(undefined);
      setPhoto(undefined);
      setSeal('');
      reload();
    } catch (e) {
      feedback.error();
      setResult({ text: refusal(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <HostScreen
      title={bin ? bin.name : 'Surprise check'}
      loading={!data}
      error={error}
      onReload={reload}
      back={bin ? 'Another bin' : 'Back'}
      onBack={
        bin
          ? () => {
              setBinId(undefined);
              setPhoto(undefined);
              setSeal('');
            }
          : undefined
      }
    >
      {result && <Outcome text={result.text} ok={result.ok} />}
      {!check || !place ? (
        <Body>Everything is done. We look at your photos and tell you.</Body>
      ) : !bin ? (
        <>
          {check.practice && <Body muted>This is a practice.</Body>}
          <Body>{`Write ${check.code} on a piece of paper. Put it on the closed bin, next to the seal, and take a photo. Do not open the bin.`}</Body>
          <Body>
            {check.missed
              ? 'You missed this check. Do it now, and we look at it.'
              : stop(`You have until ${visitWhen(check.due_at, place.timezone)}`)}
          </Body>
          {check.bins.map((b) =>
            b.done ? (
              <Body key={b.id}>{`✓ ${b.name}`}</Body>
            ) : (
              <HostRow
                key={b.id}
                name={b.name}
                detail="Take its photo"
                onPress={() => {
                  setResult(undefined);
                  setBinId(b.id);
                }}
              />
            ),
          )}
        </>
      ) : !photo ? (
        <>
          <Body>{`The seal, and the paper with ${check.code}, have to be easy to read.`}</Body>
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
            label="The number on the seal"
            value={seal}
            onChangeText={setSeal}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={24}
          />
          <Button label="Send it" variant="go" busy={busy} onPress={() => void send()} />
          <Button
            label="Take another photo"
            variant="secondary"
            onPress={() => {
              forgetPhoto(photo.uri);
              setPhoto(undefined);
            }}
          />
        </>
      )}
    </HostScreen>
  );
}
