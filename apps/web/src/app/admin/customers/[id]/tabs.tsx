'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function CustomerTabs({ id, things }: { id: string; things: number }) {
  const path = usePathname();
  const base = `/admin/customers/${id}`;
  const tabs = [
    { href: base, label: 'Details' },
    { href: `${base}/history`, label: 'History' },
    { href: `${base}/stuff`, label: `Stuff (${things})` },
  ];
  return (
    <nav
      aria-label="Customer pages"
      className="mt-4 flex gap-1 overflow-x-auto border-b border-line"
    >
      {tabs.map((t) => {
        const active = path === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? 'page' : undefined}
            className={`min-h-11 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-semibold ${
              active ? 'border-green text-ink' : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
