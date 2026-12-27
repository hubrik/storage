// On a shelf every thing needs its own label, because customers share it: stick one on, scan it.
import { useState } from 'react';
import { checkLabel } from '@/lib/check-label';
import { useFeedback } from '@/lib/feedback';
import { Body, Button, ErrorText, Heading } from './primitives';
import { Scanner } from './scanner';

export function LabelThing({
  title,
  place,
  used,
  onLabel,
  onBack,
}: {
  title: string;
  place: string;
  /** The shelf's own label, and labels that are not saved on their things yet. */
  used: readonly string[];
  onLabel: (code: string) => void;
  onBack: () => void;
}) {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string>();
  const feedback = useFeedback();

  async function onScan(code: string) {
    setError(undefined);
    setChecking(true);
    // No answer means no signal: the server checks the label when the queue sends.
    const label = used.includes(code) ? undefined : await checkLabel(code);
    setChecking(false);
    if (label === undefined || label?.bound || label?.retired) {
      feedback.error();
      setError('That label is in use. Stick on a new one.');
      return;
    }
    if (label && !label.found) {
      feedback.error();
      setError('Not a STOR.IST label.');
      return;
    }
    feedback.ok();
    onLabel(code);
  }

  return (
    <>
      <Heading>{`Label ${title}`}</Heading>
      <Body>{`On ${place} it needs its own label. Stick a new one on it, then scan it.`}</Body>
      {error && <ErrorText>{error}</ErrorText>}
      <Scanner prompt="Scan its new label" onScan={(c) => void onScan(c)} paused={checking} />
      <Button label="Back" variant="secondary" onPress={onBack} />
    </>
  );
}
