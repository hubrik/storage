import Link from 'next/link';
import { SiteHeader } from '@/components/site-header';

const FOOTER = [
  {
    title: 'Discover',
    links: [
      { href: '/how-it-works', label: 'How it works' },
      { href: '/shop', label: 'Shop' },
      { href: '/get-the-app', label: 'Get the app' },
    ],
  },
  {
    title: 'About',
    links: [
      { href: '/about', label: 'About us' },
      { href: '/sustainability', label: 'Sustainability' },
      { href: '/founder-letter', label: 'Founder’s letter' },
      { href: '/investors', label: 'Investors' },
    ],
  },
  {
    title: 'Help',
    links: [
      { href: '/contact', label: 'Contact' },
      { href: '/returns', label: 'Returns' },
      { href: '/delete-account', label: 'Delete your account' },
    ],
  },
  {
    title: 'Legal',
    links: [
      { href: '/app-terms', label: 'App and plan terms' },
      { href: '/buyer-terms', label: 'Buyer terms' },
      { href: '/terms', label: 'Storage agreement' },
      { href: '/privacy', label: 'Privacy policy' },
    ],
  },
];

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
        <nav
          aria-label="Footer"
          className="mt-8 grid grid-cols-2 gap-x-6 gap-y-8 border-t border-line pt-8 md:grid-cols-4"
        >
          {FOOTER.map(({ title, links }) => (
            <div key={title}>
              <p id={`footer-${title}`} className="mb-1 font-semibold text-ink">
                {title}
              </p>
              <ul aria-labelledby={`footer-${title}`}>
                {links.map((l) => (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      className="flex min-h-11 items-center underline-offset-4 hover:underline"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </footer>
    </>
  );
}
