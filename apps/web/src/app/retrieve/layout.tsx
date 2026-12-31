import type { Metadata } from 'next';
import { AccountFrame } from '@/components/account-frame';
import { requireSignedIn } from '@/lib/auth';

export const metadata: Metadata = {
  title: { default: 'Retrieve', template: '%s · STOR.IST' },
  robots: { index: false },
};

export default async function RetrieveLayout({ children }: { children: React.ReactNode }) {
  const { profile, customer } = await requireSignedIn('/retrieve');
  return (
    <AccountFrame email={profile.email} customer={customer}>
      {children}
    </AccountFrame>
  );
}
