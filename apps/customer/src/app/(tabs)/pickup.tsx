// The four ways things go to and from our storage, and what is booked for each.
import {
  getMyBookings,
  getMyOpenDelivery,
  getMyOpenPickup,
  listMyItems,
  listSites,
  pickupWhen,
  whoseTitle,
} from '@storage/api';
import { dayName, OFFICE_TZ, windowLabel } from '@storage/core';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import Animated from 'react-native-reanimated';
import { LinkRow } from '@/components/link-row';
import { Body } from '@/components/primitives';
import { ScreenTitle } from '@/components/screen-title';
import { SlidingScreen } from '@/components/slide-away';
import { WhoseThings } from '@/components/whose-things';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';

/** When each one is booked for. */
type Booked = { pickup?: string; delivery?: string; dropOff?: string; retrieve?: string };

async function whatIsBooked(ownerId: string): Promise<Booked> {
  const [coming, delivery, bookings, items, sites] = await Promise.all([
    getMyOpenPickup(supabase, ownerId),
    getMyOpenDelivery(supabase, ownerId),
    getMyBookings(supabase),
    listMyItems(supabase, ownerId),
    listSites(supabase),
  ]);
  const clock = (siteId?: string) => sites.find((s) => s.id === siteId)?.timezone ?? OFFICE_TZ;
  // Those of everyone whose team they are on come along.
  const next = bookings.find((b) => b.items.some((i) => items.some((m) => m.id === i.item_id)));
  const when = coming ? pickupWhen(coming, clock(coming.site_id)) : undefined;
  return {
    pickup: coming?.window ? undefined : when,
    dropOff: coming?.window ? when : undefined,
    delivery: delivery ? dayName(delivery.delivery_date) : undefined,
    retrieve: next && windowLabel(next.window, clock(next.window.site_id)),
  };
}

export default function PickupTab() {
  const { current } = useTeams();
  const { ownerId, name: owner } = current;
  const [loaded, setLoaded] = useState<{ for: string; booked: Booked }>();

  // The four choices work without it, so nothing is said when it does not load.
  const load = useCallback(async () => {
    if (!ownerId) return;
    try {
      setLoaded({ for: ownerId, booked: await whatIsBooked(ownerId) });
    } catch {
      setLoaded(undefined);
    }
  }, [ownerId]);
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  const booked = loaded?.for === ownerId ? loaded?.booked : undefined;

  const door = owner ? 'their' : 'your';
  const line = (when: string | undefined, about: string) => (when ? `Booked for ${when}` : about);

  return (
    <SlidingScreen
      header={
        <>
          <ScreenTitle>{owner ? whoseTitle(current, 'pickups') : 'Pickup'}</ScreenTitle>
          <WhoseThings />
        </>
      }
    >
      {({ top, bottom, scroll }) => (
        <Animated.ScrollView
          {...scroll}
          contentContainerStyle={{
            gap: 12,
            paddingTop: top + 4,
            paddingHorizontal: 20,
            paddingBottom: bottom + 40,
          }}
        >
          <Body>What would you like to do?</Body>
          <LinkRow
            icon="truck"
            label="Pick up"
            detail={line(booked?.pickup, `We come to ${door} door and take things to storage`)}
            onPress={() => router.push('/book-pickup')}
          />
          <LinkRow
            icon="home"
            label="Deliver"
            detail={line(booked?.delivery, `We bring a bin from storage to ${door} door`)}
            onPress={() => router.push('/delivery')}
          />
          <LinkRow
            icon="bring"
            label="Drop off"
            detail={line(booked?.dropOff, 'You bring things to our storage')}
            onPress={() => router.push('/drop-off')}
          />
          <LinkRow
            icon="take"
            label="Retrieve"
            detail={line(booked?.retrieve, 'You collect things from our storage')}
            onPress={() => router.push('/retrieve')}
          />
        </Animated.ScrollView>
      )}
    </SlidingScreen>
  );
}
