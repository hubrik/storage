// The questions before a customer's things go to an AI service, in the same words everywhere. There
// are three choices, each with its own answer: when they ask, by itself, and by our own team.

export const AI_HELP = {
  title: 'May AI name and sort your things?',
  what: 'We would send names and photos of your things to an AI service, Anthropic in the United States. You choose when.',
  asked: 'Only when I ask: AI suggests a name, a category and a price from the photos you choose.',
  always:
    'Also by itself: AI sorts your things and estimates what they are worth, without you asking each time.',
  privacy:
    'We do not send your name or address, but a photo can show the room around a thing. Anthropic may keep what we send for up to 30 days.',
  later: 'You can change this any time under Account.',
  yes: 'Yes, also by itself',
  onlyAsked: 'Only when I ask',
  no: 'No thanks',
  /** Where a button for AI would be. */
  offHere: 'AI is off. You can turn it on under Account.',
  /** On the form for a pickup or a drop-off. */
  atPickup: 'STOR.IST may use AI to list my things from photos',
  atPickupMore:
    'The photos go to Anthropic in the United States, and can show the room around your things. Without this we type the list.',
} as const;

export type AiChoice = 'suggest' | 'auto' | 'team';

/** Under Account: each choice has a switch of its own. */
export const AI_CHOICES: { choice: AiChoice; label: string; detail: string }[] = [
  {
    choice: 'suggest',
    label: 'When I ask',
    detail: 'Suggest a name, a category and a price from the photos I choose.',
  },
  {
    choice: 'auto',
    label: 'By itself',
    detail: 'Sort my things and estimate what they are worth, from their names and photos.',
  },
  {
    choice: 'team',
    label: 'At pickups and in storage',
    detail: 'STOR.IST drivers and staff may use photos of my things to list and name them.',
  },
];
