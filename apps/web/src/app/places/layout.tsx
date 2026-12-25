import type { Metadata } from 'next';
import Link from 'next/link';
import { signOutOfPlacesAction } from '@/app/sign-in/actions';
import { Logo } from '@/components/logo';
import { requireSignedIn } from '@/lib/auth';

export const metadata: Metadata = {
  title: { default: 'Your own places', template: '%s · STOR.IST' },
  robots: { index: false },
};

export default async function PlacesLayout({ children }: { children: React.ReactNode }) {
  const { profile, customer } = await requireSignedIn('/places');
  return (
    <>
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 px-5 py-2">
          <Link href="/places" className="flex min-h-11 items-center">
            <Logo className="h-9 w-auto" label="Your own places" />
          </Link>
          <nav aria-label="Your own places" className="flex gap-x-5 text-sm font-semibold">
            <Link href="/places" className="flex min-h-11 items-center hover:underline">
              Places
            </Link>
            <Link href="/places/labels" className="flex min-h-11 items-center hover:underline">
              Print labels
            </Link>
            <form action={signOutOfPlacesAction}>
              <button className="min-h-11 hover:underline">Sign out</button>
            </form>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-8">
        {customer ? (
          children
        ) : (
          <>
            <h1 className="font-display text-3xl font-bold">This is for customers</h1>
            <p className="mt-2">
              You are signed in as {profile.email}, which is a team account. Sign out, then sign in
              with the email you use in the STOR.IST app.
            </p>
          </>
        )}
      </main>
    </>
  );
}
