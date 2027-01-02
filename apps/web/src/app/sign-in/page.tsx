import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '@/components/site-header';
import { SignInForm } from './form';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  // A customer comes here for a page of their account, or from a label.
  const forCustomers =
    !!next &&
    /^\/(stuff|transfer|pickups|drop-off|deliveries|retrieve|money|insurance|places|account|connect|l)(\/|\?|$)/.test(
      next,
    );
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-sm px-5 py-16">
        <h1 className="font-display text-3xl font-bold">
          {forCustomers ? 'Sign in' : 'Team sign-in'}
        </h1>
        <p className="mt-2 text-muted">
          {forCustomers
            ? 'Use the same email as in the STOR.IST app.'
            : 'For STOR.IST staff, drivers and admins.'}
        </p>
        <SignInForm
          next={next ?? '/admin'}
          notice={error === 'not-team' ? 'This account is not on the STOR.IST team.' : undefined}
        />
        {forCustomers && (
          <p className="mt-6 text-sm text-muted">
            No account yet?{' '}
            <Link href="/create-account" className="font-semibold underline">
              Create an account
            </Link>
          </p>
        )}
      </main>
    </>
  );
}
