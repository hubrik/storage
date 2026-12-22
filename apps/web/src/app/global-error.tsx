'use client';

import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';
import './globals.css';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);
  return (
    <html lang="en-CA">
      <body className="bg-paper p-8 text-ink">
        <main className="mx-auto max-w-lg space-y-4">
          <h1 className="font-display text-3xl font-bold">Something went wrong</h1>
          <p>We have been told about it. Try again, and if it keeps happening, call or email us.</p>
          <button
            type="button"
            onClick={reset}
            className="min-h-11 rounded-lg bg-green px-4 font-semibold text-white"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
