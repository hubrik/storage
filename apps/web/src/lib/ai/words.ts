/** The page where someone lets an AI in. Supabase Auth sends them there with the id. */
export const connectHref = (id: string) =>
  `/connect?${new URLSearchParams({ authorization_id: id })}`;

/** "claude.ai": where an app says it lives. An app on someone's own computer has no such name. */
export function whereItGoes(redirectUri: string): string {
  const url = URL.canParse(redirectUri) ? new URL(redirectUri) : null;
  if (!url) return 'an unknown address';
  if (['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return 'an app on this computer';
  return url.protocol === 'https:' ? url.hostname : `an app on this device (${url.protocol}//)`;
}
