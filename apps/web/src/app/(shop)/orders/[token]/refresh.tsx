'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** While the payment is being confirmed, look again every few seconds. */
export function RefreshSoon() {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [router]);
  return null;
}
