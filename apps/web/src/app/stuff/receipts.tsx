'use client';
// The receipts of a thing: to open, add and remove. Straight between the browser and storage, like photos.
import { isPdf, MOST_RECEIPTS, removeReceipt } from '@storage/api';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PhotoButton } from '@/components/add-photo';
import { danger, plain } from '@/components/button-styles';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { errorMessage } from '@/lib/errors';
import { uploadReceipt } from '@/lib/photos';
import { createClient } from '@/lib/supabase/client';

type Receipt = { id: string; storage_path: string; url?: string };

export function Receipts({
  itemId,
  receipts,
  canChange,
}: {
  itemId: string;
  receipts: Receipt[];
  canChange: boolean;
}) {
  const router = useRouter();
  /** The one they may want to remove. */
  const [removing, setRemoving] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ActionResult>(null);

  async function remove(receipt: Receipt) {
    setBusy(true);
    setProblem(null);
    try {
      await removeReceipt(createClient(), receipt);
      setRemoving(undefined);
      router.refresh();
    } catch (e) {
      setProblem({ ok: false, message: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {canChange && (
        <p className="text-sm text-muted">
          For an insurance claim. Only you and who you share this with can see them.
        </p>
      )}
      <ul className="mt-2 divide-y divide-line empty:hidden">
        {receipts.map((r, i) => {
          const name = `Receipt ${i + 1}${isPdf(r.storage_path) ? ' (PDF)' : ''}`;
          return (
            <li key={r.id} className="flex flex-wrap items-center gap-3 py-2">
              {r.url ? (
                <a
                  href={r.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 flex-1 items-center font-semibold underline"
                >
                  {name}
                </a>
              ) : (
                <span className="flex-1">{name}</span>
              )}
              {canChange &&
                (removing === r.id ? (
                  <div
                    role="group"
                    aria-label={`Remove receipt ${i + 1}?`}
                    className="flex flex-wrap items-center gap-3"
                  >
                    <p className="text-sm">We do not keep a copy.</p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void remove(r)}
                      className={danger}
                    >
                      Yes, remove it
                    </button>
                    <button
                      type="button"
                      autoFocus
                      onClick={() => setRemoving(undefined)}
                      className={plain}
                    >
                      Keep it
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    aria-label={`Remove receipt ${i + 1}`}
                    onClick={() => setRemoving(r.id)}
                    className={plain}
                  >
                    Remove
                  </button>
                ))}
            </li>
          );
        })}
      </ul>
      <FormMessage state={problem} />
      {canChange && receipts.length < MOST_RECEIPTS && (
        <PhotoButton
          send={(file) => uploadReceipt(itemId, file)}
          label="Add a picture or PDF"
          name="A receipt"
          of="a receipt"
          done="Receipt added."
          camera="Photograph a receipt"
          accept="image/*,application/pdf"
        />
      )}
    </>
  );
}
