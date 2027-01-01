import Image from 'next/image';
import { listingPhotoUrl } from '@storage/api';
import { photoBase } from '@/lib/supabase/public';

/** A listing photo, or a plain panel when there is none yet. */
export function ListingPhoto({
  path,
  alt,
  first,
}: {
  path?: string;
  alt: string;
  /** Near the top of the page, so load it at once instead of when it scrolls into view. */
  first?: boolean;
}) {
  if (!path) {
    // w-full: stretched to the height of what is next to it, its shape would make it too wide.
    return (
      <div className="flex aspect-[4/3] w-full items-center justify-center self-start rounded-xl bg-line text-sm text-muted">
        Photo coming soon
      </div>
    );
  }
  return (
    <Image
      src={listingPhotoUrl(photoBase(), path)}
      alt={alt}
      width={800}
      height={600}
      unoptimized
      loading={first ? 'eager' : 'lazy'}
      className="aspect-[4/3] w-full rounded-xl bg-line object-cover"
    />
  );
}
