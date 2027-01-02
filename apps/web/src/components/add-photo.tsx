'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState, type ChangeEvent, type ComponentProps } from 'react';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { errorMessage } from '@/lib/errors';
import { uploadMyPhoto, uploadShopPhoto } from '@/lib/photos';

const button =
  'min-h-11 rounded-lg border border-line-strong bg-white px-4 font-semibold disabled:opacity-60';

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
  camera,
  accept = 'image/*',
}: {
  send: (file: File) => Promise<void>;
  label: string;
  /** What the file field is called. */
  name: string;
  /** Which thing, when several are on one page. */
  of?: string;
  done: string;
  /** On a phone or tablet, also a button that opens its camera, and what that is called. */
  camera?: boolean | string;
  /** Which files may be picked. */
  accept?: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const lens = useRef<HTMLInputElement>(null);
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

  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    // Cleared so that picking the same picture again, after a failure, still counts.
    e.target.value = '';
    if (file) void add(file);
  };

  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <input
        ref={input}
        type="file"
        accept={accept}
        aria-label={name}
        className="sr-only"
        tabIndex={-1}
        onChange={picked}
      />
      {camera && (
        // A computer has no camera to open this way, and would show the same files twice.
        <span className="hidden pointer-coarse:block">
          <input
            ref={lens}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label={camera === true ? 'From the camera' : camera}
            className="sr-only"
            tabIndex={-1}
            onChange={picked}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => lens.current?.click()}
            className={button}
          >
            {camera === true ? 'Take a photo' : camera}
          </button>
        </span>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className={button}
      >
        {busy ? 'Adding…' : label}
        {of && <span className="sr-only"> of {of}</span>}
      </button>
      <FormMessage state={state} />
    </div>
  );
}
