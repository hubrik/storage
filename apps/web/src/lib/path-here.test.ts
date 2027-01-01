import { expect, it } from 'vitest';
import { pathHere } from './path-here';

it('keeps a path on this site', () => {
  expect(pathHere('/admin/items?q=red%20kayak#top')).toBe('/admin/items?q=red%20kayak#top');
});

it.each([
  'https://example.com',
  '//example.com',
  '/\\example.com',
  '/\t/example.com',
  '/.//example.com',
  'admin',
  '',
  null,
])('refuses %j', (value) => {
  expect(pathHere(value)).toBeNull();
});
