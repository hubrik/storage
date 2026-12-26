import Link from 'next/link';
import { SiteHeader } from '@/components/site-header';

export default function ShopLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-10 focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:font-semibold"
      >
        Skip to the page
      </a>
      <SiteHeader />
      <div id="content" tabIndex={-1} className="outline-none">
        {children}
      </div>
      <footer className="mx-auto max-w-5xl px-5 py-10 text-sm text-muted">
        <p>
          <strong className="text-ink">STOR.IST</strong> — The art of keeping things.
        </p>
        <nav aria-label="About STOR.IST" className="mt-3 flex flex-wrap gap-x-5">
          {[
            { href: '/shop', label: 'Shop' },
            { href: '/how-it-works', label: 'How it works' },
            { href: '/about', label: 'About us' },
            { href: '/sustainability', label: 'Sustainability' },
            { href: '/founder-letter', label: 'Founder’s letter' },
            { href: '/investors', label: 'Investors' },
            { href: '/get-the-app', label: 'Get the app' },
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
