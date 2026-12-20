// Web build (used for testing in a browser): photos stay in memory until they upload.
export async function keepPhoto(
  cameraUri: string,
  _photoId: string,
  _width: number,
  _height: number,
): Promise<string> {
  return cameraUri;
}

export async function readPhoto(uri: string): Promise<ArrayBuffer> {
  return (await fetch(uri)).arrayBuffer();
}

export function forgetPhoto(_uri: string) {}
