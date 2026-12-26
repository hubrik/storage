'use client';
import { ActionError, requestPayout, startPayoutOnboarding } from '@storage/api';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { primary } from '@/components/action-form';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { createClient } from '@/lib/supabase/client';
import { useStripePage } from '@/lib/use-stripe-page';

const BACK = {
  done: 'Your bank details are with Stripe. Press the button to ask for your money.',
  retry: 'That Stripe page had expired. Press the button to go on.',
};

/** Asks for everything that can be paid out. The first time, it goes to Stripe for a bank account. */
export function PayoutButton({
  amount,
  bankReady,
  back,
}: {
  amount: string;
  bankReady: boolean;
  /** How they came back from Stripe. */
  back?: 'done' | 'retry';
}) {
  const router = useRouter();
  const { busy, error, open } = useStripePage();
  const [message, setMessage] = useState<ActionResult>(
    back && !bankReady ? { ok: true, message: BACK[back] } : null,
  );
  // Back from Stripe: look whether that was enough before sending them there again.
  const [look, setLook] = useState(back === 'done');
  // One for this page, so that pressing again after a lost answer does not ask twice.
  const payoutId = useRef<string>(undefined);

  const pay = () =>
    open(async () => {
      setMessage(null);
      const db = createClient();
      if (!bankReady) {
        const bank = await startPayoutOnboarding(db, 'money');
        if (!bank.ready && look) {
          setLook(false);
          setMessage({
            ok: false,
            message:
              'Stripe is still checking your details, or needs a few more. Wait a minute, or press the button to open Stripe again.',
          });
          return;
        }
        if (!bank.ready) return bank.url;
      }
      payoutId.current ??= crypto.randomUUID();
      try {
        await requestPayout(db, payoutId.current);
      } catch (e) {
        if (e instanceof ActionError && e.hint === 'not_available_yet')
          throw new Error(
            'That credit is still inside the buyer return window. Try again after it ends.',
          );
        throw e;
      }
      // The page then says how much they asked for.
      router.refresh();
    });

  return (
    <div className="mt-3 flex flex-col items-start gap-2">
      <button type="button" disabled={busy} onClick={() => void pay()} className={primary}>
        {busy ? 'One moment…' : bankReady || look ? `Pay out ${amount}` : 'Add your bank account'}
      </button>
      <FormMessage state={error ? { ok: false, message: error } : message} />
    </div>
  );
}
