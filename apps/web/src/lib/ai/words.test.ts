import { expect, it } from 'vitest';
import { connectHref, whereItGoes } from './words';

it('says where an AI lives', () => {
  expect(whereItGoes('https://claude.ai/api/mcp/auth_callback')).toBe('claude.ai');
  expect(whereItGoes('https://claude.ai.evil.example/callback')).toBe('claude.ai.evil.example');
  expect(whereItGoes('https://claude.ai@evil.example/')).toBe('evil.example');
  expect(whereItGoes('http://localhost:33418/callback')).toBe('an app on this computer');
  expect(whereItGoes('cursor://anysphere/callback')).toBe('an app on this device (cursor://)');
  expect(whereItGoes('nonsense')).toBe('an unknown address');
});

it('keeps an odd id in one piece', () => {
  expect(connectHref('a&next=/admin')).toBe('/connect?authorization_id=a%26next%3D%2Fadmin');
});
