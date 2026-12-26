import Link from 'next/link';
import { env } from '@/lib/env';

const look =
  'inline-flex min-h-14 items-center rounded-xl bg-orange px-7 text-lg font-bold text-pine hover:bg-[#ff7a33]';

/** To the App Store once the app is there. Until then, to how to join the people testing it. */
export function GetAppButton() {
  const store = env.NEXT_PUBLIC_APP_STORE_URL;
  return store ? (
    <a href={store} className={look}>
      Download the app
    </a>
  ) : (
    <Link href="/get-the-app" className={look}>
      Get the app
    </Link>
  );
}

export function appNote(): string {
  return env.NEXT_PUBLIC_APP_STORE_URL
    ? 'For iPhone.'
    : 'For iPhone. It is in testing, and we send you an invitation.';
}
