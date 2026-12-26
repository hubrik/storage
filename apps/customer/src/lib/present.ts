// How an item is described to its owner, with the colours of its group.
import { describeItem, type MyItem } from '@storage/api';
import { statusColorsOf, type Colors } from '@storage/ui';

export function present(item: MyItem, colors: Colors) {
  const described = describeItem(item);
  return { ...described, ...statusColorsOf(colors)[described.group] };
}
