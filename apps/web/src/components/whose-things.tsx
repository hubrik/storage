import Link from 'next/link';
import { withOf, type Whose } from '@/lib/whose';

const pill = 'flex min-h-11 items-center rounded-full border px-4 text-sm font-semibold';

/** For someone with a choice: their own things, those of a team, or what someone shares with them. */
export function WhoseThings({ href, whose }: { href: string; whose: Whose }) {
  if (whose.all.length < 2) return null;
  return (
    <nav aria-label="Whose things" className="mt-3 flex flex-wrap gap-2">
      {whose.all.map((i) => {
        const on = i.key === whose.current.key;
        return (
          <Link
            key={i.key}
            href={withOf(href, i.key)}
            aria-current={on ? 'page' : undefined}
            className={`${pill} ${on ? 'border-ink bg-ink text-white' : 'border-field bg-white'}`}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
