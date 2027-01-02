'use client';
import {
  pricesFromEstimate,
  suggestDetails,
  suggestedPrices,
  type Category,
  type Suggestion,
} from '@storage/api';
import {
  BOUGHT_EXAMPLE,
  BOUGHT_PROBLEM,
  conditionInfo,
  formatCents,
  ITEM_CONDITIONS,
  itemConditionSchema,
  makeText,
  parsePrice,
  priceText,
  readBought,
} from '@storage/core';
import { startTransition, useState, useTransition, type ReactNode } from 'react';
import { control, Field, plain, primary } from '@/components/action-form';
import { CategorySelects } from '@/components/category-selects';
import { AiQuestion } from '@/components/ai-help';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { errorMessage } from '@/lib/errors';
import { createClient } from '@/lib/supabase/client';
import { saveDetails } from './actions';
import { PriceField } from './price-field';

export type Details = {
  title: string;
  description: string;
  category: string;
  kind: string;
  brand: string;
  model: string;
  color: string;
  condition: string;
  conditionNote: string;
  /** As typed. Empty: no price. */
  price: string;
  /** The least they would take, as typed. */
  lowest: string;
  /** What it costs to buy again, as typed. */
  replacement: string;
  serial: string;
  /** When they bought it, as typed. */
  bought: string;
};
type Props = {
  id: string;
  details: Details;
  categories: Category[];
  minPrice: number;
  /** We have checked it for the shop: only the name and notes are still theirs to change. */
  checked: boolean;
  /** Not for a thing that is for sale, whose price is under Sell it. */
  priced: boolean;
  /** In a place of their own, where there are no buyers. */
  own: boolean;
  /** What we think it would sell for, in cents. */
  estimate: number | null;
  canSuggest: boolean;
  /** What they said to AI. Null: not asked yet. */
  aiAllowed: boolean | null;
};

/** What is known about a thing, until its owner wants to change it. */
export function ThingDetails({ children, ...form }: Props & { children: ReactNode }) {
  /** What the form starts with, while it is open. */
  const [start, setStart] = useState<Details>();
  const [message, setMessage] = useState<ActionResult>(null);
  function open(details: Details) {
    setMessage(null);
    setStart(details);
  }
  if (start)
    return (
      <DetailsForm
        {...form}
        start={start}
        onClose={(result) => {
          setMessage(result);
          setStart(undefined);
        }}
      />
    );
  return (
    <div className="flex flex-col items-start gap-4">
      <AskAi {...form} now={form.details} onUse={open} />
      {children}
      <FormMessage state={message} />
      <button type="button" onClick={() => open(form.details)} className={plain}>
        Change the details
      </button>
    </div>
  );
}

// The least we sell for says nothing about a thing at home.
const leastFor = ({ own, minPrice }: Pick<Props, 'own' | 'minPrice'>) => (own ? 100 : minPrice);

/** The details with what the AI saw in the photos filled in. */
function fillIn(d: Details, s: Suggestion, form: Omit<Props, 'details'>): Details {
  const prices = form.priced ? suggestedPrices(s.price, leastFor(form)) : null;
  return {
    ...d,
    title: s.title,
    // Notes they wrote themselves are never replaced.
    description: d.description.trim() ? d.description : s.description,
    ...(form.checked
      ? {}
      : {
          // A kind belongs to one category.
          ...(s.category && s.category.slug !== d.category
            ? { category: s.category.slug, kind: '' }
            : {}),
          brand: s.brand ?? d.brand,
          model: s.model ?? d.model,
          color: s.color ?? d.color,
          condition: s.condition ?? d.condition,
          conditionNote: d.conditionNote.trim() ? d.conditionNote : (s.marks ?? ''),
        }),
    ...(s.replacement != null ? { replacement: priceText(s.replacement) } : {}),
    ...(prices ? { price: priceText(prices.listPrice), lowest: priceText(prices.floorPrice) } : {}),
  };
}

/** Offers to look at the photos, or asks first whether AI may. */
function AskAi({
  now,
  onUse,
  ...form
}: Props & { now: Details; onUse: (filled: Details) => void }) {
  if (!form.canSuggest) return null;
  if (!form.aiAllowed) return <AiQuestion allowed={form.aiAllowed} />;
  return (
    <Suggest
      id={form.id}
      minPrice={form.minPrice}
      own={form.own}
      hasNotes={!!now.description.trim()}
      onUse={(s) => onUse(fillIn(now, s, form))}
    />
  );
}

