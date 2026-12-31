// A host's space: who stores there, and the training.
import { HOST_STATE } from '@storage/core';
import { router, useLocalSearchParams } from 'expo-router';
import { HostRow, HostScreen } from '@/components/host-screen';
import { Body, Button, Subheading } from '@/components/primitives';
import { roomLine, things, useHostWork } from '@/lib/host';

export default function HostPlaceScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useHostWork();
  const w = data?.find((p) => p.id === id);
  const training = () => router.push({ pathname: '/host/training', params: { id } });
  return (
    <HostScreen
      title={w?.place_name ?? 'Hosting'}
      loading={!data}
      error={error}
      onReload={reload}
      onBack={() => router.dismissTo('/')}
    >
      {!w ? (
        <Body>You no longer work at this space.</Body>
      ) : (
        <>
          {w.state !== 'ready' && w.state !== 'waiting' && (
            <Body>{`${HOST_STATE[w.state].title}. ${HOST_STATE[w.state].words}`}</Body>
          )}
          {!w.trained ? (
            <>
              <Body>
                First read how to take in, label and keep people’s things. It takes about five
                minutes.
              </Body>
              <Button label="Start the training" variant="go" onPress={training} />
            </>
          ) : (
            <Body muted>{roomLine(w)}</Body>
          )}
          {w.stays.length > 0 && <Subheading>Who stores here</Subheading>}
          {w.stays.map((s) => (
            <HostRow
              key={s.id}
              name={s.practice ? `${s.renter} (practice)` : s.renter}
              detail={things(s.things.length)}
              onPress={() => router.push({ pathname: '/host/stay', params: { id: s.id } })}
            />
          ))}
          {w.trained && w.stays.length === 0 && (
            <Body>Nobody stores here yet. We add a practice for you when we visit.</Body>
          )}
          {w.trained && (
            <Button label="Read the training again" variant="secondary" onPress={training} />
          )}
        </>
      )}
    </HostScreen>
  );
}
