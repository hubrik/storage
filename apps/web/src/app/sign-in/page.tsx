import type { Metadata } from 'next';
import { Logo } from '@/components/logo';
import { SignInForm } from './form';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  // A customer comes here for a page of their account, or from a label.
  const forCustomers = !!next && /^\/(stuff|pickups|money|places|l)(\/|$)/.test(next);
  return (
    <main className="mx-auto max-w-sm px-5 py-16">
      <Logo className="mb-10 h-9 w-auto" />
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
    </main>
  );
}
