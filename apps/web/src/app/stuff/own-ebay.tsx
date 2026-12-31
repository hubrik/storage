'use client';
// Putting a thing up for sale on the customer's own eBay account: connecting it once, then the words,
// the price and how the buyer gets it, and then what eBay asks.
import type { EbayChoices, EbayQuestion } from '@storage/api';
import { parsePrice, priceText } from '@storage/core';
import Link from 'next/link';
import { useId, useState, useTransition, type FormEvent } from 'react';
import { control, plain, primary } from '@/components/action-form';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { askEbay, askEbayIn, connectEbay, disconnectEbay, putOnEbay } from './actions';
import { PriceField } from './price-field';

export type EbayState = {
  account: { username: string; postalCode: string | null; reconnect: boolean } | null;
  /** On eBay now, put there from here. */
  listing: {
    url: string;
    terms: string;
    ending: boolean;
    error: string | null;
    price: number;
    mail: number | null;
    pickup: boolean;
  } | null;
  /** They have the plan that this is part of. */
  plan: boolean;
};

const MAIL_FIRST = 1500;

export function OwnEbay({
  id,
  ebay,
  words,
  price,
  onDone,
}: {
  id: string;
  ebay: EbayState;
  words: { title: string | null; description: string };
  price: string;
  onDone: (result: ActionResult) => void;
}) {
  const [busy, start] = useTransition();
  const [message, setMessage] = useState<ActionResult>(null);
  const { account } = ebay;
  const run = (action: () => Promise<ActionResult>) => {
    setMessage(null);
    start(async () => setMessage(await action()));
  };

  if (!ebay.plan && !account)
    return (
      <Part>
        <p>
          With Unlimited you connect your own eBay account, and put things up for sale there from
          here. We tell you when they sell.
        </p>
        <Link href="/places/plan" className={`inline-flex items-center self-start ${plain}`}>
          See Unlimited
        </Link>
      </Part>
    );
  if (!account || account.reconnect)
    return (
      <Part>
        <p>
          {account
            ? 'eBay needs you to connect your account again.'
            : 'Connect your own eBay account once, and put things up for sale there from here. eBay pays you, and we tell you when something sells.'}
        </p>
        <p className="text-sm text-muted">
          We add a few rules to that account for mailing, payment and returns. Their names start
          with STOR.IST.
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => run(() => connectEbay(id))}
          className={`self-start ${primary}`}
        >
          {account ? 'Connect again' : 'Connect my eBay account'}
        </button>
        <FormMessage state={message} />
      </Part>
    );
  return (
    <Part>
      <EbayForm
        id={id}
        listing={ebay.listing}
        words={words}
        price={price}
        postalCode={account.postalCode ?? ''}
        onDone={onDone}
      />
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
        Connected as {account.username}.
        <button
          type="button"
          disabled={busy}
          onClick={() => run(disconnectEbay)}
          className="min-h-11 underline"
        >
          Disconnect
        </button>
      </p>
      <FormMessage state={message} />
    </Part>
  );
}

function Part({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-4 flex flex-col gap-3">
      <h3 className="font-semibold">On your own eBay, from here</h3>
      {children}
    </div>
  );
}

