// The photos of a thing in the shop, to swipe through. Anyone may see these, so their links stay.
import { listingPhotoUrl, type StorefrontItem } from '@storage/api';
import type { ViewerPhoto } from '@/components/photo-viewer';
import { serverUrl } from './supabase';

export const shopPhotos = (item: Pick<StorefrontItem, 'photos' | 'small_photos'>): ViewerPhoto[] =>
  item.photos.map((path, i) => {
    const url = listingPhotoUrl(serverUrl, path);
    const small = item.small_photos[i];
    const smallUrl = small && listingPhotoUrl(serverUrl, small);
    // The list remembers a small one by its link.
    return { key: url, url, small: smallUrl ? { url: smallUrl, path: smallUrl } : undefined };
  });