function DetailsForm({
  start,
  onClose,
  ...form
}: Props & { start: Details; onClose: (result: ActionResult) => void }) {
  const { id, details, categories, checked, priced, own } = form;
  const [d, setD] = useState(start);
  const [error, setError] = useState<ActionResult>(null);
  const [busy, startSaving] = useTransition();
  const set = (part: Partial<Details>) => setD((now) => ({ ...now, ...part }));
  const text = (key: keyof Details) => ({
    value: d[key],
    onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value }),
  });
  const condition = itemConditionSchema.safeParse(d.condition).data ?? null;
  const least = leastFor(form);
  const hasPrices = priced && !checked;
  // A price from before the minimum went up may stay as it is.
  const minOf = (was: string) => Math.min(least, parsePrice(was, 0) ?? least);
  const [min, minLowest] = [minOf(details.price), minOf(details.lowest)];
  const price = parsePrice(d.price, min);
  const lowest = parsePrice(d.lowest, minLowest);
  const tooHigh = price != null && lowest != null && lowest > price;
  const badPrice =
    hasPrices &&
    (tooHigh ||
      (price == null && d.price.trim() !== '') ||
      (lowest == null && d.lowest.trim() !== ''));
  const replacement = parsePrice(d.replacement, 0);
  const badReplacement = replacement == null && d.replacement.trim() !== '';
  const bought = readBought(d.bought);
  const badBought = bought === null && d.bought.trim() !== '';
  const guess = pricesFromEstimate(form.estimate, least);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (badPrice || badReplacement || badBought) return;
        setError(null);
        startSaving(async () => {
          const result = await saveDetails({
            id,
            title: d.title,
            description: d.description,
            category: d.category || null,
            kind: d.kind || null,
            brand: d.brand,
            model: d.model,
            color: d.color,
            condition,
            conditionNote: d.conditionNote,
            replacementCost: replacement,
            serialNumber: d.serial,
            bought,
            ...(hasPrices
              ? {
                  askingPrice: price,
                  // Left alone when it is not changed. Zero empties it.
                  ...(d.lowest !== details.lowest ? { lowestPrice: lowest ?? 0 } : {}),
                }
              : {}),
          });
          // In a transition of its own: the form closes when the page has the new details.
          startTransition(() => (result?.ok ? onClose(result) : setError(result)));
        });
      }}
      aria-label="Change the details"
      className="flex flex-col gap-4"
    >
      <AskAi {...form} now={d} onUse={setD} />
      <Field label="Name" maxLength={120} required autoComplete="off" {...text('title')} />
      {!checked && (
        <>
          <CategorySelects
            categories={categories}
            category={d.category}
            kind={d.kind}
            onChange={set}
          />
          <Field label="Brand" maxLength={60} autoComplete="off" {...text('brand')} />
          <Field label="Model" maxLength={80} autoComplete="off" {...text('model')} />
          <Field label="Colour" maxLength={60} autoComplete="off" {...text('color')} />
          <div>
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Condition
              <select className={control} {...text('condition')}>
                <option value="">Not chosen yet</option>
                {ITEM_CONDITIONS.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            {condition && (
              <p className="mt-1 text-sm text-muted">{conditionInfo(condition).meaning}</p>
            )}
          </div>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Marks and faults
            <textarea
              maxLength={500}
              rows={2}
              placeholder="Scratches, dents, missing parts"
              className={`${control} py-2`}
              {...text('conditionNote')}
            />
          </label>
          {priced && (
            <>
              <PriceField
                label="Asking price"
                text={d.price}
                onChange={(next) => set({ price: next })}
                min={min}
                guess={guess?.listPrice}
                optional
              />
              <div>
                <PriceField
                  label="Lowest price"
                  text={d.lowest}
                  onChange={(next) => set({ lowest: next })}
                  min={minLowest}
                  guess={guess ? Math.min(guess.floorPrice, price ?? Infinity) : undefined}
                  optional
                />
                {tooHigh && (
                  <p role="alert" className="mt-1 text-sm text-danger">
                    This cannot be above the asking price.
                  </p>
                )}
                <p className="mt-1 text-sm text-muted">
                  {guess &&
                    (!d.price.trim() || !d.lowest.trim()) &&
                    'Prices in grey are our estimate. Type your own to change them. '}
                  What you would ask for it, and the least you would take.
                  {!own && ' It is not for sale until you choose Sell it.'}
                </p>
              </div>
            </>
          )}
        </>
      )}
      <div>
        <PriceField
          label="Replacement cost"
          text={d.replacement}
          onChange={(next) => set({ replacement: next })}
          min={0}
          optional
        />
        <p className="mt-1 text-sm text-muted">
          What it would cost to buy it again, new. Buyers never see this.
        </p>
      </div>
      <Field label="Serial number" maxLength={80} autoComplete="off" {...text('serial')} />
      <div>
        <Field
          label="When you bought it"
          maxLength={40}
          autoComplete="off"
          placeholder={BOUGHT_EXAMPLE}
          aria-invalid={badBought || undefined}
          {...text('bought')}
        />
        {badBought && (
          <p role="alert" className="mt-1 text-sm text-danger">
            {BOUGHT_PROBLEM}
          </p>
        )}
        <p className="mt-1 text-sm text-muted">
          These two are for an insurance claim. Only you and who you share this with can see them.
        </p>
      </div>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        {own ? 'Notes' : 'Notes for buyers'}
        <textarea
          maxLength={2000}
          rows={4}
          placeholder={
            own ? 'Size, age, anything to remember' : 'Size, age, anything a buyer should know'
          }
          className={`${control} py-2`}
          {...text('description')}
        />
      </label>
      <FormMessage state={error} />
      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={busy || badPrice || badReplacement || badBought}
          className={primary}
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={() => onClose(null)} className={plain}>
          Leave it as it was
        </button>
      </div>
    </form>
  );
}

