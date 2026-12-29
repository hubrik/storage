import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SiteHeader } from '@/components/site-header';
import { currentUser } from '@/lib/auth';
import { safeNext } from '@/lib/safe-next';
import { AdultForm } from './form';

export const metadata: Metadata = { title: 'Your age', robots: { index: false } };

/** For someone who has an account and has not said yet that they are 19 or older. */
export default async function AdultsOnlyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const next = safeNext((await searchParams).next, '/stuff');
  const user = await currentUser();
  if (!user) redirect(`/sign-in?next=${encodeURIComponent(next)}`);
  if (user.profile.adult_at) redirect(next);
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-sm px-5 py-16">
        <h1 className="font-display text-3xl font-bold">One question first</h1>
        <p className="mt-2">
          STOR.IST is for people 19 and older. We ask everyone once, also people on a team.
        </p>
        <AdultForm next={next} />
        <p className="mt-6 text-sm text-muted">
          Not 19 yet?{' '}
          <Link href="/delete-account" className="font-semibold underline">
            Delete the account
          </Link>
          . An adult at home can make one, and you can help them.
        </p>
      </main>
    </>
  );
}
