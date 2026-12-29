import { describe, expect, it } from 'vitest';
import { planOrder } from './plan-order';

const nobody = {
  business_name: null,
  business_address: null,
  support_email: null,
  support_phone: null,
};
const text = (rows: ReturnType<typeof planOrder>, label: string) =>
  rows.find((r) => r.label === label)?.text;

describe('planOrder', () => {
  it('says who sells it, for how much, and when it renews', () => {
    const rows = planOrder({
      seller: { ...nobody, business_name: 'Example Ltd.', support_email: 'help@example.com' },
      price: '$15',
      through: 'card',
      now: new Date('2027-01-31T20:00:00Z'),
    });
    expect(text(rows, 'Sold by')).toBe('Example Ltd., operating as STOR.IST, help@example.com');
    expect(text(rows, 'Price')).toContain('the total is $15 CAD');
    expect(text(rows, 'First month')).toBe('January 31, 2027 to February 28, 2027');
    expect(text(rows, 'It renews')).toContain('The next payment is on February 28, 2027.');
  });

  it('leaves the total and cancelling to Apple in the iPhone app', () => {
    const rows = planOrder({
      seller: nobody,
      price: '$14.99',
      through: 'apple',
      now: new Date('2027-12-15T20:00:00Z'),
    });
    expect(text(rows, 'Sold by')).toBe('STOR.IST');
    expect(text(rows, 'Price')).toContain('Apple shows the total');
    expect(text(rows, 'Cancelling')).toContain('settings of your iPhone');
    expect(text(rows, 'First month')).toBe('December 15, 2027 to January 15, 2028');
  });
});
