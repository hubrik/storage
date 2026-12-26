'use client';
import { useEffect, useState } from 'react';
import { errorMessage } from './errors';

/** For a button that goes to a page of Stripe's. `find` gives its address, or nothing to stay here. */
export function useStripePage() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  // The browser's Back can bring this page back as it was left, with the button still busy.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(false);
    };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, []);

  async function open(find: () => Promise<string | undefined>) {
    setBusy(true);
    setError(undefined);
    try {
      const url = await find();
      // Still busy while the browser goes there.
      if (url) return window.location.assign(url);
    } catch (e) {
      setError(errorMessage(e));
    }
    setBusy(false);
  }

  return { busy, error, open };
}
