'use client';
import type { Category } from '@storage/api';
import { useActionState } from 'react';
import { CategoryFields } from '@/components/category-selects';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { saveItemDetails } from './actions';

type Props = {
  id: string;
  title: string | null;
  description: string | null;
  size: string | null;
  category: string | null;
  kind: string | null;
  /** The AI chose the category. */
  byAi: boolean;
  categories: Category[];
};

export function DetailsForm({ id, title, description, size, byAi, categories, ...was }: Props) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(saveItemDetails, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Title
        <input
          name="title"
          defaultValue={title ?? ''}
          maxLength={120}
          className="min-h-11 rounded-lg border border-line-strong px-3 font-normal"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Description
        <textarea
          name="description"
          defaultValue={description ?? ''}
          rows={4}
          className="rounded-lg border border-line-strong p-3 font-normal"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Size
        <select
          name="size_category"
          defaultValue={size ?? ''}
          className="min-h-11 rounded-lg border border-line-strong px-3 font-normal"
        >
          <option value="">Not set</option>
          <option value="small">Small (shares the bin label)</option>
          <option value="medium">Medium</option>
          <option value="large">Large</option>
          <option value="oversized">Oversized (needs a locker or spot)</option>
        </select>
      </label>
      <input type="hidden" name="was_category" value={was.category ?? ''} />
      <input type="hidden" name="was_kind" value={was.kind ?? ''} />
      <CategoryFields categories={categories} {...was} />
      {byAi && (
        <p className="text-sm text-muted">The AI chose this category from the name or photo.</p>
      )}
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded-lg bg-ink px-4 font-semibold text-white disabled:opacity-60"
        >
          {pending ? 'Saving…' : 'Save details'}
        </button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
