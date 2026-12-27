// Cards someone swiped away. Only kept while the app is running, so they are back the next time it
// is opened.
import { useCallback, useState } from 'react';

type Card = 'sorting' | 'worth';
const gone = new Set<Card>();

export function usePutAway(card: Card): [away: boolean, putAway: () => void] {
  const [away, setAway] = useState(() => gone.has(card));
  const putAway = useCallback(() => {
    gone.add(card);
    setAway(true);
  }, [card]);
  return [away, putAway];
}
