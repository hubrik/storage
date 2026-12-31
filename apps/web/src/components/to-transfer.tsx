import Link from 'next/link';
import { withOf } from '@/lib/whose';

/** Back to the four choices, about the same things. */
export function ToTransfer({ of }: { of?: string }) {
  return (
    <Link
      href={withOf('/transfer', of)}
      className="mb-2 inline-flex min-h-11 items-center underline"
    >
      Transfer
    </Link>
  );
}
