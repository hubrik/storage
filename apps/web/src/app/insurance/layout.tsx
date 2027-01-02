import type { Metadata } from 'next';
import { AccountFrame } from '@/components/account-frame';
import { requireSignedIn } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'Inventory for insurance · STOR.IST',
  robots: { index: false },
};

export default async function InsuranceLayout({ children }: { children: React.ReactNode }) {
  const { profile, customer } = await requireSignedIn('/insurance');
  return (
    <AccountFrame email={profile.email} customer={customer}>
      {children}
    </AccountFrame>
  );
}
