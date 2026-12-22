import Link from 'next/link';
import { siteLabel, type Site } from '@storage/api';

/** The site a page is about: the one asked for, or the first. */
export function chosenSite(sites: Site[], id: string | undefined): Site | undefined {
  return sites.find((s) => s.id === id) ?? sites[0];
}

/** Switch between sites. Shows nothing while there is only one. */
export function SitePicker({
  sites,
  current,
  href,
}: {
  sites: Site[];
  current: string;
  href: (siteId: string) => string;
}) {
  if (sites.length < 2) return null;
  return (
    <nav aria-label="Site" className="flex flex-wrap gap-2">
      {sites.map((s) => (
        <Link
          key={s.id}
          href={href(s.id)}
          aria-current={s.id === current ? 'page' : undefined}
          className={`min-h-10 rounded-full border px-4 py-2 text-sm font-semibold ${
            s.id === current ? 'border-ink bg-ink text-white' : 'border-line-strong bg-white'
          }`}
        >
          {siteLabel(s, sites)}
        </Link>
      ))}
    </nav>
  );
}
