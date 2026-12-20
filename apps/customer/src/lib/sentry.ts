import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';

// Crash and error reports. Without EXPO_PUBLIC_SENTRY_DSN (local development, tests) nothing is sent.
const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;

Sentry.init({
  dsn,
  enabled: !!dsn,
  environment:
    process.env.EXPO_PUBLIC_SENTRY_ENVIRONMENT ?? (__DEV__ ? 'development' : 'production'),
  release: Constants.expoConfig?.version,
  tracesSampleRate: 0.1,
  // Names, emails and addresses stay out of reports.
  sendDefaultPii: false,
});

export { Sentry };
