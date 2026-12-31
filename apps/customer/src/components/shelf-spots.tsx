// Where on a shelf with levels a bin goes: the shelf from the front, with its free places to tap.
import {
  gridForBin,
  ownPlacesIn,
  ownShelfGrid,
  type OwnPlace,
  type ShelfGrid,
  type ShelfPlace,
} from '@storage/core';
import { ActivityIndicator } from 'react-native';
import { Body, Outcome } from '@/components/primitives';
import { ShelfFront } from '@/components/shelf-front';
import { useOneOnRight } from '@/lib/one-on-right';
import { useColors } from '@/lib/theme';

export function ShelfSpots({
  places,
  shelf,
  bin,
  busy,
  onPick,
}: {
  places: OwnPlace[];
  shelf: OwnPlace;
  bin: OwnPlace;
  busy: boolean;
  onPick: (grid: ShelfGrid, to: ShelfPlace) => void;
}) {
  const colors = useColors();
  const { oneOnRight, failed } = useOneOnRight(places, shelf.id);
  const grid = gridForBin(places, shelf, bin);
  if (!grid) return null;
  if (failed) return <Outcome text="The locker could not be loaded. Pull down to try again." />;
  if (oneOnRight === undefined || busy) return <ActivityIndicator color={colors.green} />;
  const now = ownShelfGrid(places, shelf)?.places[bin.id];
  const taken = Object.keys(grid.places).length + (now ? 1 : 0);
  const full = taken >= grid.levels * grid.slots;
  return (
    <>
      <Body muted>
        {full
          ? `Every place in ${shelf.name} is taken. Move another bin first.`
          : grid.slots > 3
            ? 'Tap a free place. Swipe sideways to see the whole locker.'
            : 'Tap a free place.'}
      </Body>
      <ShelfFront
        shelf={shelf}
        grid={grid}
        places={ownPlacesIn(places, shelf.id).filter((p) => p.id !== bin.id)}
        oneOnRight={oneOnRight}
        now={now && { ...now, name: bin.name }}
        onPick={(to) => onPick(grid, to)}
      />
    </>
  );
}
