import Link from 'next/link';
import { listShopContacts } from '@storage/api';
import { connection } from 'next/server';
import { mainButton } from '@/components/get-app-button';
import { publicClient } from '@/lib/supabase/public';
import { SiteContact } from '../orders/[token]/pickup-site';
import letters from '../pictures/letters.webp';
import { Heading, Points, StoryPage, textLink } from '../story-page';

export const metadata = {
  title: 'Contact us',
  description: 'How to reach the people at STOR.IST, by email or by phone.',
};

const EMAIL = 'rik@stor.ist';

const FASTER = [
  [
    'Something in the shop',
    'If its page has a question box, ask there. The answer helps the next person too.',
  ],
  [
    'An order',
    'The link in your receipt opens your order page. If you’re collecting it from us, you can book or change your time there, and it has the address.',
  ],
  [
    'Your account',
    <>
      Write from the email address you sign in with, so we can find you. You can also{' '}
      <Link href="/delete-account" className={textLink}>
        delete your account
      </Link>{' '}
      yourself.
    </>,
  ],
] as const;

export default async function ContactPage() {
  await connection();
  const places = await listShopContacts(publicClient());
  const reachable = places.filter((p) => p.phone || p.email);
  return (
    <StoryPage
      title="Contact us"
      intro={
        <>
          <p>A question, an idea or something that went wrong: we’d like to hear it.</p>
          <a href={`mailto:${EMAIL}`} className={`${mainButton} mt-8`}>
            Email {EMAIL}
          </a>
        </>
      }
      picture={letters}
      alt="A stack of old letters tied with string"
    >
      {reachable.map((p) => (
        <section key={p.id}>
          <Heading>{p.city ?? p.name}</Heading>
          <SiteContact site={p} />
        </section>
      ))}

      <Heading>Quicker answers</Heading>
      <Points points={FASTER} />
    </StoryPage>
  );
}
