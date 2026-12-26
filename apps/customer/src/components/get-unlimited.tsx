import { router } from 'expo-router';
import { Button } from '@/components/primitives';
import { SELLS_PLAN } from '@/lib/plan-store';

/** Where the free plan is full. Nothing where the app does not sell the plan, or on someone else's list. */
export function GetUnlimited({ owner }: { owner: string | null }) {
  if (!SELLS_PLAN || owner) return null;
  return <Button label="Get Unlimited" onPress={() => router.push('/places/plan')} />;
}
