// Sentry's Metro config adds debug IDs for readable stack traces; otherwise it is Expo's default.
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);
