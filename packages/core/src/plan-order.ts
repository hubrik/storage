// What someone buys with the Unlimited plan, in the same words on the website and in the iPhone app.
// They check it before they pay. private.email_plan_copy sends the same facts afterwards.
import { OFFICE_TZ } from './time';

export type Seller = {
  business_name: string | null;
  business_address: string | null;
  support_email: string | null;
  support_phone: string | null;
};

/** On a day the next month does not have, the last day of that month, as Stripe and Apple do. */
function aMonthLater(from: Date): Date {
  const to = new Date(from);
  to.setUTCDate(1);
  to.setUTCMonth(to.getUTCMonth() + 1);
  const last = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate();
  to.setUTCDate(Math.min(from.getUTCDate(), last));
  return to;
}

/** The order as rows of a name and a text. */
export function planOrder({
  seller,
  price,
  through,
  now = new Date(),
}: {
  seller: Seller;
  /** For one month, as it is shown: "$15". */
  price: string;
  through: 'card' | 'apple';
  now?: Date;
}): { label: string; text: string }[] {
  const day = (d: Date) =>
    d.toLocaleDateString('en-CA', { dateStyle: 'long', timeZone: OFFICE_TZ });
  const next = day(aMonthLater(now));
  const apple = through === 'apple';
  return [
    {
      label: 'Sold by',
      text: [
        seller.business_name ? `${seller.business_name}, operating as STOR.IST` : 'STOR.IST',
        seller.business_address,
        seller.support_phone,
        seller.support_email,
      ]
        .filter(Boolean)
        .join(', '),
    },
    {
      label: 'You get',
      text: 'As many areas and things at home as you like, and you can connect your own AI assistant. You need the internet and a current browser or iPhone.',
    },
    { label: 'Not included', text: 'Storage with us, pickups, deliveries and selling.' },
    { label: 'First month', text: `${day(now)} to ${next}` },
    {
      label: 'Price',
      text: apple
        ? `${price} a month. Apple shows the total, with any tax, before you confirm.`
        : `${price} CAD a month. No tax is added, so the total is ${price} CAD.`,
    },
    {
      label: 'You pay with',
      text: apple ? 'Your Apple Account. Apple bills you.' : 'Your card, through Stripe.',
    },
    {
      label: 'It renews',
      text: `Every month by itself until you cancel. The next payment is on ${next}. We write to you 30 to 60 days before a new price starts.`,
    },
    {
      label: 'Cancelling',
      text: `Any time, without a fee, ${
        apple
          ? 'in the settings of your iPhone. Do it at least a day before the next payment.'
          : 'on this page.'
      } You keep Unlimited for the time you paid for. We do not usually refund unused days when you change your mind. Your rights under the law still apply.`,
    },
  ];
}
