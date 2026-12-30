// What someone means to do with a thing: Sell, Repair, Donate, Store, Recycle or Garbage.
import { TAGS_HINT } from '@storage/api';
import { TAG_LABELS, THING_TAGS, type ThingTag } from '@storage/core';
import { View } from 'react-native';
import { PartHeading } from '@/components/part-heading';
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
        // On the page of one thing it is a part like the others.
        heading={counts ? undefined : <PartHeading icon="tag" title="Tags" />}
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
