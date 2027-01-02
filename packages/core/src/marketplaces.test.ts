import { describe, expect, it } from 'vitest';
import {
  priceToPost,
  shorten,
  siteNotes,
  wordsForAnySite,
  wordsToPost,
  type ThingToPost,
} from './marketplaces';

const any = { title_max: null, description_max: null, has_title: true };
const skis: ThingToPost = {
  title: 'Skis with poles',
  description: 'Used two winters.',
  brand: 'Rossignol',
  model: null,
  color: 'Red',
  condition: 'good',
  condition_note: 'Scratch on the left one',
};

describe('what to paste on another site', () => {
  it('has the brand in the title once, and what is wrong with it', () => {
    const words = wordsToPost(skis, any);
    expect(words.title).toBe('Rossignol Skis with poles');
    expect(words.description).toBe(
      'Used two winters.\n\nBrand: Rossignol\nColour: Red\nCondition: Good\nMarks and faults: Scratch on the left one',
    );
    expect(wordsToPost({ ...skis, title: 'rossignol skis' }, any).title).toBe('rossignol skis');
  });
  it('puts the title first where there is no field for it', () => {
    const words = wordsToPost(skis, { ...any, has_title: false });
    expect(words.title).toBeNull();
    expect(words.description.startsWith('Rossignol Skis with poles\n\nUsed two')).toBe(true);
  });
  it('keeps to what the site takes, and never cuts off the faults', () => {
    const long = { ...skis, description: 'Lovely skis. '.repeat(200) };
    for (const has_title of [true, false]) {
      const words = wordsToPost(long, { title_max: 20, description_max: 300, has_title });
      expect(words.description.length).toBeLessThanOrEqual(300);
      expect(words.description).toContain('Scratch on the left one');
    }
    expect(wordsToPost(long, { ...any, title_max: 20 }).title).toBe('Rossignol Skis with');
  });
  it('says little about a thing we know little of', () => {
    const bare = { ...skis, description: null, brand: null, color: null, condition: null };
    expect(wordsToPost({ ...bare, condition_note: null }, any)).toEqual({
      title: 'Skis with poles',
      description: '',
    });
  });
  it('cuts at a word, or in one that is too long', () => {
    expect(shorten('one two three', 9)).toBe('one two');
    expect(shorten('one two three', 7)).toBe('one two');
    expect(shorten('abcdefghij', 4)).toBe('abcd');
  });
  it('asks their own price, or else the estimate', () => {
    expect(priceToPost({ list_price: 5000, estimated_value: 3000 })).toBe(5000);
    expect(priceToPost({ list_price: null, estimated_value: 3000 })).toBe(3000);
    expect(priceToPost({ list_price: null, estimated_value: 0 })).toBeNull();
  });
});

describe('siteNotes', () => {
  const roomy = { title_max: null, description_max: null, photos_max: null, has_title: true };
  const words = { title: 'Rossignol Skis', description: 'Condition: Good' };
  it('says nothing when everything fits', () => {
    expect(siteNotes(roomy, words, 30)).toBe('');
    expect(
      siteNotes({ title_max: 14, description_max: 15, photos_max: 3, has_title: true }, words, 3),
    ).toBe('');
  });
  it('says what to shorten, and how many photos', () => {
    expect(
      siteNotes({ title_max: 13, description_max: 14, photos_max: 2, has_title: true }, words, 3),
    ).toBe(
      'Shorten the title: it takes 13 characters. Shorten the description: it takes 14 characters. It takes 2 photos.',
    );
  });
  it('counts the title in the description where there is no title', () => {
    expect(siteNotes({ ...roomy, has_title: false, description_max: 30 }, words, 1)).toBe(
      'It has no title, so paste the title above the description. Shorten the description: it takes 30 characters.',
    );
  });
  it('cuts nothing from the words for any site', () => {
    const title = 'Long '.repeat(40).trim();
    expect(wordsForAnySite({ ...skis, title, brand: null, model: null }).title).toBe(title);
  });
});
