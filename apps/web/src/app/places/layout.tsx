import type { Metadata } from 'next';
import { AccountFrame } from '@/components/account-frame';

export const metadata: Metadata = {
  title: { default: 'Your own places', template: '%s · STOR.IST' },
  robots: { index: false },
};

export default function PlacesLayout({ children }: { children: React.ReactNode }) {
  return <AccountFrame next="/places">{children}</AccountFrame>;
}
