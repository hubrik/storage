'use client';
import { useLayoutEffect } from 'react';

/** Sets light or dark while the browser reads the page, before anything is drawn. */
export function ThemeScript({ code }: { code: string }) {
  // Some pages, like "not found" on a thing, are drawn in the browser only. A script that React
  // adds there does not run, so it is added by hand.
  useLayoutEffect(() => {
    if (document.documentElement.dataset.theme) return;
    const script = document.createElement('script');
    script.textContent = code;
    document.head.append(script);
  }, [code]);
  return (
    <script
      // React warns about a script it draws in the browser, unless its type says it is not one.
      type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: code }}
    />
  );
}
