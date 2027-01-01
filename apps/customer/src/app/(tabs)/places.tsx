// Places of their own: home, garage, cabin. What is in them is private.
import { whoseTitle } from '@storage/api';
import { canAddPlace, HOST_STATE, mainPlaces, PLACE_KIND, usedLine, withMap } from '@storage/core';
import { router } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { ActivityIndicator, RefreshControl, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { AddPlace } from '@/components/add-place';
import { GetUnlimited } from '@/components/get-unlimited';
import { LinkRow } from '@/components/link-row';
import { Body, Button, Outcome } from '@/components/primitives';
import { ScreenTitle } from '@/components/screen-title';
import { SlidingScreen } from '@/components/slide-away';
import { PlacesMap } from '@/components/places-map';
import { PlaceTree } from '@/components/place-tree';
import { PlacesShortcuts, printLabels } from '@/components/places-shortcuts';
import { Pill } from '@/components/shop-filters';
import { WhoseThings } from '@/components/whose-things';
import { useHosting } from '@/lib/hosting';
import { placeDetail, useOwnPlaces } from '@/lib/own-places';
import { usePlacesView } from '@/lib/places-view';
import { SELLS_PLAN } from '@/lib/plan-store';
import { useTeams } from '@/lib/teams';
import { useColors } from '@/lib/theme';

export default function PlacesScreen() {
  const colors = useColors();
  const own = useOwnPlaces();
  const { listed: places, owner, team, canPlaces, toDo, plan } = own;
  const { mine } = useTeams();
  const { hosting } = useHosting();
  const [adding, setAdding] = useState(false);
  const [view, setView] = usePlacesView();
  const main = mainPlaces(places);
  const nested = places.length > main.length;
  const mapped = withMap(places, own.places);
  const shown = !nested || (view === 'map' && mapped.length === 0) ? 'overview' : view;
  // The plan counts all of the account, not only what is in this list.
  const canAdd =
    canPlaces && !!plan && canAddPlace(plan, own.places.filter((p) => p.kind === 'site').length);
  /** The free plan is full, and the app sells the other one. */
  const offer = !!plan && !canAdd && SELLS_PLAN && !owner;
  // The form is at the top of the page, however far down they were.
  const page = useRef<ComponentRef<typeof Animated.ScrollView>>(null);
  const add = () => {
    setAdding(true);
    page.current?.scrollTo({ y: 0, animated: false });
  };

  const open = (id: string) => router.push({ pathname: '/places/[id]', params: { id } });

  const content = own.problem ? (
    <>
      <Outcome text={own.problem} />
      <Button label="Try again" variant="secondary" onPress={() => void own.reload()} />
    </>
  ) : own.loading ? (
    <ActivityIndicator color={colors.green} />
  ) : (
    <>
      {!canPlaces && !owner && places.length > 0 && (
        <Body muted>You can look at everything here, but not change it now.</Body>
      )}
      {canPlaces && plan && adding && (
        <AddPlace
          kind="site"
          parent={null}
          places={places}
          ownerId={own.ownerId}
          shared={!!own.shared}
          team={!owner && (mine.shared || mine.name) ? (mine.name ?? 'My team') : undefined}
          onCancel={() => setAdding(false)}
          onAdded={(id) => {
            setAdding(false);
            open(id);
          }}
        />
      )}
      {nested && (
        <View role="group" aria-label="View" style={{ flexDirection: 'row', gap: 8 }}>
          <Pill label="Overview" on={shown === 'overview'} onPress={() => setView('overview')} />
          <Pill label="Full list" on={shown === 'list'} onPress={() => setView('list')} />
          {mapped.length > 0 && (
            <Pill label="Map" on={shown === 'map'} onPress={() => setView('map')} />
          )}
        </View>
      )}
      {shown === 'list' ? (
        <PlaceTree places={places} onOpen={open} />
      ) : shown === 'map' ? (
        <PlacesMap choices={mapped} places={own.places} onOpen={open} />
      ) : (
        main.map(({ place: p, depth }) => (
          <LinkRow
            key={p.id}
            icon={depth > 0 || own.placePhoto(p) ? undefined : 'home'}
            photo={own.placePhoto(p)}
            label={p.name}
            detail={placeDetail(places, p, depth > 0 ? PLACE_KIND[p.kind] : undefined)}
            indent={depth}
            onPress={() => open(p.id)}
          />
        ))
      )}
      {places.length === 0 && !owner && !canPlaces && (
        <Body>Adding places is not switched on for you yet.</Body>
      )}
      {places.length === 0 && canPlaces && !adding && (
        <Body>
          {own.places.length > 0
            ? 'Nothing here is only yours. What you share is with the team.'
            : 'Start with a place, such as Home. Then add its areas, lockers and bins, and take a photo of each thing.'}
        </Body>
      )}
      {places.length === 0 && owner && !canPlaces && (
        <Body>{team ?? owner} has no places that you can see.</Body>
      )}
      {plan && !plan.unlimited && <Body muted>Free plan: {usedLine(plan)}.</Body>}
      {plan?.status && (
        <LinkRow
          icon="money"
          label="Your plan"
          detail="Unlimited"
          onPress={() => router.push('/places/plan')}
        />
      )}
      {!owner && team === null && (hosting?.application || hosting?.can_apply) && (
        <LinkRow
          icon="home"
          label={hosting.application ? 'Hosting' : 'Become a host'}
          detail={
            hosting.application
              ? HOST_STATE[hosting.application.state].title
              : 'Be paid to store other people’s things'
          }
          onPress={() => router.push('/places/host')}
        />
      )}
      {canPlaces && plan && !adding && (
        <Button label="Add a place" disabled={!canAdd} onPress={add} />
      )}
      {canPlaces && !owner && !adding && (
        <>
          <Button label="Print labels" variant="secondary" onPress={printLabels} />
          <Body muted>
            Labels are extra. Stick one on a bin or a big thing, and a scan shows what it is. Print
            a sheet of them on the website, with the same email. You can draw a map of each place
            there too.
          </Body>
        </>
      )}
      {plan && !plan.unlimited && !adding && (
        <GetUnlimited owner={owner} variant={canAdd ? 'secondary' : 'primary'} />
      )}
    </>
  );

  return (
    <SlidingScreen
      header={
        <>
          <ScreenTitle>{whoseTitle({ name: owner, team }, 'places')}</ScreenTitle>
          <PlacesShortcuts
            toDo={toDo.labels.length + toDo.things.length}
            onAdd={
              own.loading || canPlaces
                ? offer
                  ? () => router.push('/places/plan')
                  : add
                : undefined
            }
            addOff={!canAdd && !offer}
            labels={!owner && (own.loading || canPlaces)}
          />
          <WhoseThings />
        </>
      }
    >
      {({ top, bottom, scroll }) => (
        <Animated.ScrollView
          ref={page}
          {...scroll}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          refreshControl={
            <RefreshControl
              refreshing={false}
              progressViewOffset={top}
              onRefresh={() => void own.reload()}
              tintColor={colors.green}
            />
          }
          contentContainerStyle={{
            gap: 12,
            paddingTop: top + 4,
            paddingHorizontal: 20,
            paddingBottom: bottom + 40,
          }}
        >
          {team !== null ? (
            <Body muted>These belong to the team. Everyone on it sees them.</Body>
          ) : (
            !owner && (
              <Body muted>
                Keep a list of what is in your garage, basement or anywhere else. Only you see it,
                and the people you share it with.
              </Body>
            )
          )}
          {content}
        </Animated.ScrollView>
      )}
    </SlidingScreen>
  );
}
