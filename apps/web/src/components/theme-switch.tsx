'use client';
import { useSyncExternalStore } from 'react';
import { chooseTheme, isDark, onThemeChange } from '@/lib/theme';

/** Turns dark mode on and off: a line in the menu on phones, a round button on wider screens. */
export function ThemeSwitch() {
  const dark = useSyncExternalStore(onThemeChange, isDark, () => false);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      onClick={() => chooseTheme(!dark)}
      className="flex min-h-11 w-full items-center justify-between rounded-lg px-3 font-semibold hover:bg-paper md:w-11 md:justify-center md:rounded-full md:px-0"
    >
      <span className="md:sr-only">Dark mode</span>
      <svg
        viewBox="0 0 24 24"
        className="size-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {/* Which one shows is up to the CSS, as the server does not know. */}
        <path className="dark:hidden" d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
        <path
          className="hidden dark:block"
          d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
        />
      </svg>
    </button>
  );
}
