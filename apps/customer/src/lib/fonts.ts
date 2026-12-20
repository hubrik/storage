// The mockup's type: Space Grotesk for headings, Inter for everything else.
import { Inter_400Regular, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk';

export const fontAssets = {
  Inter_400Regular,
  Inter_600SemiBold,
  Inter_700Bold,
  SpaceGrotesk_700Bold,
};

export const type = {
  heading: 'SpaceGrotesk_700Bold',
  body: 'Inter_400Regular',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;
