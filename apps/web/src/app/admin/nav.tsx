'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

type NavLink = { href: string; label: string };

/** A link with `sub` opens its first page, and shows the others in a second row. */
const LINKS: (NavLink & { adminOnly?: boolean; sub?: NavLink[] })[] = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/customers', label: 'Customers' },
  { href: '/admin/inventory', label: 'Inventory' },
  {
    href: '/admin/locations',
    label: 'Locations',
    sub: [
      { href: '/admin/locations', label: 'Locations' },
      { href: '/admin/map', label: 'Map' },
    ],
  },
  { href: '/admin/labels', label: 'Labels' },
  { href: '/admin/pickups', label: 'Pickups' },
  { href: '/admin/collection', label: 'Collection' },
  { href: '/admin/orders', label: 'Orders' },
  { href: '/admin/to-list', label: 'Ready to list' },
  { href: '/admin/questions', label: 'Questions' },
  { href: '/admin/listings', label: 'Listings' },
  { href: '/admin/feedback', label: 'Feedback' },
  { href: '/admin/billing', label: 'Billing' },
  { href: '/admin/staff', label: 'Staff', adminOnly: true },
  { href: '/admin/legal', label: 'Terms' },
  { href: '/admin/settings', label: 'Settings' },
];

const isOn = (path: string, href: string) =>
  href === '/admin' ? path === href : path === href || path.startsWith(`${href}/`);

export function AdminNav({ isAdmin }: { isAdmin: boolean }) {
  const path = usePathname();
  const inSection = (l: (typeof LINKS)[number]) => (l.sub ?? [l]).some((s) => isOn(path, s.href));
  const section = LINKS.find((l) => l.sub && inSection(l));
  return (
    <>
      <nav
        aria-label="Back office"
        className="flex gap-1 overflow-x-auto border-b border-line bg-white px-3"
      >
        {LINKS.filter((l) => isAdmin || !l.adminOnly).map((l) => {
          const active = inSection(l);
          return (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active ? (l.sub ? 'true' : 'page') : undefined}
              className={`min-h-11 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-semibold ${
                active ? 'border-green text-ink' : 'border-transparent text-muted hover:text-ink'
              }`}
            >
              {l.label}
            </Link>
          );
        })}
      </nav>
      {section?.sub && (
        <nav
          aria-label={`${section.label} menu`}
          className="flex gap-1 overflow-x-auto border-b border-line px-3"
        >
          {section.sub.map((l) => {
            const active = isOn(path, l.href);
            return (
              <Link
                key={l.href}
                href={l.href}
                aria-current={active ? 'page' : undefined}
                className={`min-h-11 whitespace-nowrap px-3 py-3 text-sm ${
                  active ? 'font-bold text-ink' : 'font-semibold text-muted hover:text-ink'
                }`}
              >
                {l.label}
              </Link>
            );
          })}
        </nav>
      )}
    </>
  );
}
