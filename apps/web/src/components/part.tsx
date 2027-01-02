import { useId, type ReactNode } from 'react';

// Drawn as in the customer app.
const ICONS = {
  picture: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15 9h.01',
  tag: 'M3 12l9-9h8v8l-9 9z M15.5 7.5h.01',
  home: 'M3 11l9-7 9 7 M5 10v10h14V10',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c1-4 4-6 8-6s7 2 8 6',
  money:
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M15 9c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2.2 0 3.2 6 1.4 6 4.6 0 1.4-1.3 2.2-3 2.2-1.4 0-2.5-.5-3-1.5 M12 6v12',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5 M12 8h.01',
} as const;

/** A part of a thing's page, under a heading with an icon. */
export function Part({
  icon,
  title,
  children,
}: {
  icon: keyof typeof ICONS;
  title: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-xl border border-line bg-white p-5">
      <h2 id={id} className="mb-3 flex items-center gap-2 font-display text-xl font-bold">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
          className="size-5 shrink-0 text-green"
        >
          <path d={ICONS[icon]} />
        </svg>
        {title}
      </h2>
      {children}
    </section>
  );
}
