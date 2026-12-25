import type { Metadata } from 'next';
import { AccountFrame } from '@/components/account-frame';

export const metadata: Metadata = {
  title: { default: 'Your stuff', template: '%s · STOR.IST' },
  robots: { index: false },
};

export default function StuffLayout({ children }: { children: React.ReactNode }) {
  return <AccountFrame next="/stuff">{children}</AccountFrame>;
}
