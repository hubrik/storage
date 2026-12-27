import type { CustomerGroup } from '@storage/core';
import { statusColors } from '@/lib/status-colors';

/** A thing's photo filling its tile, or a box in the colour of its group. */
export function ThingPhoto({
  url,
  group,
  className,
}: {
  url?: string;
  group: CustomerGroup;
  className: string;
}) {
  const { fg, bg } = statusColors[group];
  return (
    <span
      className={`flex shrink-0 items-center justify-center overflow-hidden ${className}`}
      style={{ background: bg }}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs
        <img src={url} alt="" loading="lazy" className="size-full object-cover" />
      ) : (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke={fg}
          strokeWidth={1.4}
          strokeLinejoin="round"
          aria-hidden
          className="size-1/2 max-h-14"
        >
          <path d="M4 7l8-4 8 4v10l-8 4-8-4z M4 7l8 4 8-4 M12 11v10" />
        </svg>
      )}
    </span>
  );
}
