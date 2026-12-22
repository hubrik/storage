// Sound and haptics on every scan, so staff in gloves know what happened without looking.
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { createContext, useContext, useEffect, useMemo, type ReactNode } from 'react';

type Feedback = { ok: () => void; done: () => void; error: () => void };

const FeedbackContext = createContext<Feedback | null>(null);

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const okPlayer = useAudioPlayer(require('../../assets/sounds/ok.wav'));
  const donePlayer = useAudioPlayer(require('../../assets/sounds/done.wav'));
  const errorPlayer = useAudioPlayer(require('../../assets/sounds/error.wav'));

  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: true }).catch(() => undefined);
  }, []);

  const value = useMemo<Feedback>(() => {
    const play = (player: typeof okPlayer) => {
      try {
        player.seekTo(0);
        player.play();
      } catch {
        // Sound is a nicety; never block a scan on it.
      }
    };
    return {
      ok: () => {
        play(okPlayer);
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      },
      done: () => {
        play(donePlayer);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => undefined,
        );
      },
      error: () => {
        play(errorPlayer);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(
          () => undefined,
        );
      },
    };
  }, [okPlayer, donePlayer, errorPlayer]);

  return <FeedbackContext.Provider value={value}>{children}</FeedbackContext.Provider>;
}

export function useFeedback(): Feedback {
  const value = useContext(FeedbackContext);
  if (!value) throw new Error('useFeedback needs FeedbackProvider');
  return value;
}
