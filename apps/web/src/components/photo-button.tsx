'use client';
import { photosLabel } from '@storage/api';
import { useState } from 'react';
import { PhotoViewer, type ViewerPhoto } from './photo-viewer';

/** The photo of a thing in a list. Tapping it opens all its photos, to swipe through. */
export function PhotoButton({
  title,
  href,
  photos,
  load,
  className = '',
  children,
}: {
  title: string;
  /** The thing's own page. */
  href: string;
  photos: ViewerPhoto[];
  /** Gets the links, when they are only made for someone who looks. */
  load?: () => Promise<ViewerPhoto[]>;
  className?: string;
  /** The photo as it is in the list. */
  children: React.ReactNode;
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
        className={`relative block cursor-zoom-in overflow-hidden ${className}`}
      >
        {children}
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

/** Says that there is more than the one photo in the list. */
export function PhotoCount({ count }: { count: number }) {
  if (count < 2) return null;
  return (
    <span
      aria-hidden
      className="absolute right-2 bottom-2 rounded-full bg-ink px-2.5 py-0.5 text-xs font-semibold text-white"
    >
      {count} photos
    </span>
  );
}
