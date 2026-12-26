import type { Metadata } from 'next';
import { AccountFrame } from '@/components/account-frame';
import { requireSignedIn } from '@/lib/auth';

export const metadata: Metadata = {
  title: { default: 'Pickups', template: '%s · STOR.IST' },
  robots: { index: false },
};

export default async function PickupsLayout({ children }: { children: React.ReactNode }) {
  const { profile, customer } = await requireSignedIn('/pickups');
  return (
    <AccountFrame email={profile.email} customer={customer}>
      {children}
    </AccountFrame>
  );
}
