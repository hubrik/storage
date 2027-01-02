// Hands a file that was made here to the phone's own share sheet, to save, mail or print it.
import { File, Paths } from 'expo-file-system';
import { Platform, Share } from 'react-native';

export const SHARE_VERB = 'Save or send';

/** False when they closed the sheet without doing anything with it. */
export async function shareFile(
  content: string | Uint8Array,
  name: string,
  _type: string,
): Promise<boolean> {
  // Android's share sheet takes no file this way.
  if (Platform.OS !== 'ios')
    throw new Error('Open stor.ist/insurance in your browser to download it.');
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(content);
  try {
    const { action } = await Share.share({ url: file.uri });
    return action !== Share.dismissedAction;
  } finally {
    // It says what they own: nothing of it stays behind here.
    file.delete();
  }
}
