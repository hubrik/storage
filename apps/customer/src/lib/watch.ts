// Signs in the Apple Watch app with the phone, and signs it out with it. The watch app itself is in
// targets/watch.
import { askWatchToken } from '@storage/api';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import WatchLink from '../../modules/watch-link';
import { publishableKey, serverUrl, supabase } from './supabase';

/** `userId` is null when nobody is signed in, and undefined while that is not known yet. */
export function useWatch(userId: string | null | undefined) {
  useEffect(() => {
    const link = WatchLink;
    if (!link || userId === undefined) return;
    /** The question that is answered, or being answered. */
    let answered = '';
    let gone = false;

    async function answer() {
      if (!link || gone) return;
      const { ready, asks, user } = link.getState();
      if (!ready) return;
      if (!userId) return link.say({ user: '' });
      if (!asks) {
        // Someone else is signed in there: it signs out, and asks again.
        if (user !== userId) link.say({ user: userId });
        return;
      }
      if (asks === answered) return;
      answered = asks;
      try {
        const token = await askWatchToken(supabase);
        if (!gone)
          link.say({ user: userId, answers: asks, url: serverUrl, key: publishableKey, token });
      } catch {
        // Without a connection: again when the app comes back on the screen.
        answered = '';
      }
    }

    void answer();
    const heard = link.addListener('onChange', () => void answer());
    const shown = AppState.addEventListener('change', (state) => {
      if (state === 'active') void answer();
    });
    return () => {
      gone = true;
      heard.remove();
      shown.remove();
    };
  }, [userId]);
}
