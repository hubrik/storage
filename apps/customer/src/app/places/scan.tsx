// Scan a label: to put it on something, to see what is behind it, or to start a new bin with it.
import { addOwnPlace, itemName, labelOwn, lookupLabel } from '@storage/api';
import { CAN_ADD, nextName, PLACE_KIND, placeLine, type OwnPlace } from '@storage/core';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { z } from 'zod';
import { BackScreen, goBack, SectionTitle } from '@/components/back-screen';
import { LinkRow } from '@/components/link-row';
import { Body, Button, Outcome } from '@/components/primitives';
import { Scanner } from '@/components/scanner';
import { labelError, labelKind, useOwnPlaces, type LabelTarget } from '@/lib/own-places';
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
  /** A blank label, to put on something. */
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
      if (!own.loading && own.places.length === 0)
        return setProblem(
          'That label is blank. Add a place first, then put it on something there.',
        );
      setBlank(code);
    });

  const newBin = (code: string, inside: OwnPlace) =>
    run(async () => {
      const id = Crypto.randomUUID();
      await addOwnPlace(supabase, {
        id,
        kind: 'bin',
        name: nextName(own.places, 'bin'),
        parentId: inside.id,
        labelCode: code,
      });
      router.replace({ pathname: '/places/[id]', params: { id } });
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

  if (blank)
    return (
      <BackScreen title="A blank label" detail="What did you stick it on?">
        {problem && <Outcome text={problem} />}
        {own.canLabel.map((p) => (
          <LinkRow
            key={p.id}
            label={p.name}
            detail={[PLACE_KIND[p.kind], placeLine(own.places, p.parent_id)]
              .filter(Boolean)
              .join(' · ')}
            onPress={() => void putOn(blank, { kind: labelKind(p.kind), id: p.id })}
          />
        ))}
        {own.labelable.map((t) => (
          <LinkRow
            key={t.id}
            photo={own.photoOf(t)}
            label={itemName(t)}
            detail={placeLine(own.places, t.location?.id ?? null)}
            onPress={() => void putOn(blank, { kind: 'item', id: t.id })}
          />
        ))}
        {own.places.some(own.canChange) && (
          <>
            <SectionTitle>A new bin in</SectionTitle>
            {own.places
              .filter((p) => own.canChange(p) && CAN_ADD[p.kind].includes('bin'))
              .map((p) => (
                <LinkRow
                  key={p.id}
                  label={p.name}
                  detail={placeLine(own.places, p.parent_id)}
                  onPress={() => void newBin(blank, p)}
                />
              ))}
          </>
        )}
        <Button
          label="Scan another label"
          variant="secondary"
          onPress={() => setBlank(undefined)}
        />
      </BackScreen>
    );

  return (
    <BackScreen title="Scan a label" problem={own.problem} onReload={own.reload}>
      <Scanner prompt="Scan any label" busy={busy} onScan={(code) => void look(code)} />
      {problem && <Outcome text={problem} />}
      <Body muted>
        On a place or bin it shows what is in it. A blank one you can put on something.
      </Body>
    </BackScreen>
  );
}
