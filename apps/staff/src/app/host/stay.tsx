// What one person stores with this host, by bin. Never what it is worth or what they pay.
import { giveHostNotice } from '@storage/api';
import { noticeLine } from '@storage/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Confirm } from '@/components/confirm';
import { HostRow, HostScreen } from '@/components/host-screen';
import { Body, Button, Outcome, Subheading } from '@/components/primitives';
import { useFeedback } from '@/lib/feedback';
import { things, useHostStay } from '@/lib/host';
import { refusal } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';

export default function StayScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { found, error, reload } = useHostStay(id);
  const feedback = useFeedback();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; ok?: boolean }>();
  const stay = found?.stay;

  async function notice(on: boolean) {
    setBusy(true);
    try {
      await giveHostNotice(supabase, id, on);
      feedback.done();
      setResult({ text: on ? 'Notice given. We told them.' : 'You took it back.', ok: true });
      reload();
    } catch (e) {
      feedback.error();
      setResult({ text: refusal(e) });
    } finally {
      setBusy(false);
      setAsking(false);
    }
  }

  const groups = stay && [
    ...stay.bins.map((b) => ({
      id: b.id,
      name: b.name,
      code: b.code,
      seal: b.seal,
      things: stay.things.filter((t) => t.bin_id === b.id),
    })),
    {
      id: 'outside',
      name: 'Outside the bins',
      code: null,
      seal: null,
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
          {result && <Outcome text={result.text} ok={result.ok} />}
          {stay.notice_by && stay.ends_on && (
            <Body>{noticeLine(stay.notice_by, stay.ends_on, 'host', stay.renter)}</Body>
          )}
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
              <GroupOf
                key={g.id}
                title={[g.name, g.code, g.seal && `seal ${g.seal}`].filter(Boolean).join(' · ')}
              >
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
          {found.place.mine &&
            !stay.practice &&
            (stay.notice_by === 'host' ? (
              <Button
                label="Take the notice back"
                variant="secondary"
                busy={busy}
                onPress={() => void notice(false)}
              />
            ) : asking ? (
              <Confirm
                question={`Stop storing for ${stay.renter}?`}
                detail={`They get ${found.place.notice_days} days to collect everything. You keep it safe until then.`}
                yes="Yes, give notice"
                no="Keep storing"
                busy={busy}
                onYes={() => void notice(true)}
                onNo={() => setAsking(false)}
              />
            ) : (
              !stay.notice_by && (
                <Button
                  label={`Stop storing for ${stay.renter}`}
                  variant="secondary"
                  onPress={() => setAsking(true)}
                />
              )
            ))}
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
