// Customer photos: pick or take one, shrink it, upload it.
import { addMyPhoto } from '@storage/api';
import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { supabase } from './supabase';

/** A new or chosen picture as a small JPEG. Null when they changed their mind. */
export async function pickPhoto(source: 'camera' | 'library'): Promise<ArrayBuffer | null> {
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new Error('Allow the camera in Settings to take a photo.');
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
  const result =
    source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;

  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > 1600) {
    context.resize(asset.width >= asset.height ? { width: 1600 } : { height: 1600 });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ compress: 0.7, format: SaveFormat.JPEG });
  return (await fetch(saved.uri)).arrayBuffer();
}

export async function pickAndUpload(
  itemId: string,
  source: 'camera' | 'library',
): Promise<boolean> {
  const jpeg = await pickPhoto(source);
  if (!jpeg) return false;
  await addMyPhoto(supabase, itemId, Crypto.randomUUID(), jpeg);
  return true;
}
