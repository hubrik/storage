import type { Metadata } from 'next';
import { AccountFrame } from '@/components/account-frame';
import { requireSignedIn } from '@/lib/auth';
import { requireOpen } from '@/lib/openings';

export const metadata: Metadata = {
  title: { default: 'Drop-off', template: '%s · STOR.IST' },
  robots: { index: false },
};

export default async function DropOffLayout({ children }: { children: React.ReactNode }) {
  const { profile, customer } = await requireSignedIn('/drop-off');
  await requireOpen('storage');
  return (
    <AccountFrame email={profile.email} customer={customer}>
      {children}
    </AccountFrame>
  );
}
