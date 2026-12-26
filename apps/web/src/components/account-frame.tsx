import { SiteHeader } from '@/components/site-header';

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
      <SiteHeader />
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
