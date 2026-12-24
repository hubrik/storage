'use client';
import type { Category, ListingDraft } from '@storage/api';
import { ITEM_CONDITIONS } from '@storage/core';
import { startTransition, useActionState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { saveListing } from './actions';

const input = 'min-h-11 rounded-lg border bg-white px-3 font-normal';
const label = 'flex flex-col gap-1 text-sm font-semibold';

const SIDES = [
  ['width_cm', 'Width'],
  ['depth_cm', 'Depth'],
  ['height_cm', 'Height'],
] as const;

export function ListingForm({
  draft,
  categories,
}: {
  draft: ListingDraft;
  categories: Category[];
}) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(saveListing, null);
  const listed = draft.listed_at != null;
  return (
    <form
      // Not `action`: React empties a form after its action, which would lose what was typed
      // whenever something is still missing.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
        startTransition(() => action(data));
      }}
      className="flex flex-col gap-5"
    >
      <input type="hidden" name="id" value={draft.id} />
      <label className={label}>
        Name
        <input name="title" defaultValue={draft.title ?? ''} maxLength={120} className={input} />
      </label>
      <label className={label}>
        Notes for buyers
        <textarea
          name="description"
          defaultValue={draft.description ?? ''}
          rows={4}
          maxLength={4000}
          className="rounded-lg border bg-white p-3 font-normal"
        />
      </label>
      <div className="grid gap-5 sm:grid-cols-2">
        <label className={label}>
          Category
          <select name="category" defaultValue={draft.category ?? ''} className={input}>
            <option value="">Pick one</option>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Brand, if it has one
          <input name="brand" defaultValue={draft.brand ?? ''} maxLength={60} className={input} />
        </label>
        <label className={label}>
          Model, if you can read it
          <input name="model" defaultValue={draft.model ?? ''} maxLength={80} className={input} />
        </label>
        <label className={label}>
          Colour
          <input name="color" defaultValue={draft.color ?? ''} maxLength={60} className={input} />
        </label>
      </div>
      <fieldset>
        <legend className="text-sm font-semibold">Condition</legend>
        <div className="mt-1 grid gap-2 sm:grid-cols-2">
          {ITEM_CONDITIONS.map((c) => (
            <label
              key={c.key}
              className="flex min-h-11 cursor-pointer gap-3 rounded-lg border border-field bg-white p-3 has-checked:border-green has-checked:bg-green-tint"
            >
              <input
                type="radio"
                name="condition"
                value={c.key}
                defaultChecked={draft.condition === c.key}
                className="mt-0.5 size-5 shrink-0 accent-green"
              />
              <span className="text-sm">
                <span className="block font-semibold">{c.label}</span>
                {c.meaning}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className={label}>
        Marks, faults and missing parts
        <textarea
          name="condition_note"
          defaultValue={draft.condition_note ?? ''}
          rows={2}
          maxLength={500}
          className="rounded-lg border bg-white p-3 font-normal"
        />
        <span className="font-normal text-muted">
          Say what a buyer would want to know before the drive over.
        </span>
      </label>
      <fieldset>
        <legend className="text-sm font-semibold">Measurements in centimetres</legend>
        <div className="mt-1 grid grid-cols-3 gap-3">
          {SIDES.map(([name, side]) => (
            <label key={name} className="flex flex-col gap-1 text-sm">
              {side}
              <input
                name={name}
                inputMode="decimal"
                defaultValue={draft[name] ?? ''}
                className={`${input} w-full`}
              />
            </label>
          ))}
        </div>
      </fieldset>
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-3">
        {!listed && (
          <button
            type="submit"
            name="intent"
            value="list"
            disabled={pending}
            className="min-h-12 rounded-xl bg-green px-5 font-semibold text-white disabled:opacity-60"
          >
            Put it in the shop
          </button>
        )}
        <button
          type="submit"
          name="intent"
          value="save"
          disabled={pending}
          className={`min-h-12 rounded-xl px-5 font-semibold disabled:opacity-60 ${
            listed ? 'bg-green text-white' : 'border border-field bg-white'
          }`}
        >
          {listed ? 'Save changes' : 'Save for later'}
        </button>
      </div>
    </form>
  );
}
