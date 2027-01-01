// What someone means to do with a thing: Sell, Repair, Donate, Store, Recycle or Garbage.
import { TAGS_HINT } from '@storage/api';
import { TAG_LABELS, THING_TAGS, type ThingTag } from '@storage/core';
import { View } from 'react-native';
import { Body } from '@/components/primitives';
import { Group, Pill } from '@/components/shop-filters';
import { tapped } from '@/lib/tap';

export function ThingTags({
  on,
  counts,
  onToggle,
}: {
  on: readonly ThingTag[];
  /** How many of several things have each. Left out for one thing. */
  counts?: Partial<Record<ThingTag, number>>;
  onToggle: (tag: ThingTag) => void;
}) {
  return (
    <View style={{ gap: 10 }}>
      <Group
        title="Tags"
        // The page of one thing has its own heading above it.
        heading={counts ? undefined : <></>}
      >
        {THING_TAGS.map((tag) => (
          <Pill
            key={tag}
            label={TAG_LABELS[tag]}
            count={counts?.[tag] || undefined}
            on={on.includes(tag)}
            onPress={() => {
              tapped();
              onToggle(tag);
            }}
          />
        ))}
      </Group>
      <Body muted>{TAGS_HINT}</Body>
    </View>
  );
}
