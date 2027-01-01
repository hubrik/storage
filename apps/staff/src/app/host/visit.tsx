// A visit to a host: the answer, the code at the door, taking in or handing back, the seals, and
// waiting until the other one confirms it on their own phone.
import {
  ActionError,
  answerHostVisit,
  cancelHostVisit,
  checkHostSeal,
  finishHostVisit,
  hostPhotoUrls,
  openHostVisit,
  sealHostBin,
  type HostStay,
  type HostVisit,
} from '@storage/api';
import { bringLine, CODE_LENGTH, ratingLine, sealNumber, stop, visitWhen } from '@storage/core';
import { radii } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, View } from 'react-native';
import { CodeField } from '@/components/code-field';
import { HostRow, HostScreen } from '@/components/host-screen';
import { Body, Button, Card, Field, Outcome, Subheading } from '@/components/primitives';
import { useFeedback } from '@/lib/feedback';
import { roomLine, things, useHostVisit } from '@/lib/host';
import { refusal } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { useColors } from '@/lib/theme';

/** How often we look whether the other one has confirmed it. */
const LOOK_AGAIN = 5000;

type Run = (action: () => Promise<string | void>) => Promise<boolean>;

export default function VisitScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { found, error, reload } = useHostVisit(id);
  const feedback = useFeedback();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean }>();
  const [over, setOver] = useState<string>();
  const visit = found?.visit;
  const waiting = visit?.status === 'checking';

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(reload, LOOK_AGAIN);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only asks again
  }, [waiting]);

  const run: Run = async (action) => {
    setBusy(true);
    setResult(undefined);
    try {
      const done = await action();
      feedback.done();
      if (done) setResult({ text: done, ok: true });
      reload();
      return true;
    } catch (e) {
      feedback.error();
      setResult({ text: refusal(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  /** Ends the visit from this side, with what to say then. */
  const end = async (action: () => Promise<void>, said: string) => {
    if (await run(action)) setOver(said);
  };

  const { place, stay } = found ?? {};
  return (
    <HostScreen
      title={visit?.renter ?? 'Visit'}
      loading={found === undefined}
      error={error}
      onReload={reload}
    >
      {result && <Outcome text={result.text} ok={result.ok} />}
      {!visit || !place ? (
        <Body>{over ?? 'This visit is over. When you both confirmed it, it is in the list.'}</Body>
      ) : visit.status === 'asked' ? (
        <>
          <Body>{`Wants to come ${visitWhen(visit.starts_at, place.timezone)} with ${bringLine(visit.bins, visit.large)}.`}</Body>
          <Coming visit={visit} />
          {ratingLine(visit.rating) && (
            <Body>{`Other hosts gave them ${ratingLine(visit.rating)}.`}</Body>
          )}
          <Body muted>{roomLine(place)}</Body>
          {place.mine ? (
            <Answer visit={visit} busy={busy} onRun={run} onEnd={end} />
          ) : (
            <Body>Only the host can answer.</Body>
          )}
        </>
      ) : visit.status === 'booked' ? (
        <>
          <Body>
            {stop(
              `${visit.kind === 'in' ? `Brings ${bringLine(visit.bins, visit.large)}` : `Collects ${things(visit.items.length)}`} ${visitWhen(visit.starts_at, place.timezone)}`,
            )}
          </Body>
          <Door visit={visit} busy={busy} onRun={run} />
          {visit.kind === 'in' ? <Coming visit={visit} /> : <Items visit={visit} stay={stay} />}
          <CallOff visit={visit} busy={busy} onEnd={end} />
        </>
      ) : visit.status === 'open' ? (
        <>
          {visit.problem && (
            <Outcome text={`${visit.renter} says it is not right: ${visit.problem}`} />
          )}
          {visit.kind === 'in' ? (
            <>
              <Body>
                Look at each thing together. Take a photo of it, and close every bin with a seal.
              </Body>
              <Button
                label="Take something in"
                variant="go"
                onPress={() =>
                  router.push({ pathname: '/host/take-in', params: { id: visit.stay_id } })
                }
              />
            </>
          ) : (
            <Body>Bring these out. Look at the seal of each bin together before you open it.</Body>
          )}
          <Items visit={visit} stay={stay} />
          {stay && <Seals visit={visit} stay={stay} busy={busy} onRun={run} />}
          {visit.missing && <Body muted>{`${visit.missing}.`}</Body>}
          <Button
            label={`Done, let ${visit.renter} check it`}
            variant={visit.missing ? 'secondary' : 'go'}
            busy={busy}
            onPress={() => void run(() => finishHostVisit(supabase, id, true))}
          />
          <CallOff visit={visit} busy={busy} onEnd={end} />
        </>
      ) : (
        <Checking visit={visit} busy={busy} onRun={run} />
      )}
    </HostScreen>
  );
}

/** What they want to bring, in their words and photos. */
function Coming({ visit }: { visit: HostVisit }) {
  const [urls, setUrls] = useState<string[]>([]);
  const paths = visit.photos.join(' ');
  useEffect(() => {
    let gone = false;
    hostPhotoUrls(supabase, paths ? paths.split(' ') : []).then(
      (all) => !gone && setUrls(all),
      () => undefined, // The words are still there.
    );
    return () => {
      gone = true;
    };
  }, [paths]);
  return (
    <>
      {visit.what && <Body>{visit.what}</Body>}
      {urls.map((uri, i) => (
        <Image
          key={visit.photos[i]}
          source={{ uri }}
          accessibilityLabel={`Photo ${i + 1} of what they bring`}
          resizeMode="contain"
          style={{ height: 220, borderRadius: radii.md }}
        />
      ))}
    </>
  );
}

function Answer({
  visit,
  busy,
  onRun,
  onEnd,
}: {
  visit: HostVisit;
  busy: boolean;
  onRun: Run;
  onEnd: (action: () => Promise<void>, said: string) => Promise<void>;
}) {
  const [no, setNo] = useState(false);
  const [words, setWords] = useState('');
  return no ? (
    <>
      <Field
        label="Why not? They read it. You may leave it empty."
        value={words}
        onChangeText={setWords}
        maxLength={1000}
      />
      <Button
        label="Send the no"
        busy={busy}
        onPress={() =>
          void onEnd(() => answerHostVisit(supabase, visit.id, false, words), 'You said no.')
        }
      />
      <Button label="Not yet" variant="secondary" onPress={() => setNo(false)} />
    </>
  ) : (
    <>
      <Body>After a yes they get your address.</Body>
      <Button
        label="Yes, they can come"
        variant="go"
        busy={busy}
        onPress={() =>
          void onRun(async () => {
            await answerHostVisit(supabase, visit.id, true);
            return 'They can come. We told them.';
          })
        }
      />
      <Button label="No" variant="secondary" onPress={() => setNo(true)} />
    </>
  );
}

function Door({ visit, busy, onRun }: { visit: HostVisit; busy: boolean; onRun: Run }) {
  const [code, setCode] = useState('');
  const send = () => {
    if (busy || code.length < CODE_LENGTH) return;
    void onRun(async () => {
      const right = await openHostVisit(supabase, visit.id, code);
      if (!right) throw new ActionError('That is not the code. Look at their phone again.', 'code');
    }).then(() => setCode(''));
  };
  return (
    <Card>
      <CodeField
        label={`Is ${visit.renter} here? Type the code on their phone.`}
        value={code}
        onChange={setCode}
        onSubmit={send}
      />
    </Card>
  );
}

function Items({ visit, stay }: { visit: HostVisit; stay?: HostStay }) {
  if (visit.items.length === 0) return null;
  return (
    <>
      <Subheading>{visit.kind === 'in' ? 'Taken in' : 'To hand back'}</Subheading>
      {visit.items.map((i) => (
        <HostRow
          key={i.id}
          name={i.title}
          detail={stay?.bins.find((b) => b.id === i.bin_id)?.name ?? 'Outside the bins'}
          onPress={() =>
            router.push({ pathname: '/host/thing', params: { id: i.id, stay: visit.stay_id } })
          }
        />
      ))}
    </>
  );
}

function Seals({
  visit,
  stay,
  busy,
  onRun,
}: {
  visit: HostVisit;
  stay: HostStay;
  busy: boolean;
  onRun: Run;
}) {
  const going = new Set(visit.kind === 'out' ? visit.items.map((i) => i.id) : []);
  const bins = stay.bins.map((bin) => {
    const inside = stay.things.filter((t) => t.bin_id === bin.id);
    return {
      bin,
      seal: visit.seals.find((s) => s.bin_id === bin.id),
      /** Something of it goes out, so we first look at its seal. */
      check: inside.some((t) => going.has(t.id)),
      stays: inside.some((t) => !going.has(t.id)),
    };
  });
  // A bin that was not touched keeps the seal it had.
  const shown = bins.filter((b) => b.check || (b.stays && (!b.bin.seal || b.seal)));
  if (shown.length === 0) return null;
  return (
    <>
      <Subheading>Seals</Subheading>
      {shown.map(({ bin, seal, check, stays }) => (
        <Card key={bin.id}>
          <Body>{bin.name}</Body>
          {check && seal?.seal_whole == null ? (
            <>
              <Body>{`Is seal ${bin.seal ?? ''} whole, with that number?`}</Body>
              <Button
                label="Yes, it is whole"
                variant="go"
                busy={busy}
                onPress={() =>
                  void onRun(() =>
                    checkHostSeal(supabase, { visitId: visit.id, binId: bin.id, whole: true }),
                  )
                }
              />
              <Button
                label="No, it is broken or different"
                variant="secondary"
                busy={busy}
                onPress={() =>
                  void onRun(() =>
                    checkHostSeal(supabase, { visitId: visit.id, binId: bin.id, whole: false }),
                  )
                }
              />
            </>
          ) : (
            <>
              {check && (
                <Body muted>
                  {seal?.seal_whole
                    ? `Seal ${seal.seal_was} was whole.`
                    : `Seal ${seal?.seal_was} was not whole. They see that too.`}
                </Body>
              )}
              {stays ? (
                <SealBin
                  key={bin.seal ?? 'open'}
                  seal={bin.seal}
                  busy={busy}
                  onSeal={(number) =>
                    void onRun(() =>
                      sealHostBin(supabase, { visitId: visit.id, binId: bin.id, seal: number }),
                    )
                  }
                />
              ) : (
                <Body muted>Nothing stays in it, so it needs no new seal.</Body>
              )}
            </>
          )}
        </Card>
      ))}
    </>
  );
}

function SealBin({
  seal,
  busy,
  onSeal,
}: {
  seal: string | null;
  busy: boolean;
  onSeal: (seal: string) => void;
}) {
  const [typed, setTyped] = useState('');
  const ready = sealNumber(typed);
  if (seal) return <Body>{`Closed with seal ${seal}.`}</Body>;
  return (
    <>
      <Field
        label="Close it with a new seal, and type its number"
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={24}
      />
      {ready && <Button label={`Save seal ${ready}`} busy={busy} onPress={() => onSeal(ready)} />}
    </>
  );
}

function CallOff({
  visit,
  busy,
  onEnd,
}: {
  visit: HostVisit;
  busy: boolean;
  onEnd: (action: () => Promise<void>, said: string) => Promise<void>;
}) {
  const [asking, setAsking] = useState(false);
  const [words, setWords] = useState('');
  if (!asking)
    return (
      <Button label="Call the visit off" variant="secondary" onPress={() => setAsking(true)} />
    );
  return (
    <Card>
      <Body>
        {visit.kind === 'in' && visit.items.length > 0
          ? 'Give back everything you took in today. It goes off the list.'
          : 'We tell them it is off.'}
      </Body>
      <Field label="Why? They read it." value={words} onChangeText={setWords} maxLength={1000} />
      <Button
        label="Yes, call it off"
        busy={busy}
        onPress={() =>
          void onEnd(() => cancelHostVisit(supabase, visit.id, words), 'It is called off.')
        }
      />
      <Button label="Keep it" variant="secondary" onPress={() => setAsking(false)} />
    </Card>
  );
}

function Checking({ visit, busy, onRun }: { visit: HostVisit; busy: boolean; onRun: Run }) {
  const colors = useColors();
  return (
    <View style={{ gap: 14 }}>
      <Body>
        {`Now ${visit.renter} checks it in their own STOR.IST app, under Transfer. Stay together until they said yes.`}
      </Body>
      <ActivityIndicator accessibilityLabel="Waiting for them" color={colors.green} />
      <Button
        label="We forgot something"
        variant="secondary"
        busy={busy}
        onPress={() => void onRun(() => finishHostVisit(supabase, visit.id, false))}
      />
    </View>
  );
}
