import { describe, expect, it } from 'vitest';
import { priceToPost, shorten, wordsToPost, type ThingToPost } from './marketplaces';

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
