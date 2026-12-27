import { getSiteMap } from '@storage/api';
import { slotOneOnRight, wayTo } from '@storage/core';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { MapEditor } from '@/app/admin/map/editor';
import { ShelfEditor } from '@/app/admin/map/shelf-editor';
import { mapHref, onPlan, placesIn } from '@/lib/site-map';
import { saveOwnMap, saveOwnShelf } from '../../actions';
import { loadPlace } from '../../load';

export const metadata: Metadata = { title: 'Arrange the map' };

export default async function ArrangePage({ params }: { params: Promise<{ id: string }> }) {
  const { supabase, places, place, canChange } = await loadPlace((await params).id);
  const map = await getSiteMap(supabase, wayTo(places, place.id)[0]!.id);
  const drawn = map.find((p) => p.id === place.id);
  const shelf = place.kind === 'shelf';
  if (!canChange || !drawn || place.kind === 'bin' || place.kind === 'spot')
    redirect(mapHref(place.id, false, 'own'));
  // Nothing to arrange yet: its page is where things are added.
  if (!shelf && onPlan(map, place.id).length === 0) redirect(mapHref(place.id, false, 'own'));
  return (
    <>
      <h1 className="font-display text-3xl font-bold">Arrange {place.name}</h1>
      {shelf ? (
        <ShelfEditor
          key={place.id}
          shelf={drawn}
          bins={placesIn(map, place.id)}
          oneOnRight={slotOneOnRight(map, drawn)}
          action={saveOwnShelf}
          home="own"
        />
      ) : (
        <MapEditor key={place.id} places={map} room={drawn} action={saveOwnMap} home="own" />
      )}
    </>
  );
}
