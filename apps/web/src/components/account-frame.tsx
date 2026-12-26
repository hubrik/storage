import Link from 'next/link';
import { signOutCustomerAction } from '@/app/sign-in/actions';
import { Logo } from '@/components/logo';
import { TestNotice } from '@/components/test-notice';

const LINKS = [
  { href: '/stuff', label: 'Your stuff' },
  { href: '/pickups', label: 'Pickups' },
  { href: '/money', label: 'Money' },
  { href: '/places', label: 'Places' },
  { href: '/places/labels', label: 'Print labels' },
];

/** Around every page of a customer's account. The team has no such account, so they are told so. */
export function AccountFrame({
  email,
  customer,
  children,
}: {
  email: string | null;
  customer: boolean;
  children: React.ReactNode;
}) {
  return (
    <>
      <TestNotice />
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 px-5 py-2">
          <Link href="/stuff" className="flex min-h-11 items-center">
            <Logo className="h-9 w-auto" label="STOR.IST, your stuff" />
          </Link>
          <nav aria-label="Your account" className="flex flex-wrap gap-x-5 text-sm font-semibold">
            {LINKS.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="flex min-h-11 items-center hover:underline"
              >
                {l.label}
              </Link>
            ))}
            <form action={signOutCustomerAction}>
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
              You are signed in as {email}, which is a team account. Sign out, then sign in with the
              email you use in the STOR.IST app.
            </p>
          </>
        )}
      </main>
    </>
  );
}
