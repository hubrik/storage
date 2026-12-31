'use client';
// The photos of a thing of their own, where any of them can become the main one.
import { startTransition, useState, useTransition } from 'react';
import { plain } from '@/components/action-form';
import { FormMessage, type ActionResult } from '@/components/form-message';
import { Gallery } from '@/components/gallery';
import { makeMainPhoto } from './actions';

export type OwnPhoto = { id: string; url: string; small: string };

export function ThingGallery({
  id,
  title,
  photos,
  main,
  canChange,
}: {
  id: string;
  title: string;
  photos: OwnPhoto[];
  /** The one that stands for it in their list. */
  main: string;
  canChange: boolean;
}) {
  const [busy, start] = useTransition();
  const [message, setMessage] = useState<ActionResult>(null);
  return (
    <Gallery
      photos={photos.map((p) => p.url)}
      small={photos.map((p) => p.small)}
      title={title}
      main={photos.length > 1 ? photos.findIndex((p) => p.id === main) : undefined}
    >
      {canChange && photos.length > 1
        ? (at, show) => (
            <div className="mt-3 flex min-h-11 flex-wrap items-center gap-3">
              {photos[at]!.id === main ? (
                <p className="text-sm text-muted">
                  This is the main photo in your list. Pick another one to change that.
                </p>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMessage(null);
                    start(async () => {
                      const result = await makeMainPhoto(id, photos[at]!.id);
                      startTransition(() => {
                        setMessage(result);
                        // The main one comes first.
                        if (result?.ok) show(0);
                      });
                    });
                  }}
                  className={plain}
                >
                  Use as the main photo
                </button>
              )}
              <FormMessage state={message} />
            </div>
          )
        : undefined}
    </Gallery>
  );
}
