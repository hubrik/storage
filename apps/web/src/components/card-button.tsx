'use client';
import { startCardSetup, type StripeReturn } from '@storage/api';
import { plain, primary } from '@/components/action-form';
import { FormMessage } from '@/components/form-message';
import { createClient } from '@/lib/supabase/client';
import { useStripePage } from '@/lib/use-stripe-page';

/** To Stripe's page for a card, and back to the page this is on. */
export function CardButton({ from, change }: { from: StripeReturn; change?: boolean }) {
  const { busy, error, open } = useStripePage();
  return (
    <div className="mt-3 flex flex-col items-start gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => void open(() => startCardSetup(createClient(), from))}
        className={change ? plain : primary}
      >
        {busy ? 'Opening Stripe…' : change ? 'Change card' : 'Add a card'}
      </button>
      <FormMessage state={error ? { ok: false, message: error } : null} />
    </div>
  );
}
