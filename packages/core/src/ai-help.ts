// The question before a customer's things go to an AI service, in the same words everywhere.

export const AI_HELP = {
  title: 'May AI name and sort your things?',
  what: 'We would send the names and photos of your things to an AI service, Anthropic in the United States. It finds the names, sorts your things and estimates what they are worth.',
  privacy:
    'We do not send your name or address, but a photo can show the room around a thing. Anthropic may keep what we send for up to 30 days.',
  later: 'You can change this any time under Account.',
  yes: 'Yes, use AI',
  no: 'No thanks',
  on: 'AI is on. It names your things from photos, sorts them and estimates what they are worth.',
  off: 'AI is off. You type the names and choose the categories yourself.',
  notAsked: 'AI is off until you turn it on.',
  turnOn: 'Turn AI on',
  turnOff: 'Turn AI off',
  /** Where a button for AI would be. */
  offHere: 'AI is off. You can turn it on under Account.',
} as const;
