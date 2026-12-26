'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export type NavLink = {
  href: string;
  label: string;
  /** Other pages that belong to this one. */
  also?: string[];
};

export function NavLinks({ links }: { links: NavLink[] }) {
  const path = usePathname();
  const under = (href: string) => path === href || path.startsWith(`${href}/`);
  return (
    <ul className="font-semibold md:flex md:gap-x-4 md:text-sm lg:gap-x-5">
      {links.map((l) => (
        <li key={l.href}>
          <Link
            href={l.href}
            prefetch={false}
            aria-current={
              path === l.href ? 'page' : [l.href, ...(l.also ?? [])].some(under) || undefined
            }
            className="flex min-h-11 items-center rounded-lg px-3 whitespace-nowrap decoration-2 underline-offset-8 hover:underline aria-[current]:underline md:px-0"
          >
            {l.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
