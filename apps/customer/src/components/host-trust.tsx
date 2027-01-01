// One thing that went wrong between a host and someone who stores, and one of the two: telling us,
// a review, a report, and blocking.
import {
  addToHostClaim,
  blockHostPerson,
  hostClaimSchema,
  openHostClaim,
  reportHostPerson,
  reviewHostStay,
  withdrawHostClaim,
  type HostClaim,
  type TrustStay,
} from '@storage/api';
import {
  askedLine,
  claimKindsFor,
  claimNeedsThings,
  claimWriter,
  HOST_CLAIM_KIND,
  HOST_CLAIM_WORDS,
  HOST_REVIEW_WORDS,
  hostClaimStatus,
  OFFICE_TZ,
  parseDollars,
  starWords,
  type HostClaimKind,
} from '@storage/core';
import { radii } from '@storage/ui';
import * as Crypto from 'expo-crypto';
import { useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { SectionTitle } from '@/components/back-screen';
import { CheckRow } from '@/components/check-row';
import { Confirm } from '@/components/confirm';
import { HostPhotoRow, HostPhotos, type HostPhoto } from '@/components/host-photos';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { supabase } from '@/lib/supabase';
import { themedStyles } from '@/lib/theme';

type Shared = {
  busy: boolean;
  onRun: (action: () => Promise<void>, done: string) => Promise<boolean>;
  /** What came of the last thing they did here. */
  outcome: ReactNode;
};

const tall = { minHeight: 90, paddingVertical: 12, textAlignVertical: 'top' } as const;
const day = (at: string) =>
  new Date(at).toLocaleDateString('en-CA', { month: 'long', day: 'numeric', timeZone: OFFICE_TZ });

export function HostClaimBox({
  claim: c,
  urls,
  busy,
  onRun,
  outcome,
}: Shared & { claim: HostClaim; urls: Record<string, string> }) {
  const styles = useStyles();
  const [doing, setDoing] = useState<'add' | 'withdraw'>();
  return (
    <>
      <SectionTitle>
        {c.mine ? HOST_CLAIM_KIND[c.kind] : `${c.other} told us: ${HOST_CLAIM_KIND[c.kind]}`}
      </SectionTitle>
      <Body muted>
        {`${c.practice ? 'Practice. ' : ''}With ${c.other}, ${day(c.opened_at)}${c.items.length > 0 ? `. About: ${c.items.join(', ')}` : ''}`}
      </Body>
      {outcome}
      <View style={styles.box}>
        <Text style={styles.name}>{hostClaimStatus(c)}</Text>
        {!!c.closing_words && <Body>{c.closing_words}</Body>}
      </View>
      {askedLine(c.asks_cents) && <Body>{askedLine(c.asks_cents)}</Body>}
      {c.notes.map((n) => (
        <View key={n.id} style={{ gap: 6 }}>
          <Body muted>{`${claimWriter(n.side, c.you, c.other)}, ${day(n.at)}`}</Body>
          <Body>{n.words}</Body>
          <HostPhotoRow uris={n.photos.flatMap((p) => urls[p] ?? [])} alt="of this" />
        </View>
      ))}
      {c.status === 'open' &&
        (doing === 'add' ? (
          <AddNote
            claim={c}
            busy={busy}
            onRun={async (action, done) => {
              const ok = await onRun(action, done);
              if (ok) setDoing(undefined);
              return ok;
            }}
            onStop={() => setDoing(undefined)}
          />
        ) : doing === 'withdraw' ? (
          <Confirm
            question="Take it back?"
            detail="We stop looking at it."
            yes="Yes, take it back"
            no="Keep it"
            busy={busy}
            onYes={() => void onRun(() => withdrawHostClaim(supabase, c.id), 'Taken back.')}
            onNo={() => setDoing(undefined)}
          />
        ) : (
          <>
            <Button label="Add what you know" variant="secondary" onPress={() => setDoing('add')} />
            {c.mine && (
              <Button
                label="Take it back"
                variant="secondary"
                onPress={() => setDoing('withdraw')}
              />
            )}
          </>
        ))}
    </>
  );
}

function AddNote({
  claim: c,
  busy,
  onRun,
  onStop,
}: Omit<Shared, 'outcome'> & { claim: HostClaim; onStop: () => void }) {
  const [words, setWords] = useState('');
  const [photos, setPhotos] = useState<HostPhoto[]>([]);
  // The same for every try, so that a second one after a lost answer does not add it twice.
  const [noteId] = useState(() => Crypto.randomUUID());
  return (
    <>
      <Field
        label={`What do you know? ${c.other} and we read it.`}
        value={words}
        onChangeText={setWords}
        multiline
        maxLength={2000}
        style={tall}
      />
      <HostPhotos
        photos={photos}
        onAdd={(p) => setPhotos((was) => [...was, p])}
        hint="Photos help us to decide."
        alt="you add"
      />
      <Button
        label="Add it"
        busy={busy}
        disabled={words.trim().length < 3}
        onPress={() =>
          void onRun(
            () =>
              addToHostClaim(supabase, {
                noteId,
                claimId: c.id,
                words,
                photos: photos.map((p) => p.path),
              }),
            'Added.',
          )
        }
      />
      <Button label="Never mind" variant="secondary" onPress={onStop} />
    </>
  );
}

export function HostPerson({ stay: s, busy, onRun, outcome }: Shared & { stay: TrustStay }) {
  const [doing, setDoing] = useState<'claim' | 'review' | 'report' | 'block'>();
  const stop = () => setDoing(undefined);
  const run: Shared['onRun'] = async (action, done) => {
    const ok = await onRun(action, done);
    if (ok) stop();
    return ok;
  };
  const form = { stay: s, busy, onRun: run, onStop: stop };
  return (
    <>
      <SectionTitle>
        {s.you === 'host' ? `${s.other} stores with you` : `You store with ${s.other}`}
      </SectionTitle>
      {(s.practice || s.ended) && (
        <Body muted>
          {[s.practice && 'Practice', s.ended && 'Ended'].filter(Boolean).join(', ')}
        </Body>
      )}
      {outcome}
      {s.review && (
        <Body>
          {`You gave ${starWords(s.review.stars)}${s.review.words ? `: ${s.review.words}` : ''}`}
        </Body>
      )}
      {s.their_review && (
        <Body>
          {`${s.other} gave you ${starWords(s.their_review.stars)}${s.their_review.words ? `: ${s.their_review.words}` : ''}`}
        </Body>
      )}
      {doing === 'claim' ? (
        <Claim {...form} />
      ) : doing === 'review' ? (
        <Review {...form} />
      ) : doing === 'report' ? (
        <Report {...form} />
      ) : doing === 'block' ? (
        <Confirm
          question={`Block ${s.other}?`}
          detail={`You cannot book each other any more. What is stored now stays, and can be collected. We do not tell ${s.other}.`}
          yes="Yes, block them"
          no="Never mind"
          busy={busy}
          onYes={() => void run(() => blockHostPerson(supabase, s.id, true), 'Blocked.')}
          onNo={stop}
        />
      ) : (
        <>
          {s.can_claim && (
            <Button
              label="Something is wrong"
              variant="secondary"
              onPress={() => setDoing('claim')}
            />
          )}
          {s.can_review && (
            <Button
              label={s.review ? 'Change your review' : `Review ${s.other}`}
              variant="secondary"
              onPress={() => setDoing('review')}
            />
          )}
          {!s.practice && (
            <>
              <Button
                label={`Report ${s.other}`}
                variant="secondary"
                onPress={() => setDoing('report')}
              />
              <Button
                label={s.blocked ? `Stop blocking ${s.other}` : `Block ${s.other}`}
                variant="secondary"
                busy={busy}
                onPress={() =>
                  s.blocked
                    ? void run(
                        () => blockHostPerson(supabase, s.id, false),
                        'Not blocked any more.',
                      )
                    : setDoing('block')
                }
              />
            </>
          )}
        </>
      )}
    </>
  );
}

type FormProps = Omit<Shared, 'outcome'> & { stay: TrustStay; onStop: () => void };

function Claim({ stay: s, busy, onRun, onStop }: FormProps) {
  const [claimId] = useState(() => Crypto.randomUUID());
  const [kind, setKind] = useState<HostClaimKind>();
  const [items, setItems] = useState<string[]>([]);
  const [words, setWords] = useState('');
  const [photos, setPhotos] = useState<HostPhoto[]>([]);
  const [asks, setAsks] = useState('');
  const [problem, setProblem] = useState<string>();

  function send() {
    const claim = hostClaimSchema.safeParse({
      claimId,
      stayId: s.id,
      kind,
      itemIds: items,
      words,
      photos: photos.map((p) => p.path),
      asksCents: asks.trim() ? (parseDollars(asks) ?? NaN) : null,
    });
    if (!claim.success)
      return setProblem(claim.error.issues[0]?.message ?? 'Check what you filled in.');
    setProblem(undefined);
    void onRun(
      () => openHostClaim(supabase, claim.data),
      'We have it. You both get an email when we answer.',
    );
  }

  return (
    <>
      <Body>{HOST_CLAIM_WORDS}</Body>
      <Body>What is wrong?</Body>
      {claimKindsFor(s.you).map((k) => (
        <CheckRow
          key={k}
          label={HOST_CLAIM_KIND[k]}
          on={k === kind}
          onPress={() => {
            setKind(k);
            if (!claimNeedsThings(k)) setItems([]);
          }}
        />
      ))}
      {kind && claimNeedsThings(kind) && (
        <>
          <Body>Which things?</Body>
          {s.things.map((t) => (
            <CheckRow
              key={t.id}
              label={t.title}
              on={items.includes(t.id)}
              onPress={() =>
                setItems((was) =>
                  was.includes(t.id) ? was.filter((id) => id !== t.id) : [...was, t.id],
                )
              }
            />
          ))}
        </>
      )}
      <Field
        label={`What happened? ${s.other} reads it too.`}
        value={words}
        onChangeText={setWords}
        multiline
        maxLength={2000}
        style={tall}
      />
      <HostPhotos
        photos={photos}
        onAdd={(p) => setPhotos((was) => [...was, p])}
        hint="Of what is wrong, and of the seal."
        alt="of what is wrong"
      />
      <Field
        label="What do you ask for, in dollars? You may leave it empty. Only we see it."
        value={asks}
        onChangeText={setAsks}
        inputMode="decimal"
        maxLength={12}
      />
      {problem && <Outcome text={problem} />}
      <Button label="Send it" busy={busy} onPress={send} />
      <Button label="Never mind" variant="secondary" onPress={onStop} />
    </>
  );
}

function Review({ stay: s, busy, onRun, onStop }: FormProps) {
  const [stars, setStars] = useState(s.review?.stars);
  const [words, setWords] = useState(s.review?.words ?? '');
  return (
    <>
      <Body>How was it?</Body>
      {[5, 4, 3, 2, 1].map((n) => (
        <CheckRow key={n} label={starWords(n)} on={n === stars} onPress={() => setStars(n)} />
      ))}
      <Field
        label="A few words. You may leave it empty."
        value={words}
        onChangeText={setWords}
        multiline
        maxLength={1000}
        style={tall}
      />
      <Body muted>
        {s.you === 'renter'
          ? `${HOST_REVIEW_WORDS} People who look for a host read it too.`
          : HOST_REVIEW_WORDS}
      </Body>
      <Button
        label="Save the review"
        busy={busy}
        disabled={!stars}
        onPress={() =>
          void onRun(
            () => reviewHostStay(supabase, { stayId: s.id, stars: stars!, words }),
            'Saved.',
          )
        }
      />
      <Button label="Never mind" variant="secondary" onPress={onStop} />
    </>
  );
}

function Report({ stay: s, busy, onRun, onStop }: FormProps) {
  const [reportId] = useState(() => Crypto.randomUUID());
  const [words, setWords] = useState('');
  const [block, setBlock] = useState(false);
  return (
    <>
      <Body>For something that is not okay. Only we read it. In danger, call 911 first.</Body>
      <Field
        label="What happened?"
        value={words}
        onChangeText={setWords}
        multiline
        maxLength={2000}
        style={tall}
      />
      {!s.blocked && (
        <CheckRow
          label={`Block ${s.other} as well`}
          on={block}
          onPress={() => setBlock((was) => !was)}
        />
      )}
      <Button
        label="Send the report"
        busy={busy}
        disabled={words.trim().length < 3}
        onPress={() =>
          void onRun(async () => {
            await reportHostPerson(supabase, { reportId, stayId: s.id, words });
            if (block) await blockHostPerson(supabase, s.id, true);
          }, 'We read it, and contact you when we need more.')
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
  name: { fontFamily: type.semibold, fontSize: 17, lineHeight: 24, color: colors.ink },
}));
