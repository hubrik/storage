'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export type ViewerPhoto = {
  /** Left out while its link is still on its way. */
  src?: string;
  /** A small copy, shown until the photo itself is there. */
  small?: string;
};

/** The photos of a thing, full screen: swipe, use the arrows, or zoom in. Open while it is on the page. */
export function PhotoViewer({
  photos,
  title,
  start = 0,
  href,
  error,
  onSee,
  onClose,
}: {
  photos: ViewerPhoto[];
  title: string;
  start?: number;
  /** The thing's own page, when that is not the page this is on. */
  href?: string;
  error?: string;
  /** Told which photo is in view. */
  onSee?: (at: number) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closer = useRef<HTMLButtonElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(start);
  const [zoomed, setZoomed] = useState(false);
  const many = photos.length > 1;
  // A photo can go while this is open.
  const at = Math.min(seen, photos.length - 1);
  const current = photos[at]!;
  const nameOf = (i: number) => (many ? `${title}, photo ${i + 1} of ${photos.length}` : title);

  // On opening, and when the row of photos comes back after zooming in.
  const back = useRef(at);
  useEffect(() => {
    back.current = at;
  }, [at]);
  useLayoutEffect(() => {
    if (!dialog.current?.open) {
      dialog.current?.showModal();
      // Not with autoFocus: React does that before the dialog is open.
      closer.current?.focus();
    }
    if (!zoomed) show(back.current, 'instant');
  }, [zoomed]);

  function show(i: number, behavior: ScrollBehavior) {
    const row = track.current;
    row?.scrollTo({ left: i * row.clientWidth, behavior });
  }

  function see(i: number) {
    if (i === at) return;
    setSeen(i);
    onSee?.(i);
  }

  function step(by: number) {
    const next = (at + by + photos.length) % photos.length;
    if (zoomed) {
      see(next);
      setZoomed(false);
      return;
    }
    // From the last to the first at once, not past all of them.
    const far = Math.abs(next - at) > 1;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    show(next, far || still ? 'instant' : 'smooth');
  }

  return (
    <dialog
      ref={dialog}
      aria-label={`Photos of ${title}`}
      onClose={onClose}
      onKeyDown={(e) => {
        // While zoomed in, the arrows move around the photo instead.
        if (!many || zoomed || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
        e.preventDefault();
        step(e.key === 'ArrowRight' ? 1 : -1);
      }}
      className="m-0 h-dvh max-h-none w-dvw max-w-none bg-ink text-white dark:bg-black dark:text-ink open:flex open:flex-col"
    >
      <div className="flex items-center justify-between gap-3 p-3">
        <p aria-live="polite" className="pl-2 text-sm">
          {many ? `Photo ${at + 1} of ${photos.length}` : ''}
        </p>
        <div className="flex gap-2">
          {current.src && (
            <button type="button" onClick={() => setZoomed((z) => !z)} className={control}>
              {zoomed ? 'Zoom out' : 'Zoom in'}
            </button>
          )}
          <button
            ref={closer}
            type="button"
            onClick={() => dialog.current?.close()}
            className={control}
          >
            Close
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="px-5 pb-3 text-center">
          {error}
        </p>
      )}
      {zoomed && current.src ? (
        <div
          // Focusable, so the arrow keys can scroll it.
          tabIndex={0}
          role="group"
          aria-label="The photo, zoomed in"
          className="min-h-0 flex-1 overflow-auto"
        >
          <Image
            src={current.src}
            alt={nameOf(at)}
            width={1600}
            height={1200}
            unoptimized
            className="h-auto w-[250%] max-w-none sm:w-[180%]"
          />
        </div>
      ) : (
        <div
          ref={track}
          // Focusable, like anything that scrolls.
          tabIndex={many ? 0 : undefined}
          role="group"
          aria-label="Photos"
          onScroll={(e) => {
            const { scrollLeft, clientWidth } = e.currentTarget;
            if (clientWidth > 0)
              see(Math.min(photos.length - 1, Math.max(0, Math.round(scrollLeft / clientWidth))));
          }}
          className="flex min-h-0 flex-1 snap-x snap-mandatory [scrollbar-width:none] overflow-x-auto overflow-y-hidden overscroll-contain"
        >
          {photos.map((p, i) => (
            <div
              key={i}
              aria-hidden={i !== at}
              className="relative h-full w-full shrink-0 snap-center snap-always"
            >
              {p.small && p.small !== p.src && (
                // eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URLs
                <img
                  src={p.small}
                  alt={p.src ? '' : nameOf(i)}
                  className="absolute inset-0 size-full object-contain"
                />
              )}
              {p.src && (
                <Image
                  src={p.src}
                  alt={nameOf(i)}
                  width={1600}
                  height={1200}
                  unoptimized
                  // The ones next to it are ready before they are swiped to.
                  loading={Math.abs(i - at) <= 1 ? 'eager' : 'lazy'}
                  className="relative size-full object-contain"
                />
              )}
            </div>
          ))}
        </div>
      )}
      {(many || href) && (
        <div className="flex flex-wrap justify-center gap-3 p-3">
          {many && (
            <button type="button" onClick={() => step(-1)} className={control}>
              Previous
            </button>
          )}
          {href && (
            <Link
              href={href}
              prefetch={false}
              className={`inline-flex items-center bg-white text-ink ${control}`}
            >
              See details
            </Link>
          )}
          {many && (
            <button type="button" onClick={() => step(1)} className={control}>
              Next
            </button>
          )}
        </div>
      )}
    </dialog>
  );
}

const control =
  'min-h-11 rounded-full border border-white px-4 font-semibold focus-visible:outline-white dark:border-ink dark:focus-visible:outline-ink';
