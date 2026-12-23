import { listShopContacts } from '@storage/api';
import { connection } from 'next/server';
import { publicClient } from '@/lib/supabase/public';
import { InfoPage, Part } from '../info-page';
import { SiteContact } from '../orders/[token]/pickup-site';

export const metadata = { title: 'Contact', description: 'How to reach the people at the shop.' };

export default async function ContactPage() {
  await connection();
  const places = await listShopContacts(publicClient());
  const reachable = places.filter((p) => p.phone || p.email);
  return (
    <InfoPage title="Contact us">
      <p className="mt-3 text-lg">
        Asking about one thing? Use the question box on its page. The answer helps the next person
        too.
      </p>
      {reachable.map((p) => (
        <Part key={p.id} title={p.city ?? p.name}>
          <SiteContact site={p} />
        </Part>
      ))}
      <Part title="About an order">
        <p>
          The link in your receipt opens your order page. You can book or change your collection
          time there, and it has the address.
        </p>
      </Part>
    </InfoPage>
  );
}
