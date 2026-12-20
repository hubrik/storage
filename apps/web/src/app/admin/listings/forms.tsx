'use client';
import { useActionState, useState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { done, facebookSale, posted, retry } from './actions';

const input = 'min-h-10 rounded-lg border border-line-strong bg-white px-2 text-sm';
const button =
  'min-h-10 rounded-lg bg-ink px-3 text-sm font-semibold text-white disabled:opacity-60';
const quiet =
  'min-h-10 rounded-lg border border-line-strong bg-white px-3 text-sm font-semibold disabled:opacity-60';

export function RetryButton({ listingId, label }: { listingId: string; label: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(retry, null);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="listing_id" value={listingId} />
      <button type="submit" disabled={pending} className={button} aria-label={`Retry ${label}`}>
        Retry
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function CopyButton({ text, what }: { text: string; what: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={quiet}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? 'Copied' : `Copy ${what}`}
    </button>
  );
}

export function PostedForm({ listingId, title }: { listingId: string; title: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(posted, null);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="listing_id" value={listingId} />
      <label className="sr-only" htmlFor={`url-${listingId}`}>
        Facebook post address for {title}
      </label>
      <input
        id={`url-${listingId}`}
        name="url"
        type="url"
        required
        placeholder="https://www.facebook.com/…"
        className={`${input} w-72`}
      />
      <button type="submit" disabled={pending} className={button}>
        Save post address
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function DoneButton({ listingId, label }: { listingId: string; label: string }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(done, null);
  return (
    <form action={action} className="flex items-center gap-2">
      <input type="hidden" name="listing_id" value={listingId} />
      <button type="submit" disabled={pending} className={button}>
        {label}
      </button>
      <FormMessage state={state} />
    </form>
  );
}

export function FacebookSaleForm({ items }: { items: { id: string; title: string }[] }) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(facebookSale, null);
  const [saleId, setSaleId] = useState(() => crypto.randomUUID());
  return (
    <form
      action={async (form) => {
        await action(form);
        setSaleId(crypto.randomUUID());
      }}
      className="grid gap-3 sm:grid-cols-4"
    >
      <input type="hidden" name="sale_id" value={saleId} />
      <label className="flex flex-col gap-1 text-sm font-semibold sm:col-span-2">
        Thing
        <select name="item_id" required className={input}>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.title}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Price agreed ($)
        <input name="price" required inputMode="decimal" className={input} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Buyer&apos;s name
        <input name="buyer_name" required className={input} />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Buyer&apos;s phone
        <input name="buyer_phone" className={input} />
      </label>
      <div className="flex items-end gap-3 sm:col-span-3">
        <button type="submit" disabled={pending || items.length === 0} className={button}>
          Record Facebook sale
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
