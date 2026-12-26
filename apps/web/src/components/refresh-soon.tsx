'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** While Stripe's confirmation is on its way, look again every few seconds. */
export function RefreshSoon() {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}
