import type { Metadata } from 'next';
import { AccountFrame } from '@/components/account-frame';
import { requireSignedIn } from '@/lib/auth';
import { requireOpen } from '@/lib/openings';

export const metadata: Metadata = {
  title: { default: 'Deliveries', template: '%s · STOR.IST' },
  robots: { index: false },
};

export default async function DeliveriesLayout({ children }: { children: React.ReactNode }) {
  const { profile, customer } = await requireSignedIn('/deliveries');
  await requireOpen('storage');
  return (
    <AccountFrame email={profile.email} customer={customer}>
      {children}
    </AccountFrame>
  );
}
