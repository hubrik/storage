// Reads sign-in codes from the local Mailpit inbox that the Supabase CLI runs.
const MAILPIT = process.env.MAILPIT_URL ?? 'http://127.0.0.1:55324';

type MailpitList = { messages: { ID: string; To: { Address: string }[]; Created: string }[] };

/** Delete one address's mail, so tests signing in other people at the same time are not disturbed. */
export async function clearInbox(email?: string) {
  if (!email) {
    await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
    return;
  }
  await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`, {
    method: 'DELETE',
  });
}

export async function latestCode(email: string, timeoutMs = 15_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const list = (await (await fetch(`${MAILPIT}/api/v1/messages`)).json()) as MailpitList;
    const msg = list.messages.find((m) => m.To.some((t) => t.Address.toLowerCase() === email));
    if (msg) {
      const body = (await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json()) as {
        Text: string;
      };
      const code = /\b(\d{6})\b/.exec(body.Text)?.[1];
      if (code) return code;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No sign-in code arrived for ${email}`);
}
