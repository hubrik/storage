// Add stuff, the second step: which place of their own it goes in. Then the photos.
import { choicesForAdding } from '@storage/core';
import { router } from 'expo-router';
import { AddPlace } from '@/components/add-place';
import { BackScreen, SectionTitle } from '@/components/back-screen';
import { LinkRow } from '@/components/link-row';
import { PlaceChoices } from '@/components/place-choices';
import { Body } from '@/components/primitives';
import { useOwnPlaces } from '@/lib/own-places';

const takePhotos = (id: string) =>
  router.push({ pathname: '/places/add-things', params: { id, from: 'add' } });

export default function AddToPlaceScreen() {
  const own = useOwnPlaces();
  const { listed: places, canPlaces, canThings, unlabelled } = own;
  const bins = unlabelled.places.length;
  const first = places.length === 0;

  return (
    <BackScreen
      title={first ? 'Your first place' : 'Where should it go?'}
      detail={
        first
          ? 'Start with where it is, such as Home. You can add areas, shelves and bins later.'
          : 'Pick a place to put it. Next you take a photo of each thing.'
      }
      loading={own.loading}
      problem={own.problem}
      onReload={own.reload}
    >
      {!canThings ? (
        <Body>You cannot add things to these places now.</Body>
      ) : first ? (
        canPlaces ? (
          <AddPlace
            kind="site"
            parent={null}
            places={places}
            ownerId={own.ownerId}
            shared={!!own.shared}
            onAdded={takePhotos}
            onCancel={() => router.dismissTo('/add')}
          />
        ) : (
          <Body>There is no place to add things to yet.</Body>
        )
      ) : (
        <>
          <LinkRow
            icon="scan"
            label="Scan the label on a bin"
            detail="Then tap Add things"
            onPress={() => router.push('/places/scan')}
          />
          <PlaceChoices choices={choicesForAdding(places)} onPick={(p) => takePhotos(p.id)} />
          {canPlaces && (
            <>
              <SectionTitle>Not in the list?</SectionTitle>
              {bins > 0 && (
                <LinkRow
                  icon="list"
                  label="Label a bin"
                  mark={`${bins} ${bins === 1 ? 'has' : 'have'} no label yet, so nothing can go in`}
                  onPress={() => router.push('/places/needs-label')}
                />
              )}
              <LinkRow
                icon="plus"
                label="Add an area, shelf or bin"
                onPress={() => router.dismissTo('/places')}
              />
            </>
          )}
        </>
      )}
    </BackScreen>
  );
}
