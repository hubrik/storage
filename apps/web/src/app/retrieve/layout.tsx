import type { Metadata } from 'next';
import { AccountFrame } from '@/components/account-frame';
import { requireSignedIn } from '@/lib/auth';
import { requireOpen } from '@/lib/openings';

export const metadata: Metadata = {
  title: { default: 'Retrieve', template: '%s · STOR.IST' },
  robots: { index: false },
};

export default async function RetrieveLayout({ children }: { children: React.ReactNode }) {
  const { profile, customer } = await requireSignedIn('/retrieve');
  await requireOpen('storage');
  return (
    <AccountFrame email={profile.email} customer={customer}>
      {children}
    </AccountFrame>
  );
}
