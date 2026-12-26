// The page the app stores ask for: delete a STOR.IST account without the app.
import { getPrivacyEmail } from '@storage/api';
import { APPLE_SUBSCRIPTIONS_URL } from '@storage/core';
import Link from 'next/link';
import { connection } from 'next/server';
import { publicClient } from '@/lib/supabase/public';
import { DeleteForm } from './form';

export const metadata = { title: 'Delete your account' };

export default async function DeleteAccountPage() {
  await connection();
  const email = await getPrivacyEmail(publicClient());
  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 px-5 py-8">
      <h1 className="font-display text-3xl font-bold">Delete your STOR.IST account</h1>
      <p>
        You can do it here, or in the STOR.IST app under Account. First bring your things home and
        settle your last bill. This page tells you if something is still open.
      </p>
      <ul className="list-disc space-y-1 pl-5">
        <li>
          We remove your name, contact details, addresses, card, photos and messages. This cannot be
          undone.
        </li>
        <li>
          We keep bills, sales and payouts, without your name on them, because the law requires it.{' '}
          <Link href="/privacy" className="font-semibold underline">
            Privacy policy
          </Link>
        </li>
        <li>
          If you pay for Unlimited in our iPhone app, cancel that yourself in{' '}
          <a href={APPLE_SUBSCRIPTIONS_URL} className="font-semibold underline">
            your Apple subscriptions
          </a>
          . We cannot do it for you, and Apple goes on charging until you do.
        </li>
      </ul>
      <DeleteForm help={email} />
    </main>
  );
}
