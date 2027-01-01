// A host's space: who stores there, and the training.
import { HOST_STATE, hostVisitLine, leavingLine, visitWhen } from '@storage/core';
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
          {w.checks.map((c) => (
            <HostRow
              key={c.id}
              name={c.missed ? 'You missed a surprise check' : 'Surprise check'}
              detail={
                c.missed
                  ? 'Do it now.'
                  : `${c.practice ? 'Practice. ' : ''}Until ${visitWhen(c.due_at, w.timezone)}`
              }
              onPress={() => router.push({ pathname: '/host/check', params: { id: c.id } })}
            />
          ))}
          {w.move_outs.map((m) => (
            <Body key={String(m.practice)}>
              {`${m.practice ? 'Practice. ' : ''}${leavingLine(m.collect_by)} People collect their things, and we come and get the rest.`}
            </Body>
          ))}
          {w.visits.length > 0 && <Subheading>Visits</Subheading>}
          {w.visits.map((v) => (
            <HostRow
              key={v.id}
              name={v.renter}
              detail={hostVisitLine(v, w.timezone)}
              onPress={() => router.push({ pathname: '/host/visit', params: { id: v.id } })}
            />
          ))}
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
            <Body>
              {w.state === 'waiting'
                ? 'Nobody stores here yet. We add a practice for you when we visit.'
                : w.listed
                  ? 'Nobody stores here yet. People can find your space.'
                  : 'Nobody stores here yet. People find your space once you give your opening times and the part of town, under Hosting in the STOR.IST app.'}
            </Body>
          )}
          {w.trained && (
            <Button label="Read the training again" variant="secondary" onPress={training} />
          )}
        </>
      )}
    </HostScreen>
  );
}
