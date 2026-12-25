// How an item is described to its owner, with the colours of its group.
import { describeItem, type MyItem } from '@storage/api';
import { statusColors } from '@storage/ui';

export function present(item: MyItem) {
  const described = describeItem(item);
  return { ...described, ...statusColors[described.group] };
}
