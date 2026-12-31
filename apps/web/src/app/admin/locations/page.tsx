import { buildLocationTree, listLocations, siteOf, type LocationNode } from '@storage/api';
import { TEAM_PLACE } from '@storage/core';
import { requireTeam } from '@/lib/auth';
import { AddRegionForm, NodeForms } from './node-forms';
import { ScanForm } from './scan-form';
import Link from 'next/link';

export const metadata = { title: 'Locations' };

export default async function LocationsPage() {
  const { supabase, role } = await requireTeam();
  const [rows, labels, items, rentals] = await Promise.all([
    listLocations(supabase),
    supabase
      .from('labels')
      .select('code, target_id')
      .in('target_type', ['bin', 'shelf', 'spot'])
      .is('retired_at', null),
    supabase.from('items').select('location_id'),
    supabase
      .from('rentals')
      .select('location_id, customer:profiles(full_name)')
      .is('item_id', null)
      .is('ended_at', null),
  ]);
  const labelOf = new Map((labels.data ?? []).map((l) => [l.target_id, l.code]));
  const itemCount = new Map<string, number>();
  for (const i of items.data ?? [])
    if (i.location_id) itemCount.set(i.location_id, (itemCount.get(i.location_id) ?? 0) + 1);
  const renter = new Map(
    (rentals.data ?? []).map((r) => [r.location_id, r.customer?.full_name ?? 'a customer']),
  );
  const tree = buildLocationTree(rows);
  /** Where a locker or floor spot can go, when its site has floors. */
  const floorsFor = ({ id, kind, parent_id }: LocationNode) => {
    const parent = rows.find((r) => r.id === parent_id);
    if ((kind !== 'locker' && kind !== 'spot') || !parent || parent.kind === 'locker') return null;
    const site = siteOf(rows, id);
    const floors = rows
      .filter((r) => r.kind === 'floor' && r.parent_id === site?.id)
      .sort((a, b) => (b.floor_number ?? 0) - (a.floor_number ?? 0));
    if (!site || floors.length === 0) return null;
    return {
      parentId: parent.id,
      choices: [...floors, { id: site.id, name: 'Not on a floor' }].map(({ id, name }) => ({
        id,
        name,
      })),
    };
  };

  const Node = ({ node }: { node: LocationNode }) => {
    const code = labelOf.get(node.id);
    const count = itemCount.get(node.id);
    return (
      <li className="border-l border-line pl-4">
        <div className="flex flex-wrap items-baseline gap-x-3 py-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted">
            {TEAM_PLACE[node.kind]}
          </span>
          <Link href={`/admin/locations/${node.id}`} className="font-semibold underline">
            {node.name}
          </Link>
          {node.zone && (
            <span className="text-xs text-green">
              {node.zone === 'front' ? 'front pick' : 'back'}
            </span>
          )}
          {count ? <span className="text-sm text-muted">{count} items</span> : null}
          {node.kind === 'site' &&
            (node.address ? (
              <span className="text-sm text-muted">{node.address}</span>
            ) : (
              <span className="text-xs text-sale">no address yet, so buyers cannot see it</span>
            ))}
          {node.kind === 'site' && !node.timezone && (
            <span className="text-xs text-sale">no time zone yet, so customers cannot use it</span>
          )}
          {renter.get(node.id) && (
            <span className="text-sm text-muted">rented by {renter.get(node.id)}</span>
          )}
          {code ? (
            <a
              href={`/admin/labels/pdf?codes=${code}&layout=thermal`}
              className="font-mono text-xs underline"
              title="Print this label"
            >
              {code}
            </a>
          ) : (
            ['bin', 'shelf', 'spot'].includes(node.kind) && (
              <span className="text-xs text-sale">no label yet</span>
            )
          )}
        </div>
        <div className="flex flex-wrap gap-x-4">
          {(node.kind === 'bin' || node.kind === 'shelf' || node.kind === 'spot') && (
            <ScanForm id={node.id} kind={node.kind} name={node.name} hasLabel={!!code} />
          )}
          <NodeForms
            id={node.id}
            kind={node.kind}
            name={node.name}
            zone={node.zone}
            floorNumber={node.floor_number}
            floors={floorsFor(node)}
            site={{
              address: node.address,
              city: node.city,
              phone: node.phone,
              email: node.email,
              timezone: node.timezone,
              pickup_weekdays: node.pickup_weekdays,
              pickup_notice_days: node.pickup_notice_days,
              pickup_price_cents: node.pickup_price_cents,
              delivery_price_cents: node.delivery_price_cents,
              ebay_location_key: node.ebay_location_key,
            }}
            isAdmin={role === 'admin'}
          />
        </div>
        {node.children.length > 0 && (
          <ul className="mt-1 flex flex-col gap-1">
            {node.children.map((c) => (
              <Node key={c.id} node={c} />
            ))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <>
      <h1 className="font-display text-3xl font-bold">Locations</h1>
      <p className="mt-1 text-muted">
        The location tree: region, site, floors, rooms, lockers, bins and oversized spots. A site
        with one floor can do without floors. Under Attach a label or Scan a QR code, scan a blank
        label to put it on a place, a thing to move it to a bin, locker or spot, or a bin to move it
        into a locker. The staff app does the same.
      </p>
      {tree.length === 0 ? (
        <p className="mt-6">
          {role === 'admin'
            ? 'No locations yet. Add a region, then a site inside it, then rooms, lockers and bins.'
            : 'You do not work at a site yet. Ask an admin to add you to one.'}
        </p>
      ) : (
        <ul className="mt-6 flex flex-col gap-1 rounded-xl border border-line bg-white p-4">
          {tree.map((n) => (
            <Node key={n.id} node={n} />
          ))}
        </ul>
      )}
      {role === 'admin' && (
        <div className="mt-6">
          <AddRegionForm first={tree.length === 0} />
        </div>
      )}
    </>
  );
}
