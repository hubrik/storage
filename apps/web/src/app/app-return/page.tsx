// Stripe's hosted pages (adding a card, adding a bank account) send people back here.
export const metadata = { title: 'Back to the app' };

const MESSAGES: Record<string, { title: string; body: string }> = {
  'card:saved': { title: 'Card saved', body: 'Your card is saved for your monthly bill.' },
  'card:cancelled': {
    title: 'No card added',
    body: 'Nothing changed. You can add a card any time from Account.',
  },
  'payouts:done': {
    title: 'Bank details sent',
    body: 'Go back to the app to ask for your payout.',
  },
  'payouts:retry': {
    title: 'That link has expired',
    body: 'Go back to the app and tap the payout button again.',
  },
};

export default async function AppReturn({
  searchParams,
}: {
  searchParams: Promise<{ for?: string; outcome?: string }>;
}) {
  const { for: what, outcome } = await searchParams;
  const message = MESSAGES[`${what}:${outcome}`] ?? { title: 'All done', body: '' };
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 p-6">
      <h1 className="font-display text-3xl font-bold">{message.title}</h1>
      {message.body && <p>{message.body}</p>}
      <p className="text-muted">Close this page to go back to the Storage.ai app.</p>
    </main>
  );
}
