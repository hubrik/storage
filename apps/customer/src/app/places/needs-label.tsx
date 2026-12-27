// What still has no label: bins, and things that are in no bin.
import { itemName } from '@storage/api';
import { placeLine } from '@storage/core';
import { router } from 'expo-router';
import { BackScreen } from '@/components/back-screen';
import { LinkRow } from '@/components/link-row';
import { Body, Button } from '@/components/primitives';
import { labelKind, useOwnPlaces, type LabelTarget } from '@/lib/own-places';

export default function NeedsLabelScreen() {
  const own = useOwnPlaces();
  const { places, unlabelled, canThings, canChange } = own;
  const none = unlabelled.places.length + unlabelled.things.length === 0;

  const label = (target: LabelTarget, name: string) =>
    router.push({
      pathname: '/places/scan',
      params: { kind: target.kind, target: target.id, name },
    });

  return (
    <BackScreen
      title="Needs a label"
      detail="Stick a blank label on it, tap it here, and scan the label."
      loading={own.loading}
      problem={own.problem}
      onReload={own.reload}
    >
      {none && (
        <>
          <Body>Everything has a label.</Body>
          <Button label="Back to the places" onPress={() => router.dismissTo('/places')} />
        </>
      )}
      {unlabelled.places.map((p) => {
        const kind = labelKind(p.kind);
        return (
          <LinkRow
            key={p.id}
            label={p.name}
            detail={placeLine(places, p.parent_id)}
            onPress={() =>
              canChange(p) && kind
                ? label({ kind, id: p.id }, p.name)
                : router.push({ pathname: '/places/[id]', params: { id: p.id } })
            }
          />
        );
      })}
      {unlabelled.things.map((t) => (
        <LinkRow
          key={t.id}
          photo={own.photoOf(t)}
          label={itemName(t)}
          detail={placeLine(places, t.location?.id ?? null)}
          onPress={() =>
            canThings
              ? label({ kind: 'item', id: t.id }, itemName(t))
              : router.push({ pathname: '/item/[id]', params: { id: t.id } })
          }
        />
      ))}
    </BackScreen>
  );
}
