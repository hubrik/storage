'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { errorMessage } from '@/lib/errors';
import { uploadShopPhoto } from '@/lib/shop-photo';

export function AddShopPhoto({ itemId, forSale }: { itemId: string; forSale: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<ActionResult>(null);

  async function add(file: File) {
    setBusy(true);
    setState(null);
    try {
      await uploadShopPhoto(itemId, file);
      setState({
        ok: true,
        message: forSale
          ? 'Photo added. It shows in the shop within a minute or so.'
          : 'Photo added. It shows in the shop once this is for sale.',
      });
      router.refresh();
    } catch (e) {
      setState({ ok: false, message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <input
        ref={input}
        type="file"
        accept="image/*"
        aria-label="Shop photo"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Cleared so that picking the same picture again, after a failure, still counts.
          e.target.value = '';
          if (file) void add(file);
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className="min-h-11 rounded-lg border border-line-strong bg-white px-4 font-semibold disabled:opacity-60"
      >
        {busy ? 'Adding…' : 'Add shop photo'}
      </button>
      <FormMessage state={state} />
    </div>
  );
}
