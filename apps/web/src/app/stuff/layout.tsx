import type { Metadata } from 'next';
import { AccountFrame } from '@/components/account-frame';
import { requireSignedIn } from '@/lib/auth';

export const metadata: Metadata = {
  title: { default: 'Your stuff', template: '%s · STOR.IST' },
  robots: { index: false },
};

export default async function StuffLayout({ children }: { children: React.ReactNode }) {
  const { profile, customer } = await requireSignedIn('/stuff');
  return (
    <AccountFrame email={profile.email} customer={customer}>
      {children}
    </AccountFrame>
  );
}
