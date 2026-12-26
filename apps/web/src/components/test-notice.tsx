import { env } from '@/lib/env';

/** On a site that is still on test cards. */
export function TestNotice() {
  if (env.NEXT_PUBLIC_TEST_SITE !== 'yes') return null;
  return (
    <p className="bg-sale-tint px-5 py-2 text-center text-sm font-semibold text-sale">
      We are still testing this website. Please do not use a real card: no payment here is real.
    </p>
  );
}
