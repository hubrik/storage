import 'server-only';
import { getHomePlan, listOwnPlaces, mayChangeOwnPlaces, whosePlace } from '@storage/api';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { requireCustomer } from '@/lib/auth';
import { whoseIs } from '@/lib/whose';

/** One place, with all the others of its owner. Someone on the owner's team can change what they manage. */
export const loadPlace = cache(async (param: string) => {
  const id = z.uuid().safeParse(param);
  const { supabase, profile } = await requireCustomer(
    id.success ? `/places/${id.data}` : '/places',
  );
  if (!id.success) notFound();
  const it = await whosePlace(supabase, id.data);
  if (!it) notFound();
  const mine = it.owner_id === profile.id;
  const [places, on, plan, whose] = await Promise.all([
    listOwnPlaces(supabase, it.owner_id),
    // Of someone else's account that cannot be read. The database checks when something is changed.
    mine ? mayChangeOwnPlaces(supabase, profile.id) : true,
    getHomePlan(supabase, it.owner_id),
    whoseIs(supabase, profile.id, it),
  ]);
  const place = places.find((p) => p.id === id.data);
  if (!place) notFound();
  const canChange = on && whose.canManage && (whose.current.everything || place.shared);
  /** Things need less than places do: someone who manages only some places can still move those. */
  const canThings = on && whose.canManage;
  return { supabase, profile, places, place, canChange, canThings, mine, whose, plan };
});
