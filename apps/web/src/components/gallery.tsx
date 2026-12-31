'use client';
import Image from 'next/image';
import { useState, type ReactNode } from 'react';
import { PhotoViewer } from './photo-viewer';

/** The photos of a thing: one large, the rest as thumbnails, and full screen to look closer. */
export function Gallery({
  photos,
  small,
  title,
  main,
  children,
}: {
  photos: string[];
  /** The same photos, small, for the thumbnails. */
  small: string[];
  title: string;
  /** Which one is marked as the main photo. */
  main?: number;
  /** Goes under the photos, for the one that is shown. */
  children?: (at: number, show: (at: number) => void) => ReactNode;
}) {
  const [seen, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const many = photos.length > 1;
  // A photo can go while the page is open.
  const at = Math.min(seen, photos.length - 1);
  const current = photos[at]!;
  const name = many ? `${title}, photo ${at + 1} of ${photos.length}` : title;

  return (
    <div>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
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
                aria-label={`Show photo ${i + 1}${i === main ? ', the main photo' : ''}`}
                aria-pressed={i === at}
                onClick={() => setAt(i)}
                className={`relative block size-16 overflow-hidden rounded-lg border-2 sm:size-20 ${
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
                {i === main && (
                  <span className="absolute right-1 bottom-1 rounded-full bg-ink p-1 text-white">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden
                      className="size-3"
                    >
                      <path d="M5 12l5 5L20 7" />
                    </svg>
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {children?.(at, setAt)}

      {open && (
        <PhotoViewer
          photos={photos.map((src, i) => ({ src, small: small[i] }))}
          title={title}
          start={at}
          onSee={setAt}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
