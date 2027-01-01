// The photos of a thing at the top of its page: one large, and all of them small over it, with a plus.
import { smallest, type MyItem } from '@storage/api';
import { touch } from '@storage/ui';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { LineIcon } from '@/components/line-icon';
import { ThingPhoto } from '@/components/thing-photo';
import { type } from '@/lib/fonts';
import { linksTo } from '@/lib/stuff';
import { themedStyles, useColors } from '@/lib/theme';

const HEIGHT = 276;

export function ItemPhotos({
  name,
  pictures,
  urls,
  color,
  onLook,
  onAdd,
  busy,
}: {
  name: string;
  /** The main one first. */
  pictures: MyItem['photos'];
  /** Links to the small ones, by path. */
  urls: Record<string, string>;
  /** Of the box that stands for a photo. */
  color: string;
  onLook: (at: number) => void;
  /** Left out when they may not. */
  onAdd?: () => void;
  busy: boolean;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [chosen, setChosen] = useState<string>();
  const at = Math.max(
    0,
    pictures.findIndex((ph) => ph.id === chosen),
  );
  const shown = pictures[at];
  const path = shown?.storage_path;
  const [big, setBig] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!path) return;
    let gone = false;
    linksTo([path])
      .then((links) => !gone && setBig((was) => ({ ...was, ...links })))
      // The small one stays.
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [path]);

  if (!shown)
    return (
      <View style={[styles.photo, styles.none]}>
        {onAdd ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a photo"
            disabled={busy}
            onPress={onAdd}
            style={({ pressed }) => [styles.first, pressed && { opacity: 0.85 }]}
          >
            <LineIcon name="camera" size={28} color={colors.green} />
            <Text style={styles.firstText}>Add a photo</Text>
          </Pressable>
        ) : (
          <ThingPhoto icon={56} color={color} />
        )}
      </View>
    );

  const small = urls[smallest(shown)];
  const large = big[shown.storage_path];
  const called = (i: number) => `${i === 0 ? 'Main photo' : 'Photo'} of ${name}`;
  const many = pictures.length > 1;
  return (
    <View style={styles.photo}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={many ? `See all ${pictures.length} photos of ${name}` : called(0)}
        onPress={() => onLook(at)}
        style={{ flex: 1 }}
      >
        <ThingPhoto
          photo={small ? { url: small, path: smallest(shown) } : undefined}
          icon={56}
          color={color}
        />
        {large && (
          <ThingPhoto photo={{ url: large, path: shown.storage_path }} icon={56} color={color} />
        )}
      </Pressable>
      {(many || onAdd) && (
        <View pointerEvents="box-none" style={styles.column}>
          {many && (
            <ScrollView
              style={{ flexGrow: 0, flexShrink: 1 }}
              contentContainerStyle={{ gap: 8 }}
              showsVerticalScrollIndicator={false}
            >
              {pictures.map((ph, i) => {
                const url = urls[smallest(ph)];
                return (
                  <Pressable
                    key={ph.id}
                    accessibilityRole="button"
                    accessibilityLabel={called(i)}
                    aria-pressed={i === at}
                    onPress={() => setChosen(ph.id)}
                    style={[styles.small, i === at && styles.smallOn]}
                  >
                    <ThingPhoto
                      photo={url ? { url, path: smallest(ph) } : undefined}
                      icon={24}
                      color={color}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
          {onAdd && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add a photo"
              disabled={busy}
              onPress={onAdd}
              style={({ pressed }) => [styles.small, styles.plus, pressed && { opacity: 0.85 }]}
            >
              <LineIcon name="plus" size={24} color={colors.green} />
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  photo: { height: HEIGHT, overflow: 'hidden', backgroundColor: colors.storedTint },
  none: { height: 180, alignItems: 'center', justifyContent: 'center' },
  first: {
    minHeight: 92,
    minWidth: 150,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 18,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
  firstText: { fontFamily: type.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  column: { position: 'absolute', top: 16, bottom: 16, left: 20, width: touch.min + 8, gap: 8 },
  small: {
    width: touch.min + 8,
    height: touch.min + 8,
    overflow: 'hidden',
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.white,
    backgroundColor: colors.storedTint,
  },
  smallOn: { borderColor: colors.green },
  plus: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.white,
  },
}));
