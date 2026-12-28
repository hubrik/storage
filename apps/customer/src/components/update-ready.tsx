// Says that a new version of the app is on the phone, just above the tab bar, with a button to start it.
import { radii, touch } from '@storage/ui';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { startNewVersion, useUpdateReady } from '@/lib/app-update';
import { type } from '@/lib/fonts';
import { tapped } from '@/lib/tap';
import { themedStyles, useColors } from '@/lib/theme';

/** Hidden, it still looks for one, and remembers a "Not now". */
export function UpdateReady({ hidden }: { hidden: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const ready = useUpdateReady();
  const [later, setLater] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (hidden || !ready || later) return null;

  async function update() {
    tapped();
    setBusy(true);
    try {
      // The app starts again, so nothing comes after this.
      await startNewVersion();
    } catch {
      setBusy(false);
      setFailed(true);
    }
  }

  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      <Text style={styles.text}>
        {failed ? 'That did not work. Close the app fully and open it again.' : 'Update ready'}
      </Text>
      {!failed && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Update now"
          accessibilityState={{ busy, disabled: busy }}
          disabled={busy}
          onPress={() => void update()}
          style={({ pressed }) => [styles.button, pressed && { opacity: 0.85 }]}
        >
          {busy ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <Text style={styles.buttonText}>Update now</Text>
          )}
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Not now"
        onPress={() => setLater(true)}
        style={styles.close}
      >
        <LineIcon name="close" size={20} color={colors.muted} />
      </Pressable>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    paddingLeft: 16,
    paddingRight: 4,
    paddingVertical: 6,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.green,
    backgroundColor: colors.white,
  },
  text: { flex: 1, fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  button: {
    minHeight: touch.min,
    minWidth: 116,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: colors.green,
  },
  buttonText: { fontFamily: type.semibold, fontSize: 16, color: colors.white },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
}));
