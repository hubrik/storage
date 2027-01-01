// One host someone stores with: how the visit stands, what is there, and what they can do.
import {
  askUsToCollect,
  bookHostCollection,
  cancelHostVisit,
  confirmHostVisit,
  giveHostNotice,
  moveHostVisit,
  sealLine,
  type HostStorageStay,
} from '@storage/api';
import {
  count,
  formatCents,
  hostPeriod,
  hoursLines,
  isLive,
  leavingLine,
  nextRentLine,
  noticeLine,
  renterVisitWords,
} from '@storage/core';
import { radii } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { SectionTitle } from '@/components/back-screen';
import { CheckRow } from '@/components/check-row';
import { Confirm } from '@/components/confirm';
import { HostBillLines } from '@/components/host-money';
import { LinkRow } from '@/components/link-row';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { VisitTimes } from '@/components/visit-times';
import { type } from '@/lib/fonts';
import { themedStyles } from '@/lib/theme';
import { supabase } from '@/lib/supabase';

type Props = {
  stay: HostStorageStay;
  /** Photos by path. */
  urls: Record<string, string>;
  noticeDays: number;
  /** They can ask to bring more. */
  canAdd: boolean;
  busy: boolean;
  result?: { text: string; ok?: boolean };
  onRun: (action: () => Promise<void>, done: string) => Promise<boolean>;
};

