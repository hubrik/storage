'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

type NavLink = { href: string; label: string };

/** Links in `sub` are shown under their parent, set in a little. */
const LINKS: (NavLink & { adminOnly?: boolean; sub?: NavLink[] })[] = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/customers', label: 'Customers' },
  { href: '/admin/inventory', label: 'Inventory' },
  {
    href: '/admin/locations',
    label: 'Locations',
    sub: [{ href: '/admin/map', label: 'Map' }],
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
  {
    href: '/admin/staff',
    label: 'Staff',
    adminOnly: true,
    sub: [{ href: '/admin/access-log', label: 'Access log' }],
  },
  { href: '/admin/legal', label: 'Terms' },
  { href: '/admin/settings', label: 'Settings' },
];

const isOn = (path: string, href: string) =>
  href === '/admin' ? path === href : path === href || path.startsWith(`${href}/`);

function Item({ link, under = false }: { link: NavLink; under?: boolean }) {
  const active = isOn(usePathname(), link.href);
  return (
    <Link
      href={link.href}
      aria-current={active ? 'page' : undefined}
      className={`flex min-h-11 items-center rounded-lg pr-3 text-sm font-semibold lg:min-h-8 ${
        under ? 'pl-7' : 'pl-3'
      } ${active ? 'bg-green-tint text-green-dark' : 'text-muted hover:bg-paper hover:text-ink'}`}
    >
      {link.label}
    </Link>
  );
}

export function AdminNav({ isAdmin }: { isAdmin: boolean }) {
  return (
    <nav
      aria-label="Back office"
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-2"
    >
      <ul className="space-y-0.5">
        {LINKS.filter((l) => isAdmin || !l.adminOnly).map((l) => (
          <li key={l.href}>
            <Item link={l} />
            {l.sub && (
              <ul className="mt-0.5 space-y-0.5">
                {l.sub.map((s) => (
                  <li key={s.href}>
                    <Item link={s} under />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
