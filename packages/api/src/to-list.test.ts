import { describe, expect, it } from 'vitest';
import { listingDetailsSchema, missingForShop, shopPhotos } from './to-list';

const photo = (kind: string) => ({ id: kind, storage_path: `x/${kind}.jpg`, kind });

describe('missingForShop', () => {
  it('asks for a photo, a name, a category and a condition', () => {
    expect(
      missingForShop({
        title: ' ',
        category: null,
        condition: null,
        photos: [photo('customer_pre')],
      }),
    ).toEqual(['a shop photo', 'a name', 'a category', 'its condition']);
  });
  it('is happy with all four', () => {
    expect(
      missingForShop({
        title: 'Lamp',
        category: 'home',
        condition: 'good',
        photos: [photo('intake')],
      }),
    ).toEqual([]);
  });
});

it('never counts a private photo as a shop photo', () => {
  const all = ['customer_pre', 'door_verification', 'intake', 'listing'].map(photo);
  expect(shopPhotos(all).map((p) => p.kind)).toEqual(['intake', 'listing']);
});

describe('listingDetailsSchema', () => {
  const form = {
    title: ' Desk ',
    description: '',
    category: '',
    kind: '',
    brand: '',
    model: '',
    color: '',
    condition: '',
    condition_note: '',
    width_cm: '120',
    depth_cm: '60.54',
    height_cm: '',
  };
  it('reads the form, with blanks as not filled in', () => {
    expect(listingDetailsSchema.parse(form)).toMatchObject({
      title: 'Desk',
      category: null,
      condition: null,
      width_cm: 120,
      depth_cm: 60.5,
      height_cm: null,
    });
  });
  it('refuses a measurement that is not a number', () => {
    const r = listingDetailsSchema.safeParse({ ...form, width_cm: '4 ft' });
    expect(r.error?.issues[0]?.message).toContain('centimetres');
  });
});
