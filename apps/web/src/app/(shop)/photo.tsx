import Image from 'next/image';
import { listingPhotoUrl } from '@storage/api';
import { photoBase } from '@/lib/supabase/public';

/** A listing photo, or a plain panel when there is none yet. */
export function ListingPhoto({ path, alt }: { path?: string; alt: string }) {
  if (!path) {
    return (
      <div className="flex aspect-[4/3] items-center justify-center rounded-xl bg-line text-sm text-muted">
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
      className="aspect-[4/3] w-full rounded-xl bg-line object-cover"
    />
  );
}
