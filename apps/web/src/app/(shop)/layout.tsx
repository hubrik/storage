import Link from 'next/link';
import { Suspense } from 'react';
import { FooterReturns } from './returns';

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-5 py-4">
          <Link href="/" className="font-display text-xl font-bold">
            Storage.ai shop
          </Link>
          <p className="text-sm text-muted">Pay online, pick up locally</p>
        </div>
      </header>
      {children}
      <footer className="mx-auto max-w-5xl px-5 py-10 text-sm text-muted">
        Everything here is stored with us. Pay online, then pick it up at a time you choose.
        <Suspense>
          <FooterReturns />
        </Suspense>
      </footer>
    </>
  );
}
