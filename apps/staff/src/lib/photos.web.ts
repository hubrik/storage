import { listPhotoSize } from '@storage/core';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ListPhoto, PhotoCrop } from './photos';

// Web build (used for testing in a browser): photos stay in memory until they upload.
export async function keepPhoto(
  cameraUri: string,
  _photoId: string,
  _width: number,
  _height: number,
): Promise<string> {
  return cameraUri;
}

export async function keepListPhoto(
  cameraUri: string,
  photoId: string,
  width: number,
  height: number,
  maxEdge?: number,
): Promise<ListPhoto> {
  const context = ImageManipulator.manipulate(cameraUri);
  context.resize(listPhotoSize(width, height, maxEdge));
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.7, format: SaveFormat.JPEG, base64: true });
  return {
    id: photoId,
    uri: saved.uri,
    width: saved.width,
    height: saved.height,
    // The browser gives the whole data address; the server wants what comes after the comma.
    base64: (saved.base64 ?? '').replace(/^data:[^,]*,/, ''),
  };
}

export async function cutPhoto(uri: string, _photoId: string, crop: PhotoCrop): Promise<string> {
  const context = ImageManipulator.manipulate(uri);
  if (crop) context.crop(crop);
  const image = await context.renderAsync();
  return (await image.saveAsync({ compress: 0.8, format: SaveFormat.JPEG })).uri;
}

export async function readPhoto(uri: string): Promise<ArrayBuffer> {
  return (await fetch(uri)).arrayBuffer();
}

export function forgetPhoto(_uri: string) {}
