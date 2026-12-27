import Link from 'next/link';
import type { Whose } from '@/lib/whose';

const pill = 'flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold';

/** For someone on a team: their own page, or that of the person whose team it is. */
export function WhoseThings({ href, whose }: { href: string; whose: Whose }) {
  if (whose.teams.length === 0) return null;
  return (
    <nav aria-label="Whose things" className="mt-3 flex flex-wrap gap-2">
      {[{ owner_id: '', owner_name: 'Mine' }, ...whose.teams].map((t) => {
        const on = t.owner_id === (whose.team?.owner_id ?? '');
        return (
          <Link
            key={t.owner_id}
            href={t.owner_id ? `${href}?of=${t.owner_id}` : href}
            aria-current={on ? 'page' : undefined}
            className={`${pill} ${on ? 'border-ink bg-ink text-white' : 'border-field bg-white'}`}
          >
            {t.owner_name}
          </Link>
        );
      })}
    </nav>
  );
}
