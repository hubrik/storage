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
  return (
    <main className="mx-auto max-w-sm px-5 py-16">
      <Logo className="mb-10 h-9 w-auto" />
      <h1 className="font-display text-3xl font-bold">Team sign-in</h1>
      <p className="mt-2 text-muted">For STOR.IST staff, drivers and admins.</p>
      <SignInForm
        next={next ?? '/admin'}
        notice={error === 'not-team' ? 'This account is not on the STOR.IST team.' : undefined}
      />
    </main>
  );
}
