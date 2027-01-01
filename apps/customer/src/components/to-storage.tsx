// From a place of their own to our storage: on the list for a pickup, off it, and on to booking one.
import { router } from 'expo-router';
import { LinkRow } from '@/components/link-row';
import { Button } from '@/components/primitives';
import { useSession } from '@/lib/session';

/** The first choice when something moves. */
export function ToStorage({
  detail,
  on,
  busy,
  onChange,
}: {
  /** What a tap does. */
  detail: string;
  /** It is on the list already. */
  on: boolean;
  busy: boolean;
  onChange: (on: boolean) => void;
}) {
  const { open } = useSession();
  // What is on the list already can always come off it.
  if (!on && !open.storage) return null;
  return on ? (
    <Button
      label="Take off the pickup list"
      variant="secondary"
      busy={busy}
      onPress={() => onChange(false)}
    />
  ) : (
    <LinkRow
      icon="truck"
      label="To our storage"
      detail={detail}
      onPress={() => !busy && onChange(true)}
    />
  );
}

export const BookPickup = () => (
  <LinkRow
    icon="truck"
    label="Go to your pickup"
    detail="Pick a day, and check the list"
    onPress={() => router.push('/book-pickup')}
  />
);
