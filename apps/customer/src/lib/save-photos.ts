// Puts photos of a thing in the photo library of the phone, for another app to pick from.
import { File, Paths } from 'expo-file-system';
import { Asset, requestPermissionsAsync } from 'expo-media-library';

export const SAVED_IN = 'your photo library';

export async function savePhotos(photos: { id: string; url: string }[]): Promise<void> {
  // Only to add: we do not look at what is in there.
  const permission = await requestPermissionsAsync(true, ['photo']);
  if (!permission.granted)
    throw new Error('Allow STOR.IST to add photos in Settings, then try again.');
  for (const { id, url } of photos) {
    const file = new File(Paths.cache, `sell-${id}.jpg`);
    await File.downloadFileAsync(url, file, { idempotent: true });
    await Asset.create(file.uri);
    file.delete();
  }
}
