// Where a new photo comes from: the camera, or the photos on the phone. A layer and not a Modal: iOS
// does not open the camera while a Modal is still closing.
import { radii } from '@storage/ui';
import { useEffect } from 'react';
import { BackHandler, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinkRow } from '@/components/link-row';
import { CloseButton } from '@/components/stuff-sheets';
import { type } from '@/lib/fonts';
import { themedStyles } from '@/lib/theme';

export function AddPhotoSheet({
  title = 'Add a photo',
  onPick,
  onRemove,
  onClose,
}: {
  title?: string;
  /** It closes first. */
  onPick: (source: 'camera' | 'library') => void;
  /** Where there is one photo, and it can go. */
  onRemove?: () => void;
  onClose: () => void;
}) {
  const styles = useStyles();

  // The back button of an Android phone closes this first.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);

  function pick(source: 'camera' | 'library') {
    onClose();
    onPick(source);
  }

  return (
    <Animated.View
      role="dialog"
      aria-modal
      aria-label={title}
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
      entering={FadeIn.duration(150)}
      exiting={FadeOut.duration(150)}
      style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end' }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close adding a photo"
        onPress={onClose}
        style={[StyleSheet.absoluteFill, styles.shade]}
      />
      <SafeAreaView edges={['bottom']} style={styles.sheet}>
        <View style={styles.top}>
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          <CloseButton onPress={onClose} />
        </View>
        <LinkRow icon="camera" label="Take a photo" onPress={() => pick('camera')} />
        <LinkRow icon="photos" label="Choose from your photos" onPress={() => pick('library')} />
        {onRemove && (
          <LinkRow
            icon="trash"
            label="Remove the photo"
            onPress={() => {
              onClose();
              onRemove();
            }}
          />
        )}
      </SafeAreaView>
    </Animated.View>
  );
}

const useStyles = themedStyles((colors) => ({
  shade: { backgroundColor: colors.shade },
  sheet: {
    padding: 20,
    gap: 12,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    backgroundColor: colors.paper,
  },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontFamily: type.heading, fontSize: 22, lineHeight: 28, color: colors.ink },
}));
