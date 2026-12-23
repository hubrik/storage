// Clock in and out. Needs a connection, so that the time on it is the server's.
import { clockIn, clockOut, getOpenShift, type Shift } from '@storage/api';
import { formatMinutes, OFFICE_TZ, shiftMinutes, timeIn, dateIn } from '@storage/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Body, Button, Card, Outcome } from '@/components/primitives';
import { useFeedback } from '@/lib/feedback';
import { plainError } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';

const BREAKS = [0, 15, 30, 60];
/** Longer than this and someone probably forgot to clock out. */
const LONG_SHIFT = 14 * 60;

export function ClockCard({ profileId, onChange }: { profileId: string; onChange?: () => void }) {
  /** Undefined until it is known. */
  const [shift, setShift] = useState<Shift | null>();
  const [askBreak, setAskBreak] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [outcome, setOutcome] = useState<{ text: string; ok?: boolean } | null>(null);
  const feedback = useFeedback();

  const load = useCallback(async () => {
    try {
      setShift(await getOpenShift(supabase, profileId));
      setNow(new Date());
    } catch {
      // Keep what was there; the buttons say so when there is no connection.
    }
  }, [profileId]);
  useFocusEffect(
    useCallback(() => {
      const t = setTimeout(() => void load(), 0);
      return () => clearTimeout(t);
    }, [load]),
  );
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  async function run(action: () => Promise<{ shift: Shift | null; text?: string }>) {
    setBusy(true);
    setOutcome(null);
    try {
      const done = await action();
      setShift(done.shift);
      setNow(new Date());
      setAskBreak(false);
      if (done.text) setOutcome({ text: done.text, ok: true });
      feedback.done();
      onChange?.();
    } catch (e) {
      feedback.error();
      setOutcome({ text: plainError(e, 'That did not work. Check your connection.') });
    } finally {
      setBusy(false);
    }
  }

  const start = () => run(async () => ({ shift: await clockIn(supabase) }));
  const stop = (minutes: number) =>
    run(async () => {
      const done = await clockOut(supabase, minutes);
      return { shift: null, text: `Clocked out. ${formatMinutes(shiftMinutes(done))} worked.` };
    });

  if (!shift)
    return (
      <Card>
        <Body muted>You are not clocked in.</Body>
        <Button label="Clock in" busy={busy} onPress={() => void start()} />
        {outcome && <Outcome {...outcome} />}
      </Card>
    );

  const minutes = shiftMinutes(shift, now);
  const today = dateIn(OFFICE_TZ, new Date(shift.started_at)) === dateIn(OFFICE_TZ, now);
  const since = `${today ? '' : `${dateIn(OFFICE_TZ, new Date(shift.started_at))}, `}${timeIn(OFFICE_TZ, shift.started_at)}`;
  return (
    <Card>
      <Body>
        Clocked in since {since} · {formatMinutes(minutes)}
      </Body>
      {minutes > LONG_SHIFT && (
        <Body muted>Forgot to clock out? Do it now, then ask an admin to correct the time.</Body>
      )}
      {askBreak ? (
        <>
          <Body>How long was your unpaid break?</Body>
          {BREAKS.filter((b) => b <= minutes).map((b) => (
            <Button
              key={b}
              label={b ? `${b} minutes` : 'No break'}
              variant="secondary"
              busy={busy}
              onPress={() => void stop(b)}
            />
          ))}
          <Button label="Stay clocked in" onPress={() => setAskBreak(false)} />
        </>
      ) : (
        <Button
          label="Clock out"
          busy={busy}
          onPress={() => {
            setOutcome(null);
            setAskBreak(true);
          }}
        />
      )}
      {outcome && <Outcome {...outcome} />}
    </Card>
  );
}