export function HostStay(props: Props) {
  const { stay: s, busy, onRun, result } = props;
  const styles = useStyles();
  const [doing, setDoing] = useState<'time' | 'cancel' | 'wrong' | 'collect' | 'end'>();
  const [time, setTime] = useState<string>();
  const [words, setWords] = useState('');
  const v = s.visit;
  const live = !!v && isLive(v.status);
  const next = v?.status !== 'checking' && s.rent && nextRentLine(s.rent, s.ends_on);
  const said =
    v && (v.status !== 'done' || s.things.length === 0) && renterVisitWords(v, s.host, s.timezone);
  const run = async (action: () => Promise<void>, done: string) => {
    if (await onRun(action, done)) {
      setDoing(undefined);
      setWords('');
      setTime(undefined);
    }
  };
  const start = (what: typeof doing) => {
    setTime(undefined);
    setDoing(what);
  };

  return (
    <>
      <SectionTitle>{s.area ? `${s.host}, ${s.area}` : s.host}</SectionTitle>
      {result && <Outcome text={result.text} ok={result.ok} />}
      {said && (
        <View style={styles.box}>
          <Text style={styles.title}>{said.title}</Text>
          <Body>{said.words}</Body>
          {!live && v.ended_by === 'host' && !!v.words && <Body>{`They wrote: ${v.words}`}</Body>}
          {v.status === 'booked' && !!v.code && (
            <>
              <Body muted>{`Give ${s.host} this code when you are there, not before.`}</Body>
              <Text
                selectable
                accessibilityLabel={`Code ${v.code.split('').join(' ')}`}
                style={styles.code}
              >
                {`${v.code.slice(0, 3)} ${v.code.slice(3)}`}
              </Text>
            </>
          )}
          {v.status === 'open' && !!v.problem && (
            <Body>{`You said: ${v.problem}. ${s.host} looks at it now.`}</Body>
          )}
        </View>
      )}
      {!!s.address && <Body>{`Address: ${s.address}`}</Body>}
      {s.leaving && s.ends_on && (
        <View style={styles.box}>
          <Text style={styles.title}>{`${s.host} has to stop storing`}</Text>
          <Body>{`${leavingLine(s.ends_on)} Why: ${s.leaving.reason}`}</Body>
          {s.leaving.asked_us ? (
            <Body>You asked us to collect it for you. We tell you when we have it.</Body>
          ) : (
            <Button
              label="I cannot come, please collect it"
              variant="secondary"
              busy={busy}
              onPress={() =>
                void run(
                  () => askUsToCollect(supabase, s.id),
                  'We collect it for you, and tell you when we have it.',
                )
              }
            />
          )}
        </View>
      )}
      {!s.leaving && s.notice_by && s.ends_on && (
        <Body>
          {`${noticeLine(s.notice_by, s.ends_on, 'renter', s.host)} Collect everything before then.`}
        </Body>
      )}

      {next && <Body>{next}</Body>}

      {v?.status === 'checking' && (
        <>
          <Checking {...props} />
          {v.bill && (
            <View style={styles.box}>
              <Text style={styles.title}>
                {`With your yes we charge ${formatCents(v.bill.cents)} to your card.`}
              </Text>
              <HostBillLines lines={v.bill.lines} />
              <Body muted>{`The rent is for ${hostPeriod(v.bill.from, v.bill.to)}.`}</Body>
            </View>
          )}
          {doing === 'wrong' ? (
            <>
              <Field
                label={`What is not right? ${s.host} reads it.`}
                value={words}
                onChangeText={setWords}
                maxLength={1000}
              />
              <Button
                label="Send it back"
                busy={busy}
                disabled={words.trim().length < 3}
                onPress={() =>
                  void run(
                    () => confirmHostVisit(supabase, v.id, words.trim()),
                    `${s.host} looks at it now.`,
                  )
                }
              />
              <Button label="Never mind" variant="secondary" onPress={() => start(undefined)} />
            </>
          ) : (
            <>
              <Button
                label="Yes, all of it is right"
                busy={busy}
                onPress={() =>
                  void run(
                    () => confirmHostVisit(supabase, v.id),
                    v.kind === 'in'
                      ? `Your things are with ${s.host}.`
                      : 'You have your things back.',
                  )
                }
              />
              <Button
                label="Something is not right"
                variant="secondary"
                onPress={() => start('wrong')}
              />
            </>
          )}
        </>
      )}

      {(v?.status === 'asked' || v?.status === 'booked') &&
        (doing === 'time' ? (
          <>
            <VisitTimes
              applicationId={s.application_id}
              timeZone={s.timezone}
              value={time}
              onChange={setTime}
            />
            <Button
              label="Change the time"
              busy={busy}
              disabled={!time}
              onPress={() => void run(() => moveHostVisit(supabase, v.id, time!), 'Time changed.')}
            />
            <Button label="Never mind" variant="secondary" onPress={() => start(undefined)} />
          </>
        ) : doing === 'cancel' ? (
          <Confirm
            question="Call the visit off?"
            detail={`We tell ${s.host}.`}
            yes="Yes, call it off"
            no="Keep it"
            busy={busy}
            onYes={() => void run(() => cancelHostVisit(supabase, v.id), 'It is off.')}
            onNo={() => start(undefined)}
          />
        ) : (
          <>
            <Button label="Another time" variant="secondary" onPress={() => start('time')} />
            <Button label="Call it off" variant="secondary" onPress={() => start('cancel')} />
          </>
        ))}

      {s.things.length > 0 && v?.status !== 'checking' && doing !== 'collect' && (
        <>
          <Stored {...props} />
          {!live && (
            <>
              <Button label="Collect things" onPress={() => start('collect')} />
              {props.canAdd && !s.ends_on && (
                <Button
                  label="Bring more"
                  variant="secondary"
                  onPress={() =>
                    router.push({
                      pathname: '/host-storage/find',
                      params: { host: s.application_id },
                    })
                  }
                />
              )}
            </>
          )}
          {s.leaving ? null : s.notice_by === 'renter' ? (
            <Button
              label="Take the notice back"
              variant="secondary"
              busy={busy}
              onPress={() =>
                void run(() => giveHostNotice(supabase, s.id, false), 'The storage goes on.')
              }
            />
          ) : (
            !s.notice_by &&
            (doing === 'end' ? (
              <Confirm
                question={`Stop storing with ${s.host}?`}
                detail={`It ends in ${count(props.noticeDays, 'day')}. Collect everything before then.`}
                yes="Yes, give notice"
                no="Keep storing"
                busy={busy}
                onYes={() =>
                  void run(() => giveHostNotice(supabase, s.id, true), `We told ${s.host}.`)
                }
                onNo={() => start(undefined)}
              />
            ) : (
              <Button label="End the storage" variant="secondary" onPress={() => start('end')} />
            ))
          )}
        </>
      )}
      {doing === 'collect' && !live && (
        <Collect
          stay={s}
          urls={props.urls}
          busy={busy}
          onBook={(book) => void run(book, 'Booked. The code is above.')}
          onStop={() => start(undefined)}
        />
      )}
    </>
  );
}

