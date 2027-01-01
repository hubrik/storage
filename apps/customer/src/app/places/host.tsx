// Offer an area or locker at home to store other people's things, and see how that stands.
import {
  askSecondLook,
  hostFormSchema,
  hostFormStart,
  hostNeeds,
  listOwnPlaces,
  pauseHosting,
  saveHostApplication,
  withdrawHostApplication,
  type HostApplication,
  type HostForm,
} from '@storage/api';
import {
  HOST_PRICE,
  HOST_PRICES,
  HOST_STATE,
  hostShareLine,
  placeLine,
  choicesToOffer,
  placesToOffer,
  RIGHT_TO_USE,
  RIGHTS_TO_USE,
  type HostPrices,
  type OwnPlace,
} from '@storage/core';
import { radii } from '@storage/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Text, View, type ScrollView } from 'react-native';
import { BackScreen, SectionTitle } from '@/components/back-screen';
import { Choice } from '@/components/choice';
import { Confirm } from '@/components/confirm';
import { HostEarnings, StripeButton } from '@/components/host-money';
import { HostRequests } from '@/components/host-requests';
import { HostWork } from '@/components/host-work';
import { LineIcon } from '@/components/line-icon';
import { LinkRow } from '@/components/link-row';
import { PlaceChoices } from '@/components/place-choices';
import { PriceField } from '@/components/price-field';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { type } from '@/lib/fonts';
import { useHosting } from '@/lib/hosting';
import { plainError } from '@/lib/plain-error';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { themedStyles, useColors } from '@/lib/theme';

export default function HostScreen() {
  const { place } = useLocalSearchParams<{ place?: string }>();
  const me = useSession().session?.user.id;
  const { hosting, money, problem, reload } = useHosting();
  const [places, setPlaces] = useState<OwnPlace[]>();
  const [unread, setUnread] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean }>();
  const [stopping, setStopping] = useState(false);
  const page = useRef<ComponentRef<typeof ScrollView>>(null);

  async function readPlaces() {
    if (!me) return;
    try {
      setPlaces(await listOwnPlaces(supabase, me));
      setUnread(false);
    } catch {
      setUnread(true);
    }
  }
  useEffect(() => {
    let gone = false;
    if (me)
      listOwnPlaces(supabase, me).then(
        (all) => !gone && setPlaces(all),
        () => !gone && setUnread(true),
      );
    return () => {
      gone = true;
    };
  }, [me]);

  async function run(action: () => Promise<void>, done: string) {
    setBusy(true);
    setResult(undefined);
    try {
      await action();
      await reload();
      setStopping(false);
      setResult({ text: done, ok: true });
    } catch (e) {
      setResult({ text: plainError(e) });
    } finally {
      setBusy(false);
      page.current?.scrollTo({ y: 0, animated: true });
    }
  }

  function say(text: string) {
    setResult({ text });
    page.current?.scrollTo({ y: 0, animated: true });
  }

  const a = hosting?.application;
  const checked = !!a && a.state !== 'waiting' && a.state !== 'refused';
  const offers = placesToOffer(places ?? []);
  const start = hosting && hostFormStart(hosting);
  const form = hosting && start && places && (
    <ApplicationForm
      key={`${a?.id} ${checked}`}
      start={a ? start : { ...start, location_id: place ?? '' }}
      places={places}
      suggested={hosting.suggested}
      maxBins={hosting.max_bins}
      checked={checked}
      applied={!!a}
      busy={busy}
      onProblem={say}
      onSave={(f) =>
        void run(
          () => saveHostApplication(supabase, f),
          a ? 'Saved.' : 'Sent. We email you about the checks.',
        )
      }
    />
  );

  return (
    <BackScreen
      ref={page}
      title={a ? 'Hosting' : 'Become a host'}
      loading={!hosting || !places}
      problem={
        hosting && places
          ? undefined
          : (problem ?? (unread ? 'Could not load your places. Check your connection.' : undefined))
      }
      onReload={async () => {
        await Promise.all([reload(), readPlaces()]);
      }}
    >
      {result && <Outcome text={result.text} ok={result.ok} />}
      {a ? (
        <>
          {a.asked > 0 && <HostRequests a={a} busy={busy} onRun={run} />}
          <State a={a} busy={busy} onRun={run} />
          <SectionTitle>What we check</SectionTitle>
          <Needs a={a} onBank={reload} />
          {a.state !== 'refused' && money && (
            <>
              <SectionTitle>What you earn</SectionTitle>
              <Body>{`${hostShareLine(money.share_bps)} Stripe sends it to your bank account.`}</Body>
              {money.payments.length > 0 ? (
                <HostEarnings payments={money.payments} />
              ) : (
                <Body muted>
                  Nothing yet. The first payment comes when you both confirm what came in.
                </Body>
              )}
            </>
          )}
          {a.state !== 'refused' && <HostWork a={a} busy={busy} onRun={run} onProblem={say} />}
          <SectionTitle>{a.place_name}</SectionTitle>
          {form}
          <SectionTitle>{checked ? 'Stop' : 'Changed your mind?'}</SectionTitle>
          {stopping ? (
            <Confirm
              question={checked ? 'Stop being a host?' : 'Withdraw your application?'}
              detail="We remove the address and who has a key. If you want to be a host later, you apply again and we check everything again."
              yes={checked ? 'Yes, stop' : 'Yes, withdraw it'}
              no="Keep it"
              busy={busy}
              onYes={() =>
                void run(() => withdrawHostApplication(supabase), 'You took your application back.')
              }
              onNo={() => setStopping(false)}
            />
          ) : (
            <Button
              label={checked ? 'Stop being a host' : 'Withdraw my application'}
              variant="secondary"
              onPress={() => setStopping(true)}
            />
          )}
        </>
      ) : !hosting?.can_apply ? (
        <Body>
          Soon you can store other people’s things in your garage, basement or closet, and be paid
          for it. It is not open yet.
        </Body>
      ) : (
        <>
          <Body>
            Offer one area or locker at home that locks, at your own prices. You take in people’s
            things, label them and put them away.
          </Body>
          {money && (
            <Body>
              {`${hostShareLine(money.share_bps)} We charge people’s cards and send you your part.`}
            </Body>
          )}
          <Body>
            Before you start we check who you are, your criminal record, and that you may use the
            space for this. We also visit you. We keep the result of each check and its date, never
            a copy of your documents.
          </Body>
          <Body muted>The rest of your home stays private. We see only what you write here.</Body>
          {offers.length > 0 ? (
            form
          ) : (
            <>
              <Body>First add the area or locker you want to offer to My places.</Body>
              <Button label="Open My places" onPress={() => router.navigate('/places')} />
            </>
          )}
        </>
      )}
    </BackScreen>
  );
}

