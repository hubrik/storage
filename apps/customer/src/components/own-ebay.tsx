// Putting a thing up for sale on the customer's own eBay account: connecting it once, then the words,
// the price and how the buyer gets it, and then what eBay asks.
import {
  connectOwnEbay,
  disconnectOwnEbay,
  ebayChoices,
  ebayPage,
  ebayQuestions,
  ebayTerms,
  finishOwnEbay,
  listOnOwnEbay,
  type EbayChoices,
  type EbayQuestion,
  type MyItem,
  type OwnEbayAccount,
  type OwnEbayListing,
} from '@storage/api';
import { priceToPost, wordsToPost, type Marketplace } from '@storage/core';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { View } from 'react-native';
import { SectionTitle } from '@/components/back-screen';
import { Choice } from '@/components/choice';
import { GetUnlimited } from '@/components/get-unlimited';
import { PriceField } from '@/components/price-field';
import { Body, Button, Field, Outcome } from '@/components/primitives';
import { Group, Pill } from '@/components/shop-filters';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';

export type EbayState = {
  account: OwnEbayAccount | null;
  /** On eBay now, put there from here. */
  listing: OwnEbayListing | null;
  /** They have the plan that this is part of. */
  plan: boolean;
};

const MAIL_FIRST = 1500;
/** Where eBay's page ends up, by way of /ebay on the website. */
const BACK = 'storage-customer://ebay';

/** False when they closed eBay's page or said no there. */
async function connect(): Promise<boolean> {
  const came = await WebBrowser.openAuthSessionAsync(await connectOwnEbay(supabase, 'app'), BACK);
  if (came.type !== 'success') return false;
  const { code, state } = Linking.parse(came.url).queryParams ?? {};
  if (typeof code !== 'string' || typeof state !== 'string') return false;
  await finishOwnEbay(supabase, { code, state });
  return true;
}

export function OwnEbay({
  item,
  site,
  ebay,
  onChanged,
  onStep,
  onListed,
}: {
  item: MyItem;
  site: Marketplace;
  ebay: EbayState;
  /** Connected or disconnected. */
  onChanged: () => Promise<void>;
  /** Other fields show now, from the top. */
  onStep: () => void;
  onListed: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean }>();
  const { account } = ebay;

  async function run(action: () => Promise<string>, ok: boolean) {
    setBusy(true);
    setResult(undefined);
    try {
      const text = await action();
      setResult({ text, ok });
    } catch (e) {
      setResult({ text: plainError(e) });
    } finally {
      setBusy(false);
    }
  }
  const start = () =>
    void run(async () => {
      if (!(await connect())) throw new Error('Your eBay account was not connected.');
      await onChanged();
      return 'Your eBay account is connected.';
    }, true);
  const outcome = result && <Outcome text={result.text} ok={result.ok} />;

  if (!ebay.plan && !account)
    return (
      <>
        <SectionTitle>Put it on eBay from here</SectionTitle>
        <Body>
          With Unlimited you connect your own eBay account, and put things up for sale there from
          here. We tell you when they sell.
        </Body>
        <GetUnlimited owner={null} variant="secondary" />
      </>
    );
  if (!account || account.must_reconnect)
    return (
      <>
        <SectionTitle>Put it on eBay from here</SectionTitle>
        <Body>
          {account
            ? 'eBay needs you to connect your account again.'
            : 'Connect your own eBay account once, and put things up for sale there from here. eBay pays you, and we tell you when something sells.'}
        </Body>
        <Body muted>
          We add a few rules to that account for mailing, payment and returns. Their names start
          with STOR.IST.
        </Body>
        <Button
          label={account ? 'Connect again' : 'Connect my eBay account'}
          busy={busy}
          onPress={start}
        />
        {outcome}
      </>
    );
  return (
    <>
      {outcome}
      <EbayForm
        item={item}
        site={site}
        listing={ebay.listing}
        postalCode={account.postal_code ?? ''}
        onStep={onStep}
        onListed={onListed}
      />
      <SectionTitle>Your eBay account</SectionTitle>
      <Body muted>
        {`Connected as ${account.username}. If you disconnect it, what is for sale there stays there.`}
      </Body>
      <Button
        label="Disconnect eBay"
        variant="secondary"
        busy={busy}
        onPress={() =>
          void run(async () => {
            await disconnectOwnEbay(supabase);
            await onChanged();
            return 'eBay is disconnected.';
          }, true)
        }
      />
    </>
  );
}

