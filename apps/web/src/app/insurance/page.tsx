import { getInsuranceInventory } from '@storage/api';
import Link from 'next/link';
import { primary } from '@/components/button-styles';
import { requireSignedIn } from '@/lib/auth';
import { loadWhose } from '@/lib/whose';
import { Inventory } from './inventory';

/** The list of someone's things, to download for an insurance claim. The same as in the app. */
export default async function InsurancePage() {
  const { supabase, profile, customer } = await requireSignedIn('/insurance');
  if (!customer) return null;
  const { all } = await loadWhose(supabase, profile.id, undefined);
  const { rows, owners } = await getInsuranceInventory(supabase, all);
  return (
    <div className="max-w-2xl">
      <h1 className="font-display text-3xl font-bold">Inventory for insurance</h1>
      <p className="mt-2">
        After a fire, a flood or a theft, your insurer asks for a list of what you had. Download
        yours here, and keep a copy somewhere safe.
      </p>
      {rows.length > 0 ? (
        <Inventory rows={rows} owners={owners} name={profile.full_name} />
      ) : (
        <>
          <p className="mt-6">There is nothing on your list yet.</p>
          <Link href="/stuff/add" className={`mt-4 inline-flex items-center ${primary}`}>
            Add things
          </Link>
        </>
      )}
    </div>
  );
}
