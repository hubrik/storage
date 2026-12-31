// Transfer: the two ways things go to our storage, the two ways they come back, and what is booked
// for each.
import {
  getHostStorage,
  getMyTransfers,
  hostStorageLine,
  whoseTitle,
  type HostStorage,
  type Transfers,
} from '@storage/api';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import Animated from 'react-native-reanimated';
import { SectionTitle } from '@/components/back-screen';
import { LinkRow } from '@/components/link-row';
import { ScreenTitle } from '@/components/screen-title';
import { SlidingScreen } from '@/components/slide-away';
import { WhoseThings } from '@/components/whose-things';
import { supabase } from '@/lib/supabase';
import { useTeams } from '@/lib/teams';

export default function TransferTab() {
  const { current } = useTeams();
  const { ownerId, name: owner } = current;
  const [loaded, setLoaded] = useState<{ for: string; booked: Transfers }>();

  const [hosted, setHosted] = useState<HostStorage>();

  // The four choices work without it, so nothing is said when it does not load.
  const load = useCallback(async () => {
    if (!ownerId) return;
    try {
      setLoaded({ for: ownerId, booked: await getMyTransfers(supabase, ownerId) });
    } catch {
      setLoaded(undefined);
    }
    setHosted(await getHostStorage(supabase).catch(() => undefined));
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
          <ScreenTitle>{owner ? whoseTitle(current, 'transfers') : 'Transfer'}</ScreenTitle>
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
          <SectionTitle>Put in storage</SectionTitle>
          <LinkRow
            icon="truck"
            label="Pick up"
            detail={line(booked?.pickup, `We come to ${door} door and take things to storage`)}
            onPress={() => router.push('/book-pickup')}
          />
          <LinkRow
            icon="bring"
            label="Drop off"
            detail={line(booked?.dropOff, 'You bring things to our storage')}
            onPress={() => router.push('/drop-off')}
          />
          <SectionTitle>Retrieve from storage</SectionTitle>
          <LinkRow
            icon="home"
            label="Deliver"
            detail={line(booked?.delivery, `We bring a bin from storage to ${door} door`)}
            onPress={() => router.push('/delivery')}
          />
          <LinkRow
            icon="take"
            label="Retrieve"
            detail={line(booked?.retrieve, 'You collect things from our storage')}
            onPress={() => router.push('/retrieve')}
          />
          {!owner && hosted && (hosted.can_find || hosted.stays.length > 0) && (
            <>
              <SectionTitle>At a host</SectionTitle>
              <LinkRow
                icon="home"
                label="Store with a host"
                detail={hostStorageLine(hosted)}
                onPress={() => router.push('/host-storage')}
              />
            </>
          )}
        </Animated.ScrollView>
      )}
    </SlidingScreen>
  );
}
