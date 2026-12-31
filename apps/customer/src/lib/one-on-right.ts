// Which end of a shelf is on the left, for someone who stands in the room.
import { getSiteMap } from '@storage/api';
import { slotOneOnRight, wayTo, type OwnPlace } from '@storage/core';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

/** The map says which side of the room a shelf is on. Undefined until known, and for what has no levels. */
export function useOneOnRight(places: OwnPlace[], shelfId: string) {
  const [oneOnRight, setOneOnRight] = useState<boolean>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const siteId = wayTo(places, shelfId)[0]?.id;
    if (!siteId || !places.some((p) => p.id === shelfId && p.kind === 'shelf' && p.levels)) return;
    let gone = false;
    getSiteMap(supabase, siteId)
      .then((map) => {
        const shelf = map.find((p) => p.id === shelfId);
        if (gone) return;
        setFailed(!shelf);
        if (shelf) setOneOnRight(slotOneOnRight(map, shelf));
      })
      // Better no drawing than one that may be the wrong way round.
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
    };
  }, [places, shelfId]);
  return { oneOnRight, failed };
}
