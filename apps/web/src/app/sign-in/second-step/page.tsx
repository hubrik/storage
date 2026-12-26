import { getSecondStep, listAuthenticators } from '@storage/api';
import { isStaffRole } from '@storage/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Logo } from '@/components/logo';
import { currentUser } from '@/lib/auth';
import { signOutAction } from '../actions';
import { EnterForm, RemoveForm, SetUpForm } from './forms';

export const metadata: Metadata = { title: 'Second sign-in step' };

export default async function SecondStepPage({
  searchParams,
}: {
  searchParams: Promise<{ added?: string }>;
}) {
  const user = await currentUser();
  if (!user) redirect('/sign-in');
  if (!isStaffRole(user.role)) redirect('/sign-in?error=not-team');
  const step = await getSecondStep(user.supabase);
  const { added } = await searchParams;

  return (
    <main className="mx-auto flex max-w-sm flex-col gap-5 px-5 py-16">
      <Link href="/" className="mb-5 self-start">
        <Logo className="h-9 w-auto" label="STOR.IST, home page" />
      </Link>
      <h1 className="font-display text-3xl font-bold">Second sign-in step</h1>
      {step === 'enter' && (
        <>
          <p>Open your authenticator app and type the code it shows for STOR.IST.</p>
          <EnterForm />
          <p className="text-sm text-muted">
            Lost the phone with the app? Ask another admin to reset your second step on your page
            under Staff.
          </p>
        </>
      )}
      {(step === 'set_up' || step === 'offered') && (
        <>
          <p>
            {step === 'set_up'
              ? 'Everyone on the team now signs in with a second step.'
              : 'This keeps customers’ things safe, even if someone gets into your email.'}{' '}
            After the emailed code, you also type a code from an app on your phone.
          </p>
          <p>
            You need an authenticator app, such as Google Authenticator, Microsoft Authenticator or
            the Passwords app on an iPhone.
          </p>
          <SetUpForm start="Set it up" />
        </>
      )}
      {step === 'done' && (
        <Manage added={!!added} authenticators={await listAuthenticators(user.supabase)} />
      )}
      {step === 'enter' || step === 'set_up' ? (
        <form action={signOutAction}>
          <button type="submit" className="min-h-11 text-sm underline">
            Sign out
          </button>
        </form>
      ) : (
        <Link href="/admin" className="py-3 text-sm underline">
          {added ? 'Go to the back office' : 'Back to the back office'}
        </Link>
      )}
    </main>
  );
}

function Manage({
  added,
  authenticators,
}: {
  added: boolean;
  authenticators: { id: string; name: string }[];
}) {
  return (
    <>
      <p
        role={added ? 'status' : undefined}
        className="rounded-xl bg-green-tint p-3 text-green-dark"
      >
        It is on. You type a code from your app each time you sign in.
      </p>
      <ul className="flex flex-col gap-3">
        {authenticators.map((a) => (
          <li key={a.id} className="flex items-center justify-between gap-3">
            <span>{a.name}</span>
            <RemoveForm id={a.id} />
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">
        Add a second phone or app as a spare, so that losing one does not lock you out.
      </p>
      <SetUpForm key={authenticators.length} start="Add another app" />
    </>
  );
}
