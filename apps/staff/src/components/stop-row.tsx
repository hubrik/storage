// One thing at a stop: tap it to label it, or tap Change to rename, move or remove it.
import { radii, touch } from '@storage/ui';
import { Pressable, Text, View } from 'react-native';
import type { StopThing } from '@/lib/stops';
import { themedStyles, useColors } from '@/lib/theme';

export function StopRow({
  thing,
  locked,
  onPress,
  onChange,
}: {
  thing: StopThing;
  /** The customer signed for the list. */
  locked: boolean;
  onPress: () => void;
  onChange: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const next = thing.scanned ? ', scanned' : thing.problem ? ', not saved' : ', label and scan';
  return (
    <View style={[styles.row, thing.scanned && styles.scanned, !!thing.problem && styles.problem]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${thing.title}${next}`}
        disabled={thing.scanned || locked}
        onPress={onPress}
        style={styles.main}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{thing.title}</Text>
          {thing.size && <Text style={styles.small}>{thing.size}</Text>}
          {thing.problem && (
            <Text style={[styles.small, { color: colors.danger }]}>
              {thing.problem === 'label'
                ? 'Not saved: its label was refused. Tap to label it again.'
                : 'Not saved: its bin was refused. Tap to see why.'}
            </Text>
          )}
        </View>
        <Text style={[styles.state, thing.scanned && { color: colors.green }]}>
          {thing.scanned ? `✓ ${thing.label ?? ''}` : 'Label it'}
        </Text>
      </Pressable>
      {!locked && thing.problem !== 'bin' && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Change ${thing.title}`}
          onPress={onChange}
          style={styles.change}
        >
          <Text style={styles.changeText}>Change</Text>
        </Pressable>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  row: {
    flexDirection: 'row',
    borderRadius: radii.md,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.white,
    overflow: 'hidden',
  },
  scanned: { borderColor: colors.green, backgroundColor: colors.greenTint },
  problem: { borderColor: colors.danger },
  main: {
    flex: 1,
    minHeight: touch.staff,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: { fontSize: 19, fontWeight: '700', color: colors.ink },
  small: { fontSize: 15, color: colors.muted },
  state: { fontSize: 16, fontWeight: '700', color: colors.ink },
  change: {
    minHeight: touch.staff,
    minWidth: 84,
    alignItems: 'center',
    justifyContent: 'center',
    borderLeftWidth: 1,
    borderLeftColor: colors.border,
  },
  changeText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
    textDecorationLine: 'underline',
  },
}));
