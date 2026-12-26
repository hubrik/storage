import { listShopContacts } from '@storage/api';
import Link from 'next/link';
import { connection } from 'next/server';
import { appNote, GetAppButton, mainButton } from '@/components/get-app-button';
import { env } from '@/lib/env';
import { publicClient } from '@/lib/supabase/public';
import { InfoPage, Part } from '../info-page';

export const metadata = {
  title: 'Get the app',
  description: 'How to get the STOR.IST app on your iPhone.',
};

export default async function GetTheAppPage({
  searchParams,
}: {
  searchParams: Promise<{ phone?: string | string[] }>;
}) {
  // Where the QR code brings an Android phone.
  if ((await searchParams).phone === 'android' && !env.NEXT_PUBLIC_PLAY_STORE_URL)
    return (
      <InfoPage title="Get the app">
        <p className="mb-6 mt-3 text-lg">
          The STOR.IST app is for iPhone, and there is none for Android yet. This website works on
          your phone too: see your things, book pickups and look after your account.
        </p>
        <Link href="/stuff" prefetch={false} className={mainButton}>
          Go to My stuff
        </Link>
      </InfoPage>
    );
  if (env.NEXT_PUBLIC_APP_STORE_URL)
    return (
      <InfoPage title="Get the app">
        <p className="mb-6 mt-3 text-lg">Book pickups and see everything you keep. {appNote()}</p>
        <GetAppButton />
      </InfoPage>
    );
  await connection();
  const emails = [
    ...new Set((await listShopContacts(publicClient())).flatMap((p) => p.email ?? [])),
  ];
  return (
    <InfoPage title="Get the app">
      <p className="mt-3 text-lg">
        The STOR.IST app is not in the App Store yet. We are testing it with a small group on
        iPhone, and you can ask to join.
      </p>
      <Part title="Join the test group">
        <ol className="list-decimal space-y-2 pl-5">
          <li>
            Write to{' '}
            {emails.length > 0 ? (
              emails.map((email, i) => (
                <span key={email}>
                  {i > 0 && ' or '}
                  <a
                    href={`mailto:${email}?subject=${encodeURIComponent('Join the STOR.IST test group')}`}
                    className="font-semibold underline [overflow-wrap:anywhere]"
                  >
                    {email}
                  </a>
                </span>
              ))
            ) : (
              <Link href="/contact" className="font-semibold underline">
                us
              </Link>
            )}{' '}
            from the email you use on your iPhone. Tell us which town you live in.
          </li>
          <li>We send you an invitation, with how to install the app.</li>
          <li>Open the app, sign in with your email and book your first pickup.</li>
        </ol>
      </Part>
      <Part title="Already have an account?">
        <p>
          <Link href="/sign-in?next=/stuff" className="font-semibold underline">
            Sign in here
          </Link>{' '}
          to see your things on this website too. If you have none yet,{' '}
          <Link href="/create-account" className="font-semibold underline">
            create an account
          </Link>
          .
        </p>
      </Part>
    </InfoPage>
  );
}
