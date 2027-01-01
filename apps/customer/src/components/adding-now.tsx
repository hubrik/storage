// What is still going on with the things to add, so that it never looks as if nothing happened:
// photos coming from the phone, then onto the list, their names, and at the end on their way to us.
import { count } from '@storage/core';
import { radii } from '@storage/ui';
import { ActivityIndicator, Text, View } from 'react-native';
import { type } from '@/lib/fonts';
import type { Progress, Snaps } from '@/lib/snaps';
import { themedStyles, useColors } from '@/lib/theme';

type Now = { text: string; detail?: string; progress?: Progress };

/** The first of these that is going on. */
function goingOn({ sending, fetching, adding, pending, rows }: Snaps): Now | undefined {
  const next = ({ done, total }: Progress) => `${Math.min(done + 1, total)} of ${total}`;
  if (sending) return { text: `Saving photo ${next(sending)}…`, progress: sending };
  if (pending > 0)
    return {
      text: `Adding photo ${next(adding)}…`,
      detail: 'Stay here until they are all on the list.',
      progress: adding,
    };
  if (fetching)
    return {
      text: 'Getting your photos…',
      detail: 'Many photos can take a minute. Stay here until they are on the list.',
    };
  const unnamed = rows.filter((r) => r.naming && !r.title.trim()).length;
  if (unnamed > 0)
    return {
      text: `Finding the ${unnamed === 1 ? 'name' : 'names'} of ${count(unnamed, 'thing')}…`,
    };
}

export function AddingNow({ snaps }: { snaps: Snaps }) {
  const colors = useColors();
  const styles = useStyles();
  const now = goingOn(snaps);
  if (!now) return null;
  const { text, detail, progress } = now;
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <View style={styles.row}>
        <ActivityIndicator color={colors.green} accessibilityLabel={text} />
        <View style={{ flex: 1 }}>
          <Text style={styles.text}>{text}</Text>
          {detail && <Text style={styles.detail}>{detail}</Text>}
        </View>
      </View>
      {progress && progress.total > 1 && (
        <View style={styles.track}>
          <View style={[styles.bar, { width: `${(progress.done / progress.total) * 100}%` }]} />
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  card: {
    gap: 12,
    padding: 14,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.green,
    backgroundColor: colors.greenTint,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  detail: { fontFamily: type.body, fontSize: 15, lineHeight: 21, color: colors.ink },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.white },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.green },
}));
