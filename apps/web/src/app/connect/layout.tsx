import type { Metadata } from 'next';
import { SiteHeader } from '@/components/site-header';

export const metadata: Metadata = { title: 'Connect your AI', robots: { index: false } };

export default function ConnectLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-xl px-5 py-8">{children}</main>
    </>
  );
}
