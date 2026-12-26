// Places of their own: home, garage, cabin. What is in them is private.
import { canAddPlace, firstName, ownPlacesIn, usedLine } from '@storage/core';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { AddPlace } from '@/components/add-place';
import { BackScreen } from '@/components/back-screen';
import { GetUnlimited } from '@/components/get-unlimited';
import { LinkRow } from '@/components/link-row';
import { Body, Button } from '@/components/primitives';
import { placeDetail, SITE_URL, useOwnPlaces } from '@/lib/own-places';

export default function PlacesScreen() {
  const own = useOwnPlaces();
  const { places, owner, canPlaces, unlabelled, plan } = own;
  const [adding, setAdding] = useState(false);
  const whole = ownPlacesIn(places, null);
  const canAdd = canPlaces && !!plan && canAddPlace(plan, whole.length);
  const waiting = unlabelled.places.length + unlabelled.things.length;

  return (
    <BackScreen
      title={owner ? `${firstName(owner)}’s places` : 'My places'}
      detail={
        owner
          ? undefined
          : 'Keep a list of what is in your garage, basement or anywhere else. Only you and your team see it.'
      }
      loading={own.loading}
      problem={own.problem}
      onReload={own.reload}
    >
      {!canPlaces && !owner && places.length > 0 && (
        <Body muted>You can look at everything here, but not change it now.</Body>
      )}
      {places.length > 0 && (
        <LinkRow
          icon="scan"
          label="Scan a label"
          detail="See what is in a bin, or use a blank label"
          onPress={() => router.push('/places/scan')}
        />
      )}
      {waiting > 0 && (
        <LinkRow
          icon="list"
          label="Needs a label"
          mark={`${waiting} to do`}
          onPress={() => router.push('/places/needs-label')}
        />
      )}
      {whole.map((p) => (
        <LinkRow
          key={p.id}
          icon={own.placePhoto(p) ? undefined : 'home'}
          photo={own.placePhoto(p)}
          label={p.name}
          detail={placeDetail(places, p)}
          onPress={() => router.push({ pathname: '/places/[id]', params: { id: p.id } })}
        />
      ))}
      {places.length === 0 && !adding && (
        <Body>
          Start with a place, such as Home. Then add its rooms, shelves and bins, and take a photo
          of each thing.
        </Body>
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
      {canPlaces &&
        plan &&
        (adding ? (
          <AddPlace
            kind="site"
            parent={null}
            places={places}
            ownerId={own.ownerId}
            onCancel={() => setAdding(false)}
            onAdded={(id) => {
              setAdding(false);
              router.push({ pathname: '/places/[id]', params: { id } });
            }}
          />
        ) : (
          <Button label="Add a place" disabled={!canAdd} onPress={() => setAdding(true)} />
        ))}
      {canPlaces && !owner && !adding && (
        <>
          <Button
            label="Print labels"
            variant="secondary"
            onPress={() => void WebBrowser.openBrowserAsync(`${SITE_URL}/places/labels`)}
          />
          <Body muted>
            Every bin needs a label, and so does a thing that is not in one. Print a sheet of them
            on the website, with the same email. You can draw a map of each place there too.
          </Body>
        </>
      )}
      {plan && !plan.unlimited && !adding && (
        <GetUnlimited owner={owner} variant={canAdd ? 'secondary' : 'primary'} />
      )}
    </BackScreen>
  );
}
