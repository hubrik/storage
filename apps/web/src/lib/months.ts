/** A month as its first day ("2026-12-01"), for people: "December 2026". */
export const monthLabel = (period: string) =>
  new Date(`${period}T12:00:00Z`).toLocaleDateString('en-CA', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
