import Link from 'next/link';
import { env } from '@/lib/env';

const shape = 'inline-flex min-h-14 items-center rounded-lg px-7 text-lg font-medium';

/** The look of a page's main button. Orange takes pine text, never white. */
export const mainButton = `${shape} bg-orange text-pine hover:bg-[#ff7a33]`;
/** The look of the one beside it: an outline in the colour of the text around it. */
export const secondButton = `${shape} border-2 border-current hover:bg-current/10`;

/** Whether anyone can get the app. Until then, "Get the App" leads to joining the test group. */
export const appInStore = Boolean(env.NEXT_PUBLIC_APP_STORE_URL);

/** To the App Store once the app is there. Until then, to how to join the people testing it. */
export function GetAppButton({ look = mainButton }: { look?: string }) {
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
  return appInStore
    ? 'The app is for iPhone. Your account works on this website too.'
    : 'The app is for iPhone and still in testing, so we send you an invitation. Your account works on this website too.';
}
