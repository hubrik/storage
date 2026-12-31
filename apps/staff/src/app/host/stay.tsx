// What one person stores with this host, by bin. Never what it is worth or what they pay.
import { router, useLocalSearchParams } from 'expo-router';
import { HostRow, HostScreen } from '@/components/host-screen';
import { Body, Button, Subheading } from '@/components/primitives';
import { things, useHostStay } from '@/lib/host';

export default function StayScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { found, error, reload } = useHostStay(id);
  const stay = found?.stay;
  const groups = stay && [
    ...stay.bins.map((b) => ({
      id: b.id,
      name: b.name,
      code: b.code,
      things: stay.things.filter((t) => t.bin_id === b.id),
    })),
    {
      id: 'outside',
      name: 'Outside the bins',
      code: null,
      things: stay.things.filter((t) => !t.bin_id),
    },
  ];
  return (
    <HostScreen
      title={stay?.renter ?? 'Who stores here'}
      loading={found === undefined}
      error={error}
      onReload={reload}
    >
      {!stay ? (
        <Body>They no longer store here.</Body>
      ) : (
        <>
          {stay.practice && (
            <Body>This is a practice. We clear it away afterwards, and nobody pays for it.</Body>
          )}
          {stay.cannot_take_in ? (
            <Body>{`${stay.cannot_take_in}.`}</Body>
          ) : (
            <Button
              label="Take something in"
              variant="go"
              onPress={() => router.push({ pathname: '/host/take-in', params: { id } })}
            />
          )}
          {groups!
            .filter((g) => g.id !== 'outside' || g.things.length > 0)
            .map((g) => (
              <GroupOf key={g.id} title={g.code ? `${g.name} · ${g.code}` : g.name}>
                {g.things.length === 0 && <Body muted>Empty.</Body>}
                {g.things.map((t) => (
                  <HostRow
                    key={t.id}
                    name={t.title}
                    detail={[t.code && `Label ${t.code}`, t.photo ? null : 'No photo yet']
                      .filter(Boolean)
                      .join(' · ')}
                    onPress={() =>
                      router.push({ pathname: '/host/thing', params: { id: t.id, stay: id } })
                    }
                  />
                ))}
              </GroupOf>
            ))}
          {stay.things.length > 0 && <Body muted>{`${things(stay.things.length)} in all.`}</Body>}
        </>
      )}
    </HostScreen>
  );
}

function GroupOf({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <Subheading>{title}</Subheading>
      {children}
    </>
  );
}
