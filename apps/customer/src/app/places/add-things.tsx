// Add things to a place of their own: a photo of each, one after another, and the names fill in.
import { count as counted, notReady, thingsLeft, tooMany } from '@storage/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { BackScreen, goBack } from '@/components/back-screen';
import { GetUnlimited } from '@/components/get-unlimited';
import { Body, Button } from '@/components/primitives';
import { SnapList } from '@/components/snap-list';
import { TeamsOrMine } from '@/components/teams-or-mine';
import { useOwnPlaces } from '@/lib/own-places';
import { useSession } from '@/lib/session';
import { useSnaps } from '@/lib/snaps';

export default function AddThingsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const own = useOwnPlaces();
  const ai = useSession().profile?.ai_allowed === true;
  const place = own.places.find((p) => p.id === id);
  const snaps = useSnaps(ai);
  const { rows, pending, fetching, save } = snaps;
  const [saving, setSaving] = useState(false);
  /** In a shared space: theirs, not the team's. */
  const [chosen, setTheirs] = useState<boolean>();
  // Into a bin of their own go things of their own, unless they say otherwise.
  const theirs = chosen ?? own.binOwners[id]?.whose === null;
  const count = rows.length + pending;
  const left = own.plan ? thingsLeft(own.plan) : null;

  async function done() {
    if (!place) return;
    const wrong = notReady(rows, pending + (fetching ? 1 : 0)) ?? tooMany(rows, own.plan);
    if (wrong) return snaps.setProblem(wrong);
    setSaving(true);
    const ok = await save(place.id, place.kind === 'bin', place.shared && theirs);
    setSaving(false);
    if (!ok) return;
    // Only "at home" so far: they can say where in it.
    if (place.kind === 'site') router.replace('/places/to-do');
    else goBack();
  }

  return (
    <BackScreen
      title={place ? `Add to ${place.name}` : 'Add things'}
      detail={
        ai
          ? 'One photo of each thing. Keep going: the names fill in by themselves.'
          : 'One photo of each thing, and type its name.'
      }
      loading={own.loading}
      problem={own.problem}
      onReload={own.loading ? own.reload : undefined}
    >
      {left !== null && (
        <Body muted>
          {left === 0
            ? 'Your list is full. Take something off it to add more.'
            : `${counted(left, 'more thing')} can go on the list.`}
        </Body>
      )}
      {left === 0 && <GetUnlimited owner={own.owner} />}
      {place?.shared && <TeamsOrMine team={own.team} theirs={theirs} onChange={setTheirs} />}
      <SnapList snaps={snaps} ai={ai}>
        <Button
          label={
            rows.some((r) => r.added)
              ? 'Send the photos again'
              : `Put ${count === 1 ? 'it' : `all ${count}`} in ${place?.name ?? 'here'}`
          }
          busy={saving}
          onPress={() => void done()}
        />
      </SnapList>
    </BackScreen>
  );
}
