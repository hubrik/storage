import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SiteHeader } from '@/components/site-header';
import { currentUser } from '@/lib/auth';
import { CreateAccountForm } from './form';

export const metadata: Metadata = {
  title: 'Create an account',
  description: 'Organize, store and sell your things with STOR.IST. All you need is your email.',
};

export default async function CreateAccountPage() {
  if (await currentUser()) redirect('/stuff');
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-sm px-5 py-16">
        <h1 className="font-display text-3xl font-bold">Create an account</h1>
        <p className="mt-2 text-muted">
          There is no password. We email you a 6-digit code each time you sign in.
        </p>
        <CreateAccountForm />
        <p className="mt-6 text-sm text-muted">
          STOR.IST is for people 19 and older. By creating an account you say that you are, and you
          agree to our{' '}
          <Link href="/app-terms" className="font-semibold underline">
            app and plan terms
          </Link>
          . How we handle your details is in our{' '}
          <Link href="/privacy" className="font-semibold underline">
            privacy policy
          </Link>
          .
        </p>
        <p className="mt-3 text-sm text-muted">
          Already have an account?{' '}
          <Link href="/sign-in?next=/stuff" className="font-semibold underline">
            Sign in
          </Link>
        </p>
      </main>
    </>
  );
}
