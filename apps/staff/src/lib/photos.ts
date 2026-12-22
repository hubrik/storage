// Photos are shrunk and kept in the app's own folder until they have uploaded,
// so a photo taken with no signal survives the app being closed.
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

const MAX_EDGE = 1600;

function photoDir(): Directory {
  const dir = new Directory(Paths.document, 'pending-photos');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

/** Shrink a camera photo and keep it until upload. Returns the kept file's uri. */
export async function keepPhoto(
  cameraUri: string,
  photoId: string,
  width: number,
  height: number,
): Promise<string> {
  const context = ImageManipulator.manipulate(cameraUri);
  if (Math.max(width, height) > MAX_EDGE) {
    context.resize(width >= height ? { width: MAX_EDGE } : { height: MAX_EDGE });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.7, format: SaveFormat.JPEG });
  const target = new File(photoDir(), `${photoId}.jpg`);
  await new File(saved.uri).move(target);
  return target.uri;
}

export async function readPhoto(uri: string): Promise<ArrayBuffer> {
  return new File(uri).arrayBuffer();
}

export function forgetPhoto(uri: string) {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Already gone.
  }
}
