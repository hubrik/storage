// Scan a label: to put it on something, or to see what is behind it. A blank one goes on something
// new, or on something that is there already.
import { labelOwn, lookupLabel } from '@storage/api';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { z } from 'zod';
import { BackScreen, goBack } from '@/components/back-screen';
import { NewLabel } from '@/components/new-label';
import { Body, Outcome } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { labelError, useOwnPlaces, type LabelTarget } from '@/lib/own-places';
import { supabase } from '@/lib/supabase';

const paramsSchema = z.object({
  kind: z.enum(['bin', 'shelf', 'spot', 'room', 'item']),
  target: z.uuid(),
  name: z.string(),
  /** It has a label already. */
  again: z.literal('yes').optional(),
});

export default function ScanScreen() {
  const params = paramsSchema.safeParse(useLocalSearchParams());
  const target = params.success ? params.data : undefined;
  const own = useOwnPlaces();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  /** A new label, to put on something. */
  const [blank, setBlank] = useState<string>();

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await action();
    } catch (e) {
      setProblem(labelError(e));
    } finally {
      setBusy(false);
    }
  }

  const putOn = (code: string, on: LabelTarget) =>
    run(async () => {
      await labelOwn(supabase, code, on);
      goBack();
    });

  const look = (code: string) =>
    run(async () => {
      const found = await lookupLabel(supabase, code);
      if (!found.found) return setProblem('We do not know that label.');
      if (found.item_id)
        return router.replace({ pathname: '/item/[id]', params: { id: found.item_id } });
      if (found.own_place && found.target_id)
        return router.replace({ pathname: '/places/[id]', params: { id: found.target_id } });
      if (found.bound) return setProblem('That label is on something that is not yours.');
      if (!own.canThings) return setProblem('Nothing has that label.');
      if (!own.loading && own.places.length === 0 && !own.canPlaces)
        return setProblem('That label is new, and there is nothing here yet to put it on.');
      setBlank(code);
    });

  if (target)
    return (
      <BackScreen
        title={`Label for ${target.name}`}
        detail={
          target.again
            ? 'Stick a blank label on it, then scan it. The old label stops working.'
            : 'Stick a blank label on it, then scan it.'
        }
      >
        <Scanner
          prompt="Scan the new label"
          busy={busy}
          onScan={(code) => void putOn(code, { kind: target.kind, id: target.target })}
        />
        {problem && <Outcome text={problem} />}
      </BackScreen>
    );

  if (blank) return <NewLabel code={blank} own={own} onScanAgain={() => setBlank(undefined)} />;

  return (
    <BackScreen title="Scan a label" problem={own.problem} onReload={own.reload}>
      <Scanner prompt="Scan any label" busy={busy} onScan={(code) => void look(code)} />
      {problem && <Outcome text={problem} />}
      <Body muted>
        On a place or bin it shows what is in it. A new one you can put on something.
      </Body>
    </BackScreen>
  );
}
