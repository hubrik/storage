import { router } from 'expo-router';
import { Button } from '@/components/primitives';
import { SELLS_PLAN } from '@/lib/plan-store';

/** The way to the plan. Nothing where the app does not sell the plan, or on someone else's list. */
export function GetUnlimited({
  owner,
  variant,
}: {
  owner: string | null;
  variant?: 'primary' | 'secondary';
}) {
  if (!SELLS_PLAN || owner) return null;
  return (
    <Button label="Get Unlimited" variant={variant} onPress={() => router.push('/places/plan')} />
  );
}
