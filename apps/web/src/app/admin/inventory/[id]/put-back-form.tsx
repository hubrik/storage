'use client';
import { useActionState, useRef } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { errorMessage } from '@/lib/errors';
import { uploadShopPhoto } from '@/lib/shop-photo';
import { putBack } from './actions';

/** For a thing a buyer returned: it has no place and no label until staff put it away. */
export function PutBackForm({ id }: { id: string }) {
  // A wrong code after the photo went up: the next try must not add the same photo again.
  const saved = useRef<string>(undefined);
  const [state, action, pending] = useActionState<ActionResult, FormData>(async (prev, form) => {
    const photo = form.get('photo');
    form.delete('photo');
    if (photo instanceof File && photo.size > 0) {
      const key = `${photo.name}:${photo.size}:${photo.lastModified}`;
      if (saved.current !== key) {
        try {
          await uploadShopPhoto(id, photo);
        } catch (e) {
          return { ok: false, message: `The photo was not saved. ${errorMessage(e)}` };
        }
        saved.current = key;
      }
    }
    const result = await putBack(prev, form);
    return result && !result.ok && saved.current
      ? {
          ok: false,
          message: `${(result.message ?? 'Not put back').replace(/\.$/, '')}. The photo is saved.`,
        }
      : result;
  }, null);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="id" value={id} />
      <p className="text-sm">
        A buyer returned this. Put it in a bin, or on a shelf or floor spot. Out of a bin it needs
        its own new label.
      </p>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Bin, shelf or spot label
        <input
          name="container"
          required
          autoComplete="off"
          className="min-h-11 rounded-lg border border-line-strong px-3 font-mono font-normal uppercase"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        New label for the thing (for a shelf or spot)
        <input
          name="label"
          autoComplete="off"
          className="min-h-11 rounded-lg border border-line-strong px-3 font-mono font-normal uppercase"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-semibold">
        New photo of it
        <span className="font-normal text-muted">
          It may not look the way it did. Shoppers see this if it goes back up for sale.
        </span>
        <input
          type="file"
          name="photo"
          accept="image/*"
          className="min-h-11 rounded-lg border border-line-strong bg-white p-2 font-normal"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 self-start rounded-lg bg-ink px-4 font-semibold text-white disabled:opacity-60"
      >
        {pending ? 'Putting back…' : 'Put back'}
      </button>
      <FormMessage state={state} />
    </form>
  );
}
