/**
 * The watch app is Swift, so a change to it needs a new build and cannot go out as an update. Without
 * this only a change to its settings would count (scripts/ship-phone-app.mjs).
 *
 * Not what a build writes in that folder itself, the icon and the build number: the app would come out
 * with another runtime version than the one updates are sent to.
 * @type {import('expo/fingerprint').Config}
 */
module.exports = {
  extraSources: [{ type: 'dir', filePath: 'targets/watch', reasons: ['Apple Watch app'] }],
  ignorePaths: ['targets/watch/Assets.xcassets/**/*', 'targets/watch/Info.plist'],
};
