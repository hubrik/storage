// The questions before a customer's things go to an AI service, in the same words everywhere. There
// are three choices, each with its own question and answer: when they ask, by itself, and by our own
// team. A yes to one is never a yes to another.

/** One at a time, where the answer is needed. The team's is on the form for a pickup. */
export const AI_QUESTIONS = {
  suggest: {
    title: 'Send photos you choose to Anthropic in the United States?',
    what: 'Anthropic is an AI service. It suggests details of a thing, an estimated price and what a new one costs, only when you ask.',
    yes: 'Yes, when I ask',
    no: 'No, I type it myself',
  },
  auto: {
    title: 'May AI sort your things by itself?',
    what: 'We would send names, details and photos of your things to Anthropic, an AI service in the United States, without asking each time. It sorts them and estimates what they are worth.',
    yes: 'Yes, by itself',
    no: 'No thanks',
  },
} as const;

export const AI_HELP = {
  privacy:
    'Remove faces, labels and private details from photos first. US laws apply to what is processed there. Copies are normally deleted within 30 days, with exceptions.',
  later: 'You can enter details yourself, and change your choice under Account.',
  more: 'Read about AI and privacy',
  /** Where a button for AI would be. */
  offHere: 'AI is off. You can turn it on under Account.',
  /** On the form for a pickup or a drop-off. */
  atPickup: 'STOR.IST may use AI to list my things from photos',
  atPickupMore:
    'The photos go to Anthropic in the United States, where US laws apply, and can show the room around your things. Copies are normally deleted within 30 days, with exceptions. Without this we type the list.',
} as const;

export type AiChoice = 'suggest' | 'auto' | 'team';

/** Under Account: each choice has a switch of its own. */
export const AI_CHOICES: { choice: AiChoice; label: string; detail: string }[] = [
  {
    choice: 'suggest',
    label: 'When I ask',
    detail: 'Suggest details, a price and a replacement cost from the photos I choose.',
  },
  {
    choice: 'auto',
    label: 'By itself',
    detail:
      'Sort my things and estimate what they are worth, from their names, details and photos.',
  },
  {
    choice: 'team',
    label: 'At pickups and in storage',
    detail: 'STOR.IST drivers and staff may use photos of my things to list and name them.',
  },
];