const photoOf = (urls: Record<string, string>, path: string | null) =>
  path && urls[path] ? { url: urls[path], path } : null;

/** Everything of this visit, with the seals, to look at before saying yes. */
function Checking({ stay: s, urls }: Props) {
  const v = s.visit!;
  const things = s.things.filter((t) => v.items.includes(t.id));
  return (
    <>
      <Body>{`${count(things.length, 'thing')}. Tap one for its photo.`}</Body>
      {things.map((t) => (
        <LinkRow
          key={t.id}
          photo={photoOf(urls, t.photo)}
          label={t.title}
          detail={
            s.bins.find((b) => b.id === t.bin_id)?.name ?? 'Outside the bins, with its own label'
          }
          onPress={() => router.push({ pathname: '/item/[id]', params: { id: t.id } })}
        />
      ))}
      {v.seals.map((b) => (
        <Body key={b.bin_id}>{sealLine(v.kind, b)}</Body>
      ))}
    </>
  );
}

function Stored({ stay: s, urls }: Props) {
  const hours = hoursLines(s.opening);
  return (
    <>
      {hours.length > 0 && <Body muted>{`Open ${hours.join(', ')}.`}</Body>}
      {!!s.checked_at && (
        <Body muted>
          {`We asked for a photo of your closed bin on ${new Date(s.checked_at).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', timeZone: s.timezone })}. It was right.`}
        </Body>
      )}
      {s.things.map((t) => {
        const bin = s.bins.find((b) => b.id === t.bin_id);
        return (
          <LinkRow
            key={t.id}
            photo={photoOf(urls, t.photo)}
            label={t.title}
            detail={
              bin
                ? [bin.name, bin.seal && `seal ${bin.seal}`].filter(Boolean).join(', ')
                : 'Outside the bins'
            }
            onPress={() => router.push({ pathname: '/item/[id]', params: { id: t.id } })}
          />
        );
      })}
    </>
  );
}

function Collect({
  stay: s,
  urls,
  busy,
  onBook,
  onStop,
}: {
  stay: HostStorageStay;
  urls: Record<string, string>;
  busy: boolean;
  onBook: (book: () => Promise<void>) => void;
  onStop: () => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [time, setTime] = useState<string>();
  // The same for every try, so that a second one after a lost answer does not book twice.
  const [visitId] = useState(() => Crypto.randomUUID());
  const all = picked.length === s.things.length;
  return (
    <>
      <Body>What do you want back?</Body>
      {s.things.length > 1 && (
        <CheckRow
          label="Everything"
          on={all}
          onPress={() => setPicked(all ? [] : s.things.map((t) => t.id))}
        />
      )}
      {s.things.map((t) => (
        <CheckRow
          key={t.id}
          photo={photoOf(urls, t.photo)}
          label={t.title}
          detail={s.bins.find((b) => b.id === t.bin_id)?.name}
          on={picked.includes(t.id)}
          onPress={() =>
            setPicked((was) =>
              was.includes(t.id) ? was.filter((id) => id !== t.id) : [...was, t.id],
            )
          }
        />
      ))}
      <Body>When do you come?</Body>
      <VisitTimes
        applicationId={s.application_id}
        timeZone={s.timezone}
        value={time}
        onChange={setTime}
      />
      <Button
        label={
          picked.length > 0
            ? `Collect ${count(picked.length, 'thing')}`
            : 'Pick what you want first'
        }
        busy={busy}
        disabled={picked.length === 0 || !time}
        onPress={() =>
          onBook(() =>
            bookHostCollection(supabase, {
              visitId,
              stayId: s.id,
              itemIds: picked,
              startsAt: time!,
            }),
          )
        }
      />
      <Button label="Never mind" variant="secondary" onPress={onStop} />
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  box: {
    padding: 14,
    gap: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  title: { fontFamily: type.heading, fontSize: 20, lineHeight: 26, color: colors.ink },
  code: {
    fontFamily: type.heading,
    fontSize: 40,
    lineHeight: 48,
    letterSpacing: 4,
    color: colors.ink,
  },
}));
