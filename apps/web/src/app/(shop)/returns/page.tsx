import Link from 'next/link';
import { InfoPage, Part } from '../info-page';
import { returnPeriod } from '../returns';

export const metadata = {
  title: 'Returns',
  description: 'How to return something you bought in the shop.',
};

export default async function ReturnsPage() {
  const period = await returnPeriod();
  return (
    <InfoPage title="Returns">
      <p className="mt-3 text-lg">
        {period
          ? `You have ${period} to return a thing for a full refund. The time starts when you collect it, not when you pay.`
          : 'Contact us if something is wrong with a thing you bought.'}
      </p>
      {period && (
        <Part title="How to return something">
          <ol className="list-decimal space-y-2 pl-5">
            <li>Open your order page. The link is in the email we sent when you paid.</li>
            <li>Call or email us to say you are bringing it back.</li>
            <li>
              Bring it to the place where you collected it, in the condition you got it. Your order
              page shows the last day.
            </li>
            <li>We refund the card you paid with. It takes 5 to 10 days to show.</li>
          </ol>
        </Part>
      )}
      <Part title="If its owner sent it to you">
        <p>
          Some things are sold and sent by their owner. If one does not come, or is not as
          described, tell us on your order page before the day it says there. You cannot return
          those because you changed your mind.
        </p>
      </Part>
      <Part title="If it is not as described">
        <p>
          Tell us when you collect it, or as soon as you notice. If we got it wrong, you get your
          money back.
        </p>
      </Part>
      <Part title="Before you collect it">
        <p>
          You can also change your mind before you pick it up.{' '}
          <Link href="/contact" className="font-semibold text-green underline">
            Contact us
          </Link>{' '}
          and we cancel the order and refund you.
        </p>
      </Part>
    </InfoPage>
  );
}
