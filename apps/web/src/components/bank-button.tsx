'use client';
import { startPayoutOnboarding } from '@storage/api';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useStripePage } from '@/lib/use-stripe-page';
import { plain } from './button-styles';
import { FormMessage } from './form-message';

/** To Stripe's page for the bank account a host is paid on, and back to the hosting page. */
export function BankButton() {
  const router = useRouter();
  const { busy, error, open } = useStripePage();
  return (
    <div className="mt-2 flex flex-col items-start gap-2">
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void open(async () => {
            const bank = await startPayoutOnboarding(createClient(), 'places/host');
            if (!bank.ready) return bank.url;
            router.refresh();
          })
        }
        className={plain}
      >
        {busy ? 'Opening Stripe…' : 'Add your bank account'}
      </button>
      <FormMessage state={error ? { ok: false, message: error } : null} />
    </div>
  );
}
