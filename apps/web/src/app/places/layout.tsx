import type { Metadata } from 'next';
import { AccountFrame } from '@/components/account-frame';
import { requireSignedIn } from '@/lib/auth';

export const metadata: Metadata = {
  title: { default: 'Your own places', template: '%s · STOR.IST' },
  robots: { index: false },
};

export default async function PlacesLayout({ children }: { children: React.ReactNode }) {
  const { profile, customer } = await requireSignedIn('/places');
  return (
    <AccountFrame email={profile.email} customer={customer}>
      {children}
    </AccountFrame>
  );
}
