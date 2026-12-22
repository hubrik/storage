'use client';
import Image from 'next/image';
import { useRef, useState } from 'react';

/** The photos of a thing: one large, the rest as thumbnails, and full screen to look closer. */
export function Gallery({
  photos,
  small,
  title,
}: {
  photos: string[];
  /** The same photos, small, for the thumbnails. */
  small: string[];
  title: string;
}) {
  const [at, setAt] = useState(0);
  const [close, setClose] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const many = photos.length > 1;
  // A photo can go while the page is open.
  const current = photos[at] ?? photos[0]!;
  const name = many ? `${title}, photo ${at + 1} of ${photos.length}` : title;

  function step(by: number) {
    setAt((n) => (n + by + photos.length) % photos.length);
    setClose(false);
  }

  return (
    <div>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
        className="relative block w-full cursor-zoom-in overflow-hidden rounded-xl bg-line"
      >
        <Image
          src={current}
          alt={name}
          width={1200}
          height={900}
          unoptimized
          preload={at === 0}
          className="aspect-[4/3] w-full object-contain"
        />
        <span className="absolute bottom-3 right-3 rounded-full bg-ink px-3 py-1.5 text-sm font-semibold text-white">
          Look closer
        </span>
      </button>
      {many && (
        <ul aria-label="Photos" className="mt-3 flex gap-2 overflow-x-auto p-1">
          {photos.map((p, i) => (
            <li key={p} className="shrink-0">
              <button
                type="button"
                aria-label={`Show photo ${i + 1}`}
                aria-pressed={i === at}
                onClick={() => setAt(i)}
                className={`block size-16 overflow-hidden rounded-lg border-2 sm:size-20 ${
                  i === at ? 'border-ink' : 'border-transparent'
                }`}
              >
                <Image
                  src={small[i] ?? p}
                  alt=""
                  width={160}
                  height={160}
                  unoptimized
                  className="size-full object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      <dialog
        ref={dialog}
        aria-label={`Photos of ${title}`}
        onClose={() => setClose(false)}
        onKeyDown={(e) => {
          // While zoomed in, the arrows move around the photo instead.
          if (!many || close) return;
          if (e.key === 'ArrowRight') step(1);
          if (e.key === 'ArrowLeft') step(-1);
        }}
        className="m-0 h-dvh max-h-none w-dvw max-w-none bg-ink text-white open:flex open:flex-col"
      >
        <div className="flex items-center justify-between gap-3 p-3">
          <p aria-live="polite" className="pl-2 text-sm">
            {many ? `Photo ${at + 1} of ${photos.length}` : ''}
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setClose((z) => !z)} className={control}>
              {close ? 'Zoom out' : 'Zoom in'}
            </button>
            <button
              type="button"
              autoFocus
              onClick={() => dialog.current?.close()}
              className={control}
            >
              Close
            </button>
          </div>
        </div>
        <div
          // Focusable while zoomed in, so the arrow keys can scroll it.
          tabIndex={close ? 0 : undefined}
          role={close ? 'group' : undefined}
          aria-label={close ? 'The photo, zoomed in' : undefined}
          className="min-h-0 flex-1 overflow-auto"
        >
          <Image
            src={current}
            alt={name}
            width={1600}
            height={1200}
            unoptimized
            loading="lazy"
            className={
              close ? 'h-auto w-[250%] max-w-none sm:w-[180%]' : 'size-full object-contain'
            }
          />
        </div>
        {many && (
          <div className="flex justify-center gap-3 p-3">
            <button type="button" onClick={() => step(-1)} className={control}>
              Previous
            </button>
            <button type="button" onClick={() => step(1)} className={control}>
              Next
            </button>
          </div>
        )}
      </dialog>
    </div>
  );
}

const control =
  'min-h-11 rounded-full border border-white px-4 font-semibold focus-visible:outline-white';
