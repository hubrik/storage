// A thing in a two-column grid: its photo, name and one short line.
import { colors } from '@storage/ui';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { BoxIcon } from '@/components/item-icon';
import { type } from '@/lib/fonts';

export function ThingCard({
  name,
  meta,
  note,
  chip,
  photo,
  fg,
  bg,
  onPress,
}: {
  name: string;
  meta: string;
  note?: string;
  chip?: string;
  photo?: string;
  fg: string;
  bg: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.85 }]}
    >
      <View style={[styles.tile, { backgroundColor: bg }]}>
        {photo ? (
          <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <BoxIcon size={52} color={fg} />
        )}
        {chip && <Text style={[styles.chip, { color: fg }]}>{chip}</Text>}
      </View>
      <View style={{ padding: 12, paddingTop: 10 }}>
        <Text style={styles.name} numberOfLines={2}>
          {name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {meta}
        </Text>
        {note && (
          <Text style={styles.meta} numberOfLines={1}>
            {note}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    maxWidth: '50%',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    backgroundColor: colors.white,
    overflow: 'hidden',
  },
  tile: { height: 112, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  chip: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: 'hidden',
    fontFamily: type.bold,
    fontSize: 11,
    backgroundColor: colors.white,
  },
  name: { fontFamily: type.semibold, fontSize: 14, lineHeight: 18, color: colors.ink },
  meta: { marginTop: 4, fontFamily: type.body, fontSize: 12, color: colors.muted },
});
