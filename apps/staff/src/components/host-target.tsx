// Where a thing goes at a host: scan one of this person's bins, or a new label for a new bin.
// Something too big for a bin gets its own label.
import { hostAddBin, type HostStay } from '@storage/api';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { View } from 'react-native';
import { useFeedback } from '@/lib/feedback';
import { refusal } from '@/lib/plain-error';
import { supabase } from '@/lib/supabase';
import { Confirm } from './confirm';
import { Body, Button, ErrorText } from './primitives';
import { Scanner } from './scanner';

export type Target = { name: string; binId?: string; code?: string };

export function HostTarget({
  stay,
  labelled,
  busy,
  onTarget,
  onAdded,
}: {
  stay: HostStay;
  /** It has its own label already. */
  labelled?: boolean;
  busy?: boolean;
  onTarget: (target: Target) => void;
  /** They have one bin more. */
  onAdded: () => void;
}) {
  const feedback = useFeedback();
  const [large, setLarge] = useState(false);
  const [fresh, setFresh] = useState<{ code: string; binId: string }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  function scanned(code: string) {
    setError(undefined);
    const bin = stay.bins.find((b) => b.code === code);
    const thing = stay.things.find((t) => t.code === code);
    if (thing || (large && bin)) {
      feedback.error();
      setError(`That label is on ${thing ? thing.title : bin!.name}. Scan a new one.`);
      return;
    }
    feedback.ok();
    if (large) onTarget({ name: 'outside the bins', code });
    else if (bin) onTarget({ name: bin.name, binId: bin.id });
    else setFresh({ code, binId: Crypto.randomUUID() });
  }

  async function addBin(bin: { code: string; binId: string }) {
    setSaving(true);
    setError(undefined);
    try {
      await hostAddBin(supabase, { stayId: stay.id, ...bin });
      feedback.done();
      onAdded();
      onTarget({ name: 'the new bin', binId: bin.binId });
    } catch (e) {
      feedback.error();
      setError(refusal(e));
      setFresh(undefined);
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={{ gap: 14 }}>
      {error && <ErrorText>{error}</ErrorText>}
      {fresh ? (
        <Confirm
          question={`Make this a new bin for ${stay.renter}?`}
          detail={`Label ${fresh.code} is not on a bin of theirs yet.`}
          yes="Yes, a new bin"
          no="Scan again"
          busy={saving}
          onYes={() => void addBin(fresh)}
          onNo={() => setFresh(undefined)}
        />
      ) : (
        <>
          <Body>
            {large
              ? 'Stick a new label on it, then scan the label.'
              : `Scan a bin of ${stay.renter}. For a new bin, stick a new label on it and scan that.`}
          </Body>
          <View style={{ height: 380 }}>
            <Scanner
              prompt={large ? 'Scan its new label' : 'Scan the bin'}
              paused={busy}
              onScan={scanned}
            />
          </View>
          <Button
            label={large ? 'It fits in a bin' : 'It is too big for a bin'}
            variant="secondary"
            busy={busy}
            onPress={() => {
              setError(undefined);
              if (!large && labelled) onTarget({ name: 'outside the bins' });
              else setLarge(!large);
            }}
          />
        </>
      )}
    </View>
  );
}
