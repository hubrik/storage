'use client';
import { suggestDetails, suggestedPrices, type Category, type Suggestion } from '@storage/api';
import {
  conditionInfo,
  formatCents,
  ITEM_CONDITIONS,
  itemConditionSchema,
  makeText,
  parsePrice,
  priceText,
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
  /** What it costs to buy again, as typed. */
  replacement: string;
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
  canSuggest: boolean;
  /** What they said to AI. Null: not asked yet. */
  aiAllowed: boolean | null;
};

/** What is known about a thing, until its owner wants to change it. */
export function ThingDetails({ children, ...form }: Props & { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<ActionResult>(null);
  if (open)
    return (
      <DetailsForm
        {...form}
        onClose={(result) => {
          setMessage(result);
          setOpen(false);
        }}
      />
    );
  return (
    <div className="flex flex-col items-start gap-3">
      {children}
      <FormMessage state={message} />
      <button
        type="button"
        onClick={() => {
          setMessage(null);
          setOpen(true);
        }}
        className={plain}
      >
        Change the details
      </button>
    </div>
  );
}

function DetailsForm({
  id,
  details,
  categories,
  minPrice,
  checked,
  priced,
  own,
  canSuggest,
  aiAllowed,
  onClose,
}: Props & { onClose: (result: ActionResult) => void }) {
  const [d, setD] = useState(details);
  // Comes with a suggested price, and is not on the form: selling asks for it.
  const [lowest, setLowest] = useState<number>();
  const [error, setError] = useState<ActionResult>(null);
  const [busy, startSaving] = useTransition();
  const set = (part: Partial<Details>) => setD((now) => ({ ...now, ...part }));
  const text = (key: keyof Details) => ({
    value: d[key],
    onChange: (e: { target: { value: string } }) => set({ [key]: e.target.value }),
  });
  const condition = itemConditionSchema.safeParse(d.condition).data ?? null;
  // The least we sell for says nothing about a thing at home.
  const least = own ? 100 : minPrice;
  // A price from before the minimum went up may stay as it is.
  const min = Math.min(least, parsePrice(details.price, 0) ?? least);
  const price = parsePrice(d.price, min);
  const badPrice = priced && !checked && price == null && d.price.trim() !== '';
  const replacement = parsePrice(d.replacement, 0);
  const badReplacement = replacement == null && d.replacement.trim() !== '';

  function apply(s: Suggestion) {
    const prices = priced ? suggestedPrices(s.price, least) : null;
    set({
      title: s.title,
      // Notes they wrote themselves are never replaced.
      ...(d.description.trim() ? {} : { description: s.description }),
      ...(checked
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
            ...(d.conditionNote.trim() ? {} : { conditionNote: s.marks ?? '' }),
          }),
      ...(s.replacement != null ? { replacement: priceText(s.replacement) } : {}),
      ...(prices ? { price: priceText(prices.listPrice) } : {}),
    });
    if (prices) setLowest(prices.floorPrice);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (badPrice || badReplacement) return;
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
            ...(priced ? { askingPrice: price, lowestPrice: price == null ? null : lowest } : {}),
          });
          // In a transition of its own: the form closes when the page has the new details.
          startTransition(() => (result?.ok ? onClose(result) : setError(result)));
        });
      }}
      className="flex flex-col gap-4 rounded-xl border border-line bg-white p-5"
    >
      <h2 className="font-display text-xl font-bold">Change the details</h2>
      {canSuggest && !aiAllowed && <AiQuestion about="suggest" allowed={aiAllowed} />}
      {canSuggest && aiAllowed && (
        <Suggest
          id={id}
          minPrice={minPrice}
          own={own}
          hasNotes={!!d.description.trim()}
          onUse={apply}
        />
      )}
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
            <div>
              <PriceField
                label="Asking price"
                text={d.price}
                onChange={(next) => {
                  set({ price: next });
                  setLowest(undefined);
                }}
                min={min}
                optional
              />
              <p className="mt-1 text-sm text-muted">
                What you would ask for it.{!own && ' It is not for sale until you choose Sell it.'}
              </p>
            </div>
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
        <button type="submit" disabled={busy || badPrice || badReplacement} className={primary}>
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
