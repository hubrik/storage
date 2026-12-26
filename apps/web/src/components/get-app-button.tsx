import Link from 'next/link';
import { env } from '@/lib/env';

const look =
  'inline-flex min-h-14 items-center rounded-xl bg-orange px-7 text-lg font-bold text-pine hover:bg-[#ff7a33]';

/** To the App Store once the app is there. Until then, to how to join the people testing it. */
export function GetAppButton() {
  const store = env.NEXT_PUBLIC_APP_STORE_URL;
  return store ? (
    <a href={store} className={look}>
      Get the App
    </a>
  ) : (
    <Link href="/get-the-app" className={look}>
      Get the App
    </Link>
  );
}

export function appNote(): string {
  return env.NEXT_PUBLIC_APP_STORE_URL
    ? 'The app is for iPhone. Your account works on this website too.'
    : 'The app is for iPhone and still in testing, so we send you an invitation. Your account works on this website too.';
}
