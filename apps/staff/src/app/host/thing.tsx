// One thing at a host: its photo and name, moving it, and taking back a mistake.
import { hostMoveThing, hostRenameThing, hostTakeBack, photoUrls } from '@storage/api';
import { radii } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { Confirm } from '@/components/confirm';
import { HostScreen } from '@/components/host-screen';
import { HostTarget } from '@/components/host-target';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { useFeedback } from '@/lib/feedback';
import { openVisit, useHostStay } from '@/lib/host';
import { refusal } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';

const HOUR = 60 * 60 * 1000;

export default function HostThingScreen() {
  const { id, stay: stayId } = useLocalSearchParams<{ id: string; stay: string }>();
  const { found, error, reload } = useHostStay(stayId);
  const feedback = useFeedback();
  const [url, setUrl] = useState<string>();
  const [typed, setTyped] = useState<string>();
  const [doing, setDoing] = useState<'move' | 'take-back'>();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean }>();
  const [opened] = useState(() => Date.now());
  const stay = found?.stay;
  const thing = stay?.things.find((t) => t.id === id);
  const path = thing?.photo;
  // Outside a visit it is sealed, and stays as the two of them confirmed it.
  const visit = found ? openVisit(found) : undefined;
  const canChange = !!stay?.practice || !!visit;
  const canTakeBack = stay?.practice
    ? !!thing && opened - Date.parse(thing.at) < HOUR
    : !!visit?.items.some((i) => i.id === id);

  useEffect(() => {
    let gone = false;
    if (path)
      photoUrls(supabase, [path]).then(
        (urls) => !gone && setUrl(urls[path]),
        () => undefined, // The rest of the page works without it.
      );
    return () => {
      gone = true;
    };
  }, [path]);

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    setResult(undefined);
    try {
      await action();
      feedback.done();
      setResult({ text: done, ok: true });
      setDoing(undefined);
      setTyped(undefined);
      reload();
      return true;
    } catch (e) {
      feedback.error();
      setResult({ text: refusal(e) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  const bin = stay?.bins.find((b) => b.id === thing?.bin_id);
  const name = typed ?? thing?.title ?? '';
  return (
    <HostScreen
      title={doing === 'move' ? 'Where does it go?' : (thing?.title ?? 'Thing')}
      loading={found === undefined}
      error={error}
      onReload={reload}
      onBack={() => {
        setResult(undefined);
        if (doing) setDoing(undefined);
        else router.back();
      }}
    >
      {result && <Outcome text={result.text} ok={result.ok} />}
      {!stay || !thing ? (
        <Body>It is no longer here.</Body>
      ) : doing === 'move' ? (
        <HostTarget
          stay={stay}
          labelled={!!thing.code}
          busy={busy}
          onAdded={reload}
          onTarget={(to) =>
            void run(
              () => hostMoveThing(supabase, { itemId: id, binId: to.binId, code: to.code }),
              'Moved.',
            )
          }
        />
      ) : (
        <>
          {url && (
            <Image
              source={{ uri: url }}
              accessibilityLabel={`Photo of ${thing.title}`}
              resizeMode="contain"
              style={{ height: 240, borderRadius: radii.md }}
            />
          )}
          <Body muted>
            {[bin ? `In ${bin.name}` : 'Outside the bins', thing.code && `label ${thing.code}`]
              .filter(Boolean)
              .join(', ')}
          </Body>
          {canChange ? (
            <>
              <Button label="Move it" variant="go" onPress={() => setDoing('move')} />
              <Field label="Name" value={name} onChangeText={setTyped} maxLength={200} />
            </>
          ) : (
            <Body>It stays as you both confirmed it. You can move it at their next visit.</Body>
          )}
          {canChange && name.trim() !== '' && name.trim() !== thing.title && (
            <Button
              label="Save the name"
              busy={busy}
              onPress={() =>
                void run(() => hostRenameThing(supabase, id, name.trim()), 'Name saved.')
              }
            />
          )}
          {doing === 'take-back' ? (
            <Confirm
              question={`Take ${thing.title} off the list?`}
              detail="Only when you added it by mistake, or gave it straight back."
              yes="Yes, take it off"
              no="Keep it"
              busy={busy}
              onYes={() =>
                void run(() => hostTakeBack(supabase, id), 'Taken off.').then(
                  (ok) => ok && router.back(),
                )
              }
              onNo={() => setDoing(undefined)}
            />
          ) : (
            canTakeBack && (
              <Button
                label="Added by mistake"
                variant="secondary"
                onPress={() => setDoing('take-back')}
              />
            )
          )}
        </>
      )}
    </HostScreen>
  );
}
