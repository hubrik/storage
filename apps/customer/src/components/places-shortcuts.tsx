// What is done most often with places, in one row above whose places they are. A plain row and not one
// that scrolls sideways: iOS 26 blurs the top edge of a scroll view this near the top of the screen.
import { radii } from '@storage/ui';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Pressable, Text, View } from 'react-native';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { type } from '@/lib/fonts';
import { SITE_URL } from '@/lib/own-places';
import { themedStyles, useColors } from '@/lib/theme';

export const printLabels = () => void WebBrowser.openBrowserAsync(`${SITE_URL}/places/labels`);

export function PlacesShortcuts({
  toDo,
  onAdd,
  addOff = false,
  labels,
}: {
  /** How many things there are to do. */
  toDo: number;
  /** Adds a place. Left out where they may not. */
  onAdd?: () => void;
  addOff?: boolean;
  /** Whether they can print labels here. */
  labels: boolean;
}) {
  const styles = useStyles();
  return (
    <View role="group" aria-label="Shortcuts" style={styles.row}>
      <Shortcut icon="qr" label="Scan" onPress={() => router.push('/places/scan')} />
      <Shortcut
        icon="check"
        label="To do"
        badge={toDo}
        onPress={() => router.push('/places/to-do')}
      />
      {onAdd && (
        <Shortcut icon="plus" label="Add" hint="Adds a place" off={addOff} onPress={onAdd} />
      )}
      {labels && (
        <Shortcut
          icon="printer"
          label="Labels"
          hint="Opens the website to print labels"
          onPress={printLabels}
        />
      )}
    </View>
  );
}

function Shortcut({
  icon,
  label,
  hint,
  badge = 0,
  off = false,
  onPress,
}: {
  icon: LineIconName;
  label: string;
  hint?: string;
  badge?: number;
  off?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={hint}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && styles.pressed, off && styles.off]}
    >
      <LineIcon name={icon} size={24} color={colors.green} />
      <Text style={styles.label} numberOfLines={1} maxFontSizeMultiplier={1.3}>
        {label}
      </Text>
      {/* Last, so that it is read out as "To do, 19". */}
      {badge > 0 && (
        <View style={styles.badge}>
          <Text style={styles.badgeText} maxFontSizeMultiplier={1.2}>
            {badge > 99 ? '99+' : badge}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  row: { flexDirection: 'row', gap: 8, marginTop: 12 },
  button: {
    flex: 1,
    minHeight: 64,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  pressed: { opacity: 0.85 },
  off: { opacity: 0.5 },
  label: { fontFamily: type.semibold, fontSize: 14, lineHeight: 18, color: colors.ink },
  // Beside the icon, so that it hides none of it.
  badge: {
    position: 'absolute',
    top: 4,
    left: '50%',
    marginLeft: 9,
    minWidth: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.saleOrange,
  },
  badgeText: { fontFamily: type.semibold, fontSize: 12, lineHeight: 16, color: colors.white },
}));