/** What Claude sees in the photos, to look over before it goes in the form. */
function Suggest({
  id,
  minPrice,
  own,
  hasNotes,
  onUse,
}: {
  id: string;
  minPrice: number;
  own: boolean;
  hasNotes: boolean;
  onUse: (s: Suggestion) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [s, setSuggestion] = useState<Suggestion>();

  async function look() {
    setBusy(true);
    setError(undefined);
    try {
      setSuggestion(await suggestDetails(createClient(), id));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (!s)
    return (
      <div className="flex flex-col items-start gap-2">
        <button type="button" disabled={busy} onClick={() => void look()} className={plain}>
          {busy ? 'Looking at the photo…' : 'Suggest from the photo'}
        </button>
        <p className="text-sm text-muted">
          Fills in the price, replacement cost, condition and more for you to check. Sends the
          photos of this thing to an AI service (Anthropic).
        </p>
        <FormMessage state={error ? { ok: false, message: error } : null} />
      </div>
    );

  const make = (brand: string | null, model: string | null) =>
    makeText({ brand: brand ?? undefined, model: model ?? undefined });
  const guess = [
    s.category?.name,
    make(s.brand, s.model),
    s.color,
    s.condition && `${conditionInfo(s.condition).label} condition`,
  ].filter(Boolean);
  // Recognised, not read: shown so they can check, and never filled in for them.
  const maybe = make(s.maybe_brand, s.maybe_model);
  return (
    <div role="status" className="flex flex-col gap-2 rounded-xl bg-green-tint p-4">
      <p className="font-semibold">{s.title}</p>
      <p>{s.description}</p>
      {guess.length > 0 && <p>{guess.join(' · ')}</p>}
      {s.marks && <p>Marks: {s.marks}</p>}
      {maybe && <p>Maybe {maybe}. We could not read that on it, so we do not fill it in.</p>}
      {s.price && (
        <p>
          Might sell for {formatCents(s.price.low)} to {formatCents(s.price.ask)}.
          {!own &&
            s.price.ask < minPrice &&
            ` We sell things for ${formatCents(minPrice)} or more, so it may be better as part of a lot.`}
        </p>
      )}
      {s.replacement != null && <p>Costs about {formatCents(s.replacement)} to buy again, new.</p>}
      <p className="text-sm">
        This is a guess from the photo. Check it before you {own ? 'use it' : 'sell'}.
        {hasNotes && ' Your own notes stay as they are.'}
      </p>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => {
            onUse(s);
            setSuggestion(undefined);
          }}
          className={primary}
        >
          Use this
        </button>
        <button type="button" onClick={() => setSuggestion(undefined)} className={plain}>
          No thanks
        </button>
      </div>
    </div>
  );
}
