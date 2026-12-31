// One thing on the list made from a photo: tick it, fix its name, or send it to its own label.
import { formatCents, makeText, type ListedThing } from '@storage/core';
import { radii, touch } from '@storage/ui';
import { Image } from 'expo-image';
import { Pressable, Text, TextInput, View } from 'react-native';
import { Button } from './primitives';
import { themedStyles, useColors } from '@/lib/theme';

export type PhotoRow = ListedThing & {
  /** Its own piece of the photo. */
  picture?: { id: string; uri: string };
  /** Its photo was not read. It can be tried again. */
  nameless?: boolean;
};

export function PhotoListRow({
  row,
  onChange,
  onLabel,
  spotNext,
  onNameAgain,
}: {
  row: PhotoRow;
  onChange: (change: Partial<PhotoRow>) => void;
  /** Left out where a thing does not get its own label. */
  onLabel?: () => void;
  /** The place is chosen after the list, so a big thing can stay ticked. */
  spotNext?: boolean;
  onNameAgain: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const known = makeText(row);
  const maybe = makeText(row.maybe);
  const tooBig = row.taking && row.size === 'oversized';
  return (
    <View style={[styles.card, row.taking && styles.taking]}>
      <View style={styles.line}>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`Take ${row.title || 'this'}`}
          aria-checked={row.taking}
          onPress={() => onChange({ taking: !row.taking })}
          style={styles.tick}
        >
          <View style={[styles.box, row.taking && styles.boxOn]}>
            {row.taking && <Text style={styles.check}>✓</Text>}
          </View>
        </Pressable>
        {row.picture && (
          <Image
            source={{ uri: row.picture.uri }}
            style={styles.picture}
            contentFit="cover"
            accessibilityLabel={`Photo of ${row.title}`}
          />
        )}
        <TextInput
          accessibilityLabel="Name"
          value={row.title}
          placeholder={row.naming ? 'Finding its name…' : 'Type its name'}
          placeholderTextColor={colors.muted}
          onChangeText={(title) => onChange({ title })}
          maxLength={120}
          multiline
          submitBehavior="blurAndSubmit"
          returnKeyType="done"
          style={[styles.name, !row.taking && styles.staying]}
        />
      </View>
      {row.nameless && !row.title.trim() && (
        <View style={styles.big}>
          <Button label="Try its name again" variant="secondary" onPress={onNameAgain} />
        </View>
      )}
      {known !== '' && (
        <View style={styles.make}>
          <Text style={[styles.note, styles.known]}>{known}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${known}`}
            onPress={() => onChange({ brand: '', model: '' })}
            style={styles.wrong}
          >
            <Text style={styles.wrongText}>Wrong</Text>
          </Pressable>
        </View>
      )}
      {row.estimate != null && (
        <Text style={[styles.note, styles.worth]}>
          {`Worth about ${formatCents(row.estimate)} second-hand`}
        </Text>
      )}
      {maybe !== '' && (
        <View style={styles.big}>
          <Text style={styles.note}>{`Maybe ${maybe}? This is a guess, so check it.`}</Text>
          <Button
            label={`Yes, it is ${maybe}`}
            variant="secondary"
            onPress={() =>
              onChange({
                brand: row.maybe?.brand ?? row.brand,
                model: row.maybe?.model ?? row.model,
                maybe: undefined,
              })
            }
          />
        </View>
      )}
      {tooBig && (
        <View style={styles.big}>
          <Text style={styles.note}>
            {onLabel
              ? 'Looks too big for a bin, so it needs its own label.'
              : spotNext
                ? 'Looks too big for a bin, so it goes in a locker or a floor spot.'
                : 'Looks too big for a bin. Untick it here, then scan a locker or floor spot for it.'}
          </Text>
          {onLabel && <Button label="Label it" onPress={onLabel} />}
          <Button
            label="It fits in the bin"
            variant="secondary"
            onPress={() => onChange({ size: 'large' })}
          />
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  card: {
    borderRadius: radii.md,
    borderWidth: 2,
    borderColor: colors.border,
    backgroundColor: colors.white,
    paddingRight: 12,
  },
  taking: { borderColor: colors.green },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tick: {
    width: touch.staff,
    minHeight: touch.staff + 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  box: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.borderField,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: colors.green, borderColor: colors.green },
  check: { color: colors.white, fontSize: 20, fontWeight: '800' },
  picture: { width: 60, height: 60, borderRadius: radii.sm, backgroundColor: colors.soldTint },
  name: {
    flex: 1,
    minHeight: touch.staff,
    paddingVertical: 12,
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
    textAlignVertical: 'center',
  },
  staying: { color: colors.muted, fontWeight: '400' },
  big: { gap: 10, paddingLeft: 14, paddingBottom: 12 },
  make: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14 },
  known: { flex: 1 },
  worth: { paddingLeft: 14, paddingBottom: 12 },
  wrong: { minHeight: touch.staff, minWidth: touch.staff, justifyContent: 'center' },
  wrongText: {
    fontSize: 16,
    color: colors.ink,
    textDecorationLine: 'underline',
    textAlign: 'right',
  },
  note: { fontSize: 16, color: colors.ink },
}));
