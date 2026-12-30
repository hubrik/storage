// Scan a label: to put it on something, or to see what is behind it. A blank one goes on something
// new, or on something that is there already.
import { labelOwn, parseLabelCode } from '@storage/api';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { z } from 'zod';
import { BackScreen, goBack } from '@/components/back-screen';
import { NewLabel } from '@/components/new-label';
import { Body, Outcome } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { behindLabel } from '@/lib/labels';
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
  const given = useLocalSearchParams<{ blank?: string }>();
  const params = paramsSchema.safeParse(given);
  /** The camera of the tab bar read it already. */
  const fromCamera = parseLabelCode(given.blank ?? '') ?? undefined;
  const target = params.success ? params.data : undefined;
  const own = useOwnPlaces();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  /** A new label, to put on something. */
  const [blank, setBlank] = useState(fromCamera);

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
      const behind = await behindLabel(code);
      if ('open' in behind) return router.replace(behind.open);
      if ('problem' in behind) return setProblem(behind.problem);
      setBlank(code);
    });

  /** Why a new label is of no use to them. */
  const noUse =
    own.loading || own.problem
      ? undefined
      : !own.canThings
        ? 'Nothing has that label.'
        : own.places.length === 0 && !own.canPlaces
          ? 'That label is new, and there is nothing here yet to put it on.'
          : undefined;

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

  if (blank && !noUse)
    return (
      <NewLabel
        code={blank}
        own={own}
        onScanAgain={() => (fromCamera ? goBack() : setBlank(undefined))}
      />
    );
  const outcome = problem ?? (blank && noUse);

  return (
    <BackScreen title="Scan a label" problem={own.problem} onReload={own.reload}>
      <Scanner prompt="Scan any label" busy={busy} onScan={(code) => void look(code)} />
      {outcome && <Outcome text={outcome} />}
      <Body muted>
        On a place or bin it shows what is in it. A new one you can put on something.
      </Body>
    </BackScreen>
  );
}
