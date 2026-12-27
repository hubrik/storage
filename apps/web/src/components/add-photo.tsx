'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState, type ComponentProps } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { errorMessage } from '@/lib/errors';
import { uploadMyPhoto, uploadShopPhoto } from '@/lib/photos';

/** A button that takes a picture from the computer or phone and puts it with a thing. */
export function AddPhoto({
  itemId,
  shop,
  ...rest
}: Omit<ComponentProps<typeof PhotoButton>, 'send'> & {
  itemId: string;
  /** Staff's photo for the shop. Left out: a customer's own. */
  shop?: boolean;
}) {
  return (
    <PhotoButton
      {...rest}
      send={(file) => (shop ? uploadShopPhoto : uploadMyPhoto)(itemId, file)}
    />
  );
}

export function PhotoButton({
  send,
  label,
  name,
  of,
  done,
}: {
  send: (file: File) => Promise<void>;
  label: string;
  /** What the file field is called. */
  name: string;
  /** Which thing, when several are on one page. */
  of?: string;
  done: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<ActionResult>(null);

  async function add(file: File) {
    setBusy(true);
    setState(null);
    try {
      await send(file);
      setState({ ok: true, message: done });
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
        aria-label={name}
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
        {busy ? 'Adding…' : label}
        {of && <span className="sr-only"> of {of}</span>}
      </button>
      <FormMessage state={state} />
    </div>
  );
}
