// In a browser there is no photo library: the photos are downloaded.
export const SAVED_IN = 'your downloads';

export async function savePhotos(photos: { id: string; url: string }[]): Promise<void> {
  for (const { id, url } of photos) {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error('Could not get the photos. Check your connection.');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(await answer.blob());
    link.download = `${id}.jpg`;
    link.click();
    URL.revokeObjectURL(link.href);
  }
}
