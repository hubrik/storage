// Loads something from the server each time its screen comes to the front.
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { plainError } from './plain-error';

/** `load` must keep its identity (useCallback); a new one loads again. */
export function useLoad<T>(load: () => Promise<T>) {
  const [state, setState] = useState<{ of: () => Promise<T>; data: T }>();
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let current = true;
      load().then(
        (data) => {
          if (!current) return;
          setState({ of: load, data });
          setError(null);
        },
        (e: unknown) => {
          if (current) setError(plainError(e, 'Could not load this. Check your connection.'));
        },
      );
      return () => {
        current = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a new round loads again
    }, [load, round]),
  );
  return {
    /** Never what an earlier `load` answered. */
    data: state?.of === load ? state.data : undefined,
    error,
    reload: () => setRound((r) => r + 1),
  };
}
