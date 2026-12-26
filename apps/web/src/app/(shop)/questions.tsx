import Link from 'next/link';

const link = 'font-medium underline';

// The answers say what the storage agreement and the app do. Where things are kept and what happens
// when one is damaged are missing on purpose, until the owner has settled what we can promise.
const QUESTIONS: { question: string; answer: React.ReactNode }[] = [
  {
    question: 'Do I have to store things with you?',
    answer:
      'No. The home plans, coming soon, are for organizing what you have at home. Our storage is there for when you want something out of the house.',
  },
  {
    question: 'How do I get something back?',
    answer:
      'Find it in the app or on this website, choose “Bring it home” and pick a time to collect it. If you no longer want it, you can sell it instead.',
  },
  {
    question: 'Can I stop at any time?',
    answer:
      'Yes. Book a time to collect your things and pay your last bill. You stop paying for a bin or a place once it is empty.',
  },
  {
    question: 'What can’t you take?',
    answer: (
      <>
        Food, plants, animals, and anything that rots, leaks or smells. Fuel, paint, chemicals and
        fireworks. Guns, alcohol, tobacco and drugs. Cash, passports and identity papers. The{' '}
        <Link href="/terms" className={link}>
          storage agreement
        </Link>{' '}
        has the full list.
      </>
    ),
  },
  {
    question: 'Will the price change?',
    answer: 'If a price goes up, we tell you at least 30 days before. You can stop before it does.',
  },
];

export function Questions() {
  return (
    <div className="border-b border-line-strong">
      {QUESTIONS.map(({ question, answer }) => (
        <details key={question} className="group border-t border-line-strong">
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-4 text-xl font-medium [&::-webkit-details-marker]:hidden">
            {question}
            <svg
              viewBox="0 0 24 24"
              className="size-6 shrink-0 transition-transform group-open:rotate-45 motion-reduce:transition-none"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </summary>
          <p className="max-w-prose pb-6 text-lg text-ink-soft">{answer}</p>
        </details>
      ))}
    </div>
  );
}