function State({
  a,
  busy,
  onRun,
}: {
  a: HostApplication;
  busy: boolean;
  onRun: (action: () => Promise<void>, done: string) => Promise<void>;
}) {
  const styles = useStyles();
  const [note, setNote] = useState('');
  const why =
    a.state === 'refused' ? a.reason : a.state === 'paused_by_us' ? a.team_pause_reason : null;
  const paused = !!a.host_paused_at;
  return (
    <>
      <View style={styles.box}>
        <Text style={styles.title}>{HOST_STATE[a.state].title}</Text>
        <Body>{HOST_STATE[a.state].words}</Body>
        {!!why && <Text style={styles.why}>{why}</Text>}
      </View>
      {a.state === 'refused' && (
        <>
          <Field
            label="What should we look at again?"
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={2000}
            style={styles.words}
          />
          <Button
            label="Ask us to look again"
            variant="secondary"
            busy={busy}
            disabled={note.trim().length < 3}
            onPress={() =>
              void onRun(() => askSecondLook(supabase, note.trim()), 'Sent. We look at it again.')
            }
          />
        </>
      )}
      {a.state !== 'refused' && (a.state === 'ready' || paused) && (
        <Button
          label={paused ? 'Start again' : 'Take a break'}
          variant="secondary"
          busy={busy}
          onPress={() =>
            void onRun(
              () => pauseHosting(supabase, !paused),
              paused ? 'You are back.' : 'You are taking a break.',
            )
          }
        />
      )}
    </>
  );
}

function Needs({ a, onBank }: { a: HostApplication; onBank: () => Promise<void> }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.box}>
      {hostNeeds(a).map((n) => (
        <View
          key={n.need}
          accessible
          accessibilityLabel={`${n.name}: ${n.done ? 'done' : 'still needed'}. ${n.detail}`}
          style={styles.need}
        >
          <View style={styles.mark}>
            {n.done ? (
              <LineIcon name="check" size={20} color={colors.green} />
            ) : (
              <View style={styles.open} />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.needName}>{n.name}</Text>
            <Text style={styles.detail}>{n.detail}</Text>
          </View>
        </View>
      ))}
      {a.missing.includes('bank') && <StripeButton what="bank" onBack={onBank} />}
    </View>
  );
}

