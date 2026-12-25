import Link from 'next/link';
import { Suspense } from 'react';
import { Logo } from '@/components/logo';
import { env } from '@/lib/env';
import { FooterReturns } from './returns';
import { SearchBox, SearchBoxWithWords } from './search-box';

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-10 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:font-semibold"
      >
        Skip to the page
      </a>
      {env.NEXT_PUBLIC_TEST_SITE === 'yes' && (
        <p className="bg-sale-tint px-5 py-2 text-center text-sm font-semibold text-sale">
          We are still testing this shop. Please do not use a real card: no payment here is real.
        </p>
      )}
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-6 px-5 py-2">
          <Link href="/" className="flex min-h-11 items-center">
            <Logo className="h-9 w-auto" label="STOR.IST shop" />
          </Link>
          <div className="order-last w-full pb-2 lg:order-none lg:w-auto lg:flex-1 lg:pb-0">
            <Suspense fallback={<SearchBox />}>
              <SearchBoxWithWords />
            </Suspense>
          </div>
          <nav aria-label="Shop" className="flex gap-x-5 text-sm font-semibold">
            <Link href="/about" className="flex min-h-11 items-center hover:underline">
              How it works
            </Link>
            <Link href="/contact" className="flex min-h-11 items-center hover:underline">
              Contact
            </Link>
            <Link
              href="/stuff"
              prefetch={false}
              className="flex min-h-11 items-center hover:underline"
            >
              Your stuff
            </Link>
          </nav>
        </div>
      </header>
      <div id="content" tabIndex={-1} className="outline-none">
        {children}
      </div>
      <footer className="mx-auto max-w-5xl px-5 py-10 text-sm text-muted">
        Everything here is stored with us. Pay online, then pick it up at a time you choose.
        <Suspense>
          <FooterReturns />
        </Suspense>
        <nav aria-label="About STOR.IST" className="mt-3 flex flex-wrap gap-x-5">
          {[
            { href: '/about', label: 'How it works' },
            { href: '/returns', label: 'Returns' },
            { href: '/contact', label: 'Contact' },
            { href: '/buyer-terms', label: 'Buyer terms' },
            { href: '/terms', label: 'Storage agreement' },
            { href: '/privacy', label: 'Privacy policy' },
            { href: '/delete-account', label: 'Delete your account' },
          ].map((l) => (
            <Link key={l.href} href={l.href} className="flex min-h-11 items-center underline">
              {l.label}
            </Link>
          ))}
        </nav>
      </footer>
    </>
  );
}
