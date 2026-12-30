// While things are being chosen on My stuff: how many are, above the list, and what can be done with them,
// at the bottom of the screen.
import { radii, touch } from '@storage/ui';
import { Pressable, Text, View } from 'react-native';
import { LineIcon, type LineIconName } from '@/components/line-icon';
import { type } from '@/lib/fonts';
import { themedStyles, useColors } from '@/lib/theme';

export function ChosenCount({
  count,
  all,
  allChosen,
  onAll,
  onCancel,
}: {
  /** How many are chosen. */
  count: number;
  /** How many on the screen can be. */
  all: number;
  allChosen: boolean;
  onAll: () => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.line}>
      <Link label="Cancel" onPress={onCancel} />
      <Text role="status" style={styles.count}>
        {count === 0 ? 'Tap to select' : `${count} selected`}
      </Text>
      {all > 1 ? (
        <Link label={allChosen ? 'Select none' : `Select all ${all}`} onPress={onAll} />
      ) : (
        <View />
      )}
    </View>
  );
}

export function ChosenActions({
  onDelete,
  onMove,
  onGive,
  onTag,
  notes,
}: {
  /** Each is left out when it can be done with none of them. */
  onDelete?: () => void;
  onMove?: () => void;
  onGive?: () => void;
  onTag?: () => void;
  /** Why some of it cannot be done with some of them. */
  notes: (string | false)[];
}) {
  const styles = useStyles();
  const why = notes.filter(Boolean).join(' ');
  return (
    <View style={styles.bar}>
      {why !== '' && <Text style={styles.small}>{why}</Text>}
      <View style={styles.actions}>
        <Action icon="trash" label="Delete" onPress={onDelete} />
        <Action icon="tag" label="Tag" onPress={onTag} />
        <Action icon="move" label="Move" onPress={onMove} />
        <Action icon="people" label="Change ownership" onPress={onGive} />
      </View>
    </View>
  );
}

function Link({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.link}>
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

function Action({
  icon,
  label,
  onPress,
}: {
  icon: LineIconName;
  label: string;
  onPress?: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const color = onPress ? colors.ink : colors.muted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !onPress }}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.action, !onPress && styles.off, pressed && { opacity: 0.7 }]}
    >
      <LineIcon name={icon} color={color} />
      <Text style={[styles.actionText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = themedStyles((colors) => ({
  line: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  count: { flexShrink: 1, fontFamily: type.semibold, fontSize: 16, color: colors.ink },
  link: { minHeight: touch.min, minWidth: touch.min, justifyContent: 'center' },
  linkText: {
    fontFamily: type.semibold,
    fontSize: 14,
    color: colors.ink,
    textDecorationLine: 'underline',
  },
  bar: {
    gap: 8,
    padding: 10,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.paper,
    boxShadow: [{ offsetX: 0, offsetY: 4, blurRadius: 16, color: colors.shade }],
  },
  actions: { flexDirection: 'row', gap: 8 },
  // As wide as its words, and the rest shared out.
  action: {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  off: { borderColor: colors.border, backgroundColor: colors.border },
  actionText: { fontFamily: type.semibold, fontSize: 14, textAlign: 'center' },
  small: { fontFamily: type.body, fontSize: 14, lineHeight: 20, color: colors.muted },
}));
