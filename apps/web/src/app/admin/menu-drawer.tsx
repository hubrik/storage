'use client';
import { useEffect, useRef } from 'react';

/** The menu button on narrow screens, and the panel it slides in from the left. */
export function MenuDrawer({ children }: { children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();

  // A window made wider shows the side menu instead, so an open panel must not stay over it.
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 64rem)');
    wide.addEventListener('change', close);
    return () => wide.removeEventListener('change', close);
  }, []);

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="flex min-h-11 items-center gap-2 rounded-lg border border-line-strong px-3 text-sm font-semibold"
      >
        <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
          <path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" strokeWidth="2" />
        </svg>
        Menu
      </button>
      <dialog
        ref={dialog}
        aria-label="Menu"
        // Taps on the dimmed page land on the dialog itself; taps on a link go to that page.
        onClick={(e) => {
          const target = e.target as Element;
          if (target === e.currentTarget || target.closest('a')) close();
        }}
        className="drawer m-0 h-dvh max-h-none w-72 max-w-[85vw] bg-white text-ink"
      >
        <div className="flex h-full flex-col">
          <div className="flex justify-end px-3 pt-3">
            <button
              type="button"
              onClick={close}
              className="min-h-11 rounded-lg px-3 text-sm font-semibold underline"
            >
              Close
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}
