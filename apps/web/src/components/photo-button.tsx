'use client';
import { photosLabel } from '@storage/api';
import { useState } from 'react';
import { PhotoViewer, type ViewerPhoto } from './photo-viewer';

/** On the photo of a thing in a list: opens its photos, to swipe through. The rest of the card is a link. */
export function PhotoButton({
  title,
  href,
  photos,
  load,
}: {
  title: string;
  /** The thing's own page. */
  href: string;
  photos: ViewerPhoto[];
  /** Gets the links, when they are only made for someone who looks. */
  load?: () => Promise<ViewerPhoto[]>;
}) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<ViewerPhoto[]>();
  const [error, setError] = useState<string>();

  function look() {
    setOpen(true);
    setError(undefined);
    load?.()
      .then(setLoaded)
      .catch(() => setError('Could not load the photos. Close this and try again.'));
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={photosLabel(title, photos.length)}
        onClick={look}
        // Larger than it looks, to be easy to tap.
        className="group/photos absolute right-0 bottom-0 flex min-h-11 min-w-11 cursor-zoom-in items-end justify-end p-2"
      >
        <span className="flex h-7 items-center gap-1.5 rounded-full bg-ink px-2 text-xs font-semibold text-white dark:bg-black dark:text-ink group-hover/photos:underline">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
            className="size-4"
          >
            <path d="M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M15 9h.01" />
          </svg>
          {photos.length > 1 && photos.length}
        </span>
      </button>
      {open && (
        <PhotoViewer
          photos={loaded ?? photos}
          title={title}
          href={href}
          error={error}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}
