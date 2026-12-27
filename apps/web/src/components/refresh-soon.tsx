'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** While something is on its way, such as Stripe's confirmation, look again every few seconds. */
export function RefreshSoon({ every = 3 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), every * 1000);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}
