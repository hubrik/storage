import type { PickupSite } from '@storage/api';

/** Who to ask about an order: the phone and email of the site it is kept at. */
export function SiteContact({
  site,
}: {
  site: Pick<PickupSite, 'phone' | 'email'> | null | undefined;
}) {
  if (!site?.phone && !site?.email) return null;
  return (
    <p className="mt-2">
      Questions?{' '}
      {site.phone && (
        <>
          Call{' '}
          <a href={`tel:${site.phone.replace(/[^\d+]/g, '')}`} className="font-semibold underline">
            {site.phone}
          </a>
        </>
      )}
      {site.phone && site.email && ' or email '}
      {!site.phone && site.email && 'Email '}
      {site.email && (
        <a href={`mailto:${site.email}`} className="font-semibold underline">
          {site.email}
        </a>
      )}
      .
    </p>
  );
}

/** The address, with a link that opens it in the phone's maps. */
export function SiteAddress({ site }: { site: PickupSite | null | undefined }) {
  if (!site?.address) return null;
  const { address, city } = site;
  const place =
    city && !address.toLowerCase().includes(city.toLowerCase()) ? `${address}, ${city}` : address;
  return (
    <p className="mt-2">
      <span className="font-semibold">{place}</span>
      <br />
      <a
        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`}
        target="_blank"
        rel="noreferrer"
        className="inline-block min-h-11 py-2 font-semibold text-green underline"
      >
        Get directions
      </a>
    </p>
  );
}
