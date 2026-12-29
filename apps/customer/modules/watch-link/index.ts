import { requireOptionalNativeModule, type NativeModule } from 'expo';

/** What the watch said last. */
export type WatchState = {
  /** There is a watch with our app on it. */
  ready: boolean;
  /** A new id each time it wants to sign in. Empty when it is signed in. */
  asks: string;
  /** Who is signed in there. */
  user: string;
};

declare class WatchLink extends NativeModule<{ onChange: (state: WatchState) => void }> {
  getState(): WatchState;
  say(context: Record<string, string>): void;
}

/** Null where there is no Apple Watch: on Android, on the web, and in an older build of the app. */
export default requireOptionalNativeModule<WatchLink>('WatchLink');
