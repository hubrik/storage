'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

/** The page of these has the offer in it. */
const OWN_OFFER = ['/places', '/places/plan'];

/** Above the header, for customers on the free plan. Once closed, it stays away for a month. */
export function PlanNotice({ text, cookie }: { text: string; cookie: string }) {
  const path = usePathname();
  const [closed, setClosed] = useState(false);
  if (closed || OWN_OFFER.includes(path)) return null;
  return (
    <aside aria-label="Unlimited plan" className="bg-green-tint text-sm">
      <div className="mx-auto flex max-w-5xl items-center gap-x-3 pl-5 pr-2 sm:pr-5">
        <p className="flex-1 py-2 sm:text-center">
          {text}{' '}
          <Link href="/places/plan" className="font-semibold whitespace-nowrap underline">
            Get Unlimited
          </Link>
        </p>
        <button
          type="button"
          onClick={() => {
            document.cookie = `${cookie}=closed; path=/; max-age=${30 * 86_400}; samesite=lax`;
            setClosed(true);
          }}
          className="flex size-11 shrink-0 items-center justify-center rounded-lg"
        >
          <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true">
            <path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2" />
          </svg>
          <span className="sr-only">Close this message</span>
        </button>
      </div>
    </aside>
  );
}
