// Sentry's Metro config adds debug IDs for readable stack traces; otherwise it is Expo's default.
const path = require('node:path');
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

const config = getSentryExpoConfig(__dirname);

// pdf-lib needs the ES module of its tslib. In a browser Metro picks a wrapper without a default export
// instead, and then no PDF can be made.
const pdfLib = require.resolve('pdf-lib', { paths: [path.join(__dirname, '../../packages/api')] });
const tslib = path.join(
  path.dirname(require.resolve('tslib', { paths: [pdfLib] })),
  'tslib.es6.js',
);
const { resolveRequest } = config.resolver;
config.resolver.resolveRequest = (context, name, platform) =>
  name === 'tslib' && context.originModulePath.includes('/pdf-lib/')
    ? { type: 'sourceFile', filePath: tslib }
    : (resolveRequest ?? context.resolveRequest)(context, name, platform);

module.exports = config;