function EbayForm({
  item,
  site,
  listing,
  postalCode,
  onStep,
  onListed,
}: {
  item: MyItem;
  site: Marketplace;
  listing: OwnEbayListing | null;
  postalCode: string;
  onStep: () => void;
  onListed: () => void;
}) {
  const words = wordsToPost(item, site);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [title, setTitle] = useState(words.title ?? '');
  const [text, setText] = useState(words.description || (words.title ?? ''));
  const [price, setPrice] = useState(listing?.price_cents ?? priceToPost(item));
  const [mailed, setMailed] = useState(listing ? listing.mail_cents !== null : true);
  const [mail, setMail] = useState<number | null>(listing?.mail_cents ?? MAIL_FIRST);
  const [pickup, setPickup] = useState(listing?.pickup ?? true);
  const [postal, setPostal] = useState(postalCode);
  // The second step: what eBay asks.
  const [choices, setChoices] = useState<EbayChoices>();
  const [category, setCategory] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const guesses = (questions: EbayQuestion[]) =>
    Object.fromEntries(questions.map((q) => [q.name, answers[q.name] ?? q.answer]));
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await action();
    } catch (e) {
      setProblem(plainError(e));
    } finally {
      setBusy(false);
    }
  }

  const next = () =>
    void run(async () => {
      const got = await ebayChoices(supabase, item.id, title.trim());
      setChoices(got);
      setCategory(got.categories[0]?.id ?? '');
      setAnswers(guesses(got.questions));
      onStep();
    });
  const choose = (to: string) =>
    void run(async () => {
      const questions = await ebayQuestions(supabase, item.id, to);
      setCategory(to);
      setChoices((c) => c && { ...c, questions });
      setAnswers(guesses(questions));
    });
  const put = () =>
    void run(async () => {
      if (price == null) return;
      await listOnOwnEbay(supabase, item.id, {
        title: title.trim(),
        description: text.trim(),
        price,
        mail: mailed ? mail : null,
        pickup,
        postalCode: postal.trim(),
        categoryId: category,
        answers: Object.fromEntries(
          (choices?.questions ?? []).map((q) => [q.name, (answers[q.name] ?? '').trim()]),
        ),
      });
      onListed();
    });

  if (choices)
    return (
      <>
        <SectionTitle>Category on eBay</SectionTitle>
        {choices.categories.map((c) => (
          <Choice
            key={c.id}
            kind="radio"
            on={category === c.id}
            label={c.name}
            detail={c.within}
            onPress={() => {
              if (!busy) choose(c.id);
            }}
          />
        ))}
        {choices.questions.length > 0 && <SectionTitle>What eBay asks</SectionTitle>}
        {choices.questions.map((q) => (
          <Answer
            key={`${category} ${q.name}`}
            question={q}
            value={answers[q.name] ?? ''}
            onChange={(a) => setAnswers((all) => ({ ...all, [q.name]: a }))}
          />
        ))}
        <Body muted>
          It goes on eBay straight away, with its photos, and buyers can buy it. eBay takes a fee
          when it sells. You do not take returns.
        </Body>
        {problem && <Outcome text={problem} />}
        <Button
          label={listing ? 'Change it on eBay' : 'Put it on eBay'}
          busy={busy}
          disabled={choices.questions.some((q) => !answers[q.name]?.trim())}
          onPress={put}
        />
        <Button
          label="Change the words or price"
          variant="secondary"
          disabled={busy}
          onPress={() => {
            setProblem(undefined);
            setChoices(undefined);
            onStep();
          }}
        />
      </>
    );

  const ready =
    title.trim() !== '' &&
    text.trim() !== '' &&
    price != null &&
    (mailed ? mail != null : pickup) &&
    postal.trim() !== '';
  return (
    <>
      <SectionTitle>{listing ? 'Change it on eBay' : 'Put it on eBay from here'}</SectionTitle>
      <Body muted>
        {`Read the words first, because your own notes are in them.${listing ? ' They replace what is on eBay now.' : ''}`}
      </Body>
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={80} />
      <Field
        label="Description"
        value={text}
        onChangeText={setText}
        multiline
        maxLength={3500}
        style={{ minHeight: 140, paddingVertical: 12, textAlignVertical: 'top' }}
      />
      <PriceField label="Price" value={price} onChange={setPrice} />
      <SectionTitle>How the buyer gets it</SectionTitle>
      <Choice
        kind="checkbox"
        on={mailed}
        label="I mail it"
        detail="Anywhere in Canada. You pack it and send it."
        onPress={() => setMailed(!mailed)}
      />
      {mailed && (
        <PriceField
          label="What the buyer pays for mailing"
          value={mail}
          onChange={setMail}
          min={0}
        />
      )}
      <Choice
        kind="checkbox"
        on={pickup}
        label="They come and get it"
        detail="You agree on when and where."
        onPress={() => setPickup(!pickup)}
      />
      <Field
        label="Your postal code"
        value={postal}
        onChangeText={setPostal}
        autoCapitalize="characters"
        autoComplete="postal-code"
        textContentType="postalCode"
        maxLength={7}
      />
      <Body muted>eBay shows buyers roughly where it is, not your address.</Body>
      {problem && <Outcome text={problem} />}
      <Button label="Next" busy={busy} disabled={!ready} onPress={next} />
    </>
  );
}

