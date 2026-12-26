import 'server-only';
import { getHomePlan, listOwnPlaces, mayChangeOwnPlaces } from '@storage/api';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { requireCustomer } from '@/lib/auth';

/** One place, with all the others of its owner. Someone on the owner's team can look, not change. */
export const loadPlace = cache(async (param: string) => {
  const id = z.uuid().safeParse(param);
  const { supabase, profile } = await requireCustomer(
    id.success ? `/places/${id.data}` : '/places',
  );
  if (!id.success) notFound();
  const { data, error } = await supabase
    .from('locations')
    .select('owner_id')
    .eq('id', id.data)
    .maybeSingle();
  if (error) throw error;
  if (!data?.owner_id) notFound();
  const mine = data.owner_id === profile.id;
  const [places, on, plan] = await Promise.all([
    listOwnPlaces(supabase, data.owner_id),
    mine ? mayChangeOwnPlaces(supabase, profile.id) : false,
    getHomePlan(supabase, data.owner_id),
  ]);
  const place = places.find((p) => p.id === id.data);
  if (!place) notFound();
  return { supabase, places, place, canChange: mine && on, plan };
});