function EbayForm({
  id,
  listing,
  words,
  price: firstPrice,
  postalCode,
  onDone,
}: {
  id: string;
  listing: EbayState['listing'];
  words: { title: string | null; description: string };
  price: string;
  postalCode: string;
  onDone: (result: ActionResult) => void;
}) {
  const [busy, start] = useTransition();
  const [problem, setProblem] = useState<string>();
  const [title, setTitle] = useState(words.title ?? '');
  const [text, setText] = useState(words.description || (words.title ?? ''));
  const [price, setPrice] = useState(listing ? priceText(listing.price) : firstPrice);
  const [mailed, setMailed] = useState(listing ? listing.mail !== null : true);
  const [mail, setMail] = useState(priceText(listing?.mail ?? MAIL_FIRST));
  const [pickup, setPickup] = useState(listing?.pickup ?? true);
  const [postal, setPostal] = useState(postalCode);
  // The second step: what eBay asks.
  const [choices, setChoices] = useState<EbayChoices>();
  const [category, setCategory] = useState('');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const cents = parsePrice(price, 100);
  const mailCents = parsePrice(mail, 0);
  const field = useId();

  const guesses = (questions: EbayQuestion[]) =>
    Object.fromEntries(questions.map((q) => [q.name, answers[q.name] ?? q.answer]));

  function next(e: FormEvent) {
    e.preventDefault();
    if (cents == null || (mailed && mailCents == null)) return;
    if (!mailed && !pickup) return setProblem('Choose how the buyer gets it.');
    setProblem(undefined);
    start(async () => {
      const got = await askEbay(id, title);
      if (!got.ok) return setProblem(got.message);
      setChoices(got.value);
      setCategory(got.value.categories[0]!.id);
      setAnswers(guesses(got.value.questions));
    });
  }
  function choose(to: string) {
    setCategory(to);
    setProblem(undefined);
    start(async () => {
      const got = await askEbayIn(id, to);
      if (!got.ok) return setProblem(got.message);
      setChoices((c) => c && { ...c, questions: got.value });
      setAnswers(guesses(got.value));
    });
  }
  function put(e: FormEvent) {
    e.preventDefault();
    if (cents == null) return;
    setProblem(undefined);
    start(async () => {
      const result = await putOnEbay(id, {
        title,
        description: text,
        price: cents,
        mail: mailed ? mailCents : null,
        pickup,
        postalCode: postal,
        categoryId: category,
        answers: Object.fromEntries(
          (choices?.questions ?? []).map((q) => [q.name, answers[q.name] ?? '']),
        ),
      });
      if (result?.ok) onDone(result);
      else setProblem(result?.message);
    });
  }
  const wrong = problem && (
    <p role="alert" className="text-sm text-danger">
      {problem}
    </p>
  );

  if (choices)
    return (
      <form onSubmit={put} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-semibold">Category on eBay</span>
          <select
            value={category}
            disabled={busy}
            onChange={(e) => choose(e.target.value)}
            className={control}
          >
            {choices.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.within ? `${c.name} (${c.within})` : c.name}
              </option>
            ))}
          </select>
        </label>
        {choices.questions.map((q, n) => (
          <label key={q.name} className="flex flex-col gap-1">
            <span className="text-sm font-semibold">{q.name}</span>
            {q.free ? (
              <>
                <input
                  required
                  value={answers[q.name] ?? ''}
                  maxLength={65}
                  list={`${field}-${n}`}
                  onChange={(e) => setAnswers({ ...answers, [q.name]: e.target.value })}
                  className={control}
                />
                <datalist id={`${field}-${n}`}>
                  {q.options.map((o) => (
                    <option key={o} value={o} />
                  ))}
                </datalist>
              </>
            ) : (
              <select
                required
                value={answers[q.name] ?? ''}
                onChange={(e) => setAnswers({ ...answers, [q.name]: e.target.value })}
                className={control}
              >
                <option value="">Choose</option>
                {q.options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            )}
          </label>
        ))}
        <p className="text-sm text-muted">
          It goes on eBay straight away, with its photos, and buyers can buy it. eBay takes a fee
          when it sells. You do not take returns.
        </p>
        {wrong}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy} className={primary}>
            {busy ? 'One moment' : listing ? 'Change it on eBay' : 'Put it on eBay'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setProblem(undefined);
              setChoices(undefined);
            }}
            className={plain}
          >
            Back
          </button>
        </div>
      </form>
    );

  return (
    <form onSubmit={next} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Title</span>
        <input
          required
          maxLength={80}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={control}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Description</span>
        <textarea
          required
          rows={6}
          maxLength={3500}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={`${control} py-2`}
        />
        <span className="text-sm text-muted">Read it first, because your own notes are in it.</span>
      </label>
      <PriceField label="Price" text={price} onChange={setPrice} min={100} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">How the buyer gets it</legend>
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            checked={mailed}
            onChange={(e) => setMailed(e.target.checked)}
            className="size-5"
          />
          I mail it, anywhere in Canada
        </label>
        {mailed && (
          <PriceField
            label="What the buyer pays for mailing"
            text={mail}
            onChange={setMail}
            min={0}
          />
        )}
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            checked={pickup}
            onChange={(e) => setPickup(e.target.checked)}
            className="size-5"
          />
          They come and get it
        </label>
      </fieldset>
      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Your postal code</span>
        <input
          required
          autoComplete="postal-code"
          maxLength={7}
          value={postal}
          onChange={(e) => setPostal(e.target.value)}
          className={`${control} w-32 uppercase`}
        />
        <span className="text-sm text-muted">
          eBay shows buyers roughly where it is, not your address.
        </span>
      </label>
      {wrong}
      <button type="submit" disabled={busy} className={`self-start ${primary}`}>
        {busy ? 'One moment' : 'Next'}
      </button>
    </form>
  );
}