function ApplicationForm({
  start,
  places,
  suggested,
  maxBins,
  applied,
  checked,
  busy,
  onSave,
  onProblem,
}: {
  start: HostForm;
  places: OwnPlace[];
  suggested: HostPrices;
  maxBins: number;
  /** They have applied already, and change it. */
  applied: boolean;
  /** Approved: the space, the address and the keys stay as they were checked. */
  checked: boolean;
  busy: boolean;
  onSave: (form: HostForm) => void;
  onProblem: (text: string) => void;
}) {
  const styles = useStyles();
  const [f, setF] = useState(start);
  const [choosing, setChoosing] = useState(false);
  const space = placesToOffer(places).find((p) => p.id === f.location_id);
  const [bins, setBins] = useState(String(start.bins_max));
  const [large, setLarge] = useState(String(start.large_max));
  const [prices, setPrices] = useState<Record<keyof HostPrices, number | null>>(start);
  const set = (part: Partial<HostForm>) => setF((was) => ({ ...was, ...part }));
  const whole = (text: string) => (text.trim() ? Number(text) : NaN);

  function save() {
    const parsed = hostFormSchema.safeParse({
      ...f,
      ...Object.fromEntries(HOST_PRICES.map((k) => [k, prices[k]])),
      bins_max: whole(bins),
      large_max: whole(large),
    });
    if (parsed.success) onSave(parsed.data);
    else onProblem(parsed.error.issues[0]?.message ?? 'Check what you filled in.');
  }

  return (
    <>
      {checked ? (
        <Body muted>
          The space, the address and who has a key were checked. Ask us to change them.
        </Body>
      ) : (
        <>
          <Text style={styles.label}>Which space do you offer?</Text>
          {space && !choosing ? (
            <LinkRow
              label={space.name}
              detail={[
                space.parent_id && `In ${placeLine(places, space.parent_id)}`,
                'Tap to choose another',
              ]
                .filter(Boolean)
                .join('. ')}
              onPress={() => setChoosing(true)}
            />
          ) : (
            <PlaceChoices
              choices={choicesToOffer(places)}
              onPick={(p) => {
                set({ location_id: p.id });
                setChoosing(false);
              }}
            />
          )}
          <Field
            label="Address"
            value={f.address}
            onChangeText={(address) => set({ address })}
            maxLength={300}
            autoComplete="street-address"
          />
          <Text style={styles.label}>Do you own or rent it?</Text>
          <View role="radiogroup" aria-label="Do you own or rent it?" style={{ gap: 8 }}>
            {RIGHTS_TO_USE.map((r) => (
              <Choice
                key={r}
                kind="radio"
                on={f.right_to_use === r}
                label={RIGHT_TO_USE[r]}
                detail={
                  r === 'own'
                    ? 'You show us that it is yours.'
                    : `You need a letter from your ${r === 'rent' ? 'landlord' : 'strata'} that says yes.`
                }
                onPress={() => set({ right_to_use: r })}
              />
            ))}
          </View>
          <Field
            label="Who else has a key? Leave empty if nobody does."
            value={f.key_holders}
            onChangeText={(key_holders) => set({ key_holders })}
            maxLength={500}
          />
        </>
      )}
      <Field
        label="About the space: dry, heated, how it locks, stairs, pets, smoke"
        value={f.about}
        onChangeText={(about) => set({ about })}
        multiline
        maxLength={2000}
        style={styles.words}
      />
      <Field
        label="When people can come"
        placeholder="Saturdays from 9 to 12"
        value={f.times}
        onChangeText={(times) => set({ times })}
        maxLength={500}
      />
      <Field
        label={`How many bins fit? At most ${maxBins}.`}
        value={bins}
        onChangeText={setBins}
        inputMode="numeric"
        maxLength={4}
      />
      <Field
        label="How many large things fit?"
        value={large}
        onChangeText={setLarge}
        inputMode="numeric"
        maxLength={3}
      />
      <Text style={styles.label}>Your prices</Text>
      <Body muted>You set them. We filled in what we charge ourselves, as a suggestion.</Body>
      {HOST_PRICES.map((k) => (
        <PriceField
          key={k}
          label={HOST_PRICE[k].label}
          value={prices[k]}
          min={HOST_PRICE[k].min}
          guess={suggested[k]}
          onChange={(cents) => setPrices((was) => ({ ...was, [k]: cents }))}
        />
      ))}
      <Button label={applied ? 'Save' : 'Send my application'} busy={busy} onPress={save} />
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  box: {
    padding: 14,
    gap: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  title: { fontFamily: type.heading, fontSize: 20, lineHeight: 26, color: colors.ink },
  why: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  need: { flexDirection: 'row', gap: 10 },
  needName: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  detail: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  mark: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center' },
  open: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.borderField,
  },
  label: { fontFamily: type.semibold, fontSize: 14, color: colors.ink },
  words: { minHeight: 110, paddingVertical: 12, textAlignVertical: 'top' },
}));