const SHOWN = 12;
/** One thing that eBay wants to know. */
function Answer({
  question: { name, options, free },
  value,
  onChange,
}: {
  question: EbayQuestion;
  value: string;
  onChange: (answer: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all || options.length <= SHOWN + 2 ? options : options.slice(0, SHOWN);
  // The one that is chosen always shows.
  const extra = !free && value && !shown.includes(value) ? [value] : [];
  return (
    <View style={{ gap: 10 }}>
      {free && <Field label={name} value={value} onChangeText={onChange} maxLength={65} />}
      {options.length > 0 && (
        <Group title={free ? `Or pick: ${name}` : name}>
          {[...extra, ...shown].map((o) => (
            <Pill key={o} label={o} on={value === o} onPress={() => onChange(o)} />
          ))}
          {shown.length < options.length && (
            <Pill label="Show all" on={false} onPress={() => setAll(true)} />
          )}
        </Group>
      )}
    </View>
  );
}

/** It is on their own eBay, put there from here. */
export function OnEbay({
  listing,
  busy,
  onChange,
  onTakeOff,
}: {
  listing: OwnEbayListing;
  busy: boolean;
  onChange?: () => void;
  onTakeOff?: () => void;
}) {
  const ending = listing.state === 'ending';
  return (
    <View style={{ gap: 10 }}>
      <SectionTitle>On your eBay</SectionTitle>
      <Body>{ending ? 'We are taking it off.' : ebayTerms(listing)}</Body>
      {!!listing.error && <Outcome text={listing.error} />}
      <Button
        label="See it on eBay"
        variant="secondary"
        onPress={() => void Linking.openURL(ebayPage(listing))}
      />
      {onChange && !ending && (
        <Button label="Change it" variant="secondary" disabled={busy} onPress={onChange} />
      )}
      {onTakeOff && (
        <Button label="Take it off eBay" variant="secondary" disabled={busy} onPress={onTakeOff} />
      )}
    </View>
  );
}
