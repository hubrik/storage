import type { SiteMapPlace } from '@storage/api';
import { slotsAsSeen, type ShelfGrid, type ShelfPlace } from '@storage/core';

/** How a bin looks on a shelf seen from the front. The same colours as on the map. */
export function binStyle(bin: SiteMapPlace, selected: boolean, small = false): string {
  return `flex h-full min-h-11 w-full items-center justify-center rounded-md border font-semibold ${small ? 'text-xs' : 'px-1 text-sm'} ${
    selected
      ? 'border-ink bg-ink text-white'
      : bin.in_use
        ? 'border-green-dark bg-green-light'
        : 'border-dashed border-field bg-white'
  }`;
}

/** A shelf as seen from the middle of the room, with the top level at the top. */
export function ShelfFront({
  name,
  grid,
  bins,
  oneOnRight,
  small = false,
  cell,
}: {
  name: string;
  grid: ShelfGrid;
  bins: readonly SiteMapPlace[];
  /** From `slotOneOnRight`. */
  oneOnRight: boolean;
  /** To fit next to the map. */
  small?: boolean;
  /** `fromLeft` counts the places as they are seen. */
  cell: (bin: SiteMapPlace | undefined, at: ShelfPlace, fromLeft: number) => React.ReactNode;
}) {
  const binAt = new Map(
    bins.flatMap((b) => {
      const at = grid.places[b.id];
      return at ? [[`${at.level}/${at.slot}`, b] as const] : [];
    }),
  );
  return (
    <div className="overflow-x-auto">
      <table
        aria-label={`${name} from the front`}
        className="w-full border-separate border-spacing-x-0.5 border-spacing-y-0"
      >
        <tbody>
          {Array.from({ length: grid.levels }, (_, i) => grid.levels - i).map((level) => (
            <tr key={level}>
              <th
                scope="row"
                className="w-px whitespace-nowrap pr-1 text-left text-xs font-semibold text-muted"
              >
                Level {level}
              </th>
              {slotsAsSeen(grid.slots, oneOnRight).map((slot, i) => (
                <td
                  key={slot}
                  className={`h-14 border-b-4 border-ink-soft pt-2 ${small ? 'min-w-11' : 'min-w-16'}`}
                >
                  {cell(binAt.get(`${level}/${slot}`), { level, slot }, i + 1)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
