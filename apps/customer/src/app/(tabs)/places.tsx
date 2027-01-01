// Places of their own: home, garage, cabin. What is in them is private.
import { whoseTitle } from '@storage/api';
import {
  canAddPlace,
  HOST_STATE,
  mainPlaces,
  PLACE_KIND,
  usedLine,
  type OwnPlace,
} from '@storage/core';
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
import { PlaceBox } from '@/components/place-box';
import { PlaceTile } from '@/components/place-picture';
import { PlacesShortcuts } from '@/components/places-shortcuts';
import { WhoseThings } from '@/components/whose-things';
import { useHosting } from '@/lib/hosting';
import { placeDetail, useOwnPlaces } from '@/lib/own-places';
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
  // Each whole place, with the floors and areas that are in it.
  const whole = mainPlaces(places).reduce<
    { top: OwnPlace; inside: { place: OwnPlace; depth: number }[] }[]
  >((all, { place, depth }) => {
    if (depth === 0) all.push({ top: place, inside: [] });
    else all.at(-1)?.inside.push({ place, depth });
    return all;
  }, []);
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
      {whole.map(({ top, inside }) => (
        <View key={top.id}>
          <PlaceBox
            photo={own.placePhoto(top)}
            label={top.name}
            detail={placeDetail(
              places,
              top,
              top.kind === 'site' ? undefined : PLACE_KIND[top.kind],
              true,
            )}
            onPress={() => open(top.id)}
          />
          {inside.map(({ place: p, depth }) => (
            <LinkRow
              key={p.id}
              flat
              indent={depth}
              picture={
                <PlaceTile kind={p.kind} photo={own.placePhoto(p)} things={own.photosIn(p, 4)} />
              }
              label={p.name}
              detail={placeDetail(places, p, PLACE_KIND[p.kind])}
              onPress={() => open(p.id)}
            />
          ))}
        </View>
      ))}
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
      {/* After that, it is the plus at the top. */}
      {places.length === 0 && canPlaces && plan && !adding && (
        <Button label="Add a place" disabled={!canAdd} onPress={add} />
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
            gap: 16,
            paddingTop: top + 4,
            paddingHorizontal: 20,
            paddingBottom: bottom + 40,
          }}
        >
          {content}
        </Animated.ScrollView>
      )}
    </SlidingScreen>
  );
}
