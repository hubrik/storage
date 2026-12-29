const { readFileSync } = require('node:fs');
const { join } = require('node:path');

/** The Apple Watch app, written in Swift. It comes inside the iPhone app. See docs/watch-app.md. */
module.exports = (config) => {
  // Apple refuses a watch app with another version than the iPhone app it is in.
  if (
    !readFileSync(join(__dirname, 'Info.plist'), 'utf8').includes(
      `<string>${config.version}</string>`,
    )
  )
    throw new Error(`Put version ${config.version} in targets/watch/Info.plist too.`);
  return {
    type: 'watch',
    name: 'watch',
    displayName: 'STOR.IST',
    bundleIdentifier: '.watchkitapp',
    deploymentTarget: '10.0',
    icon: '../../assets/images/icon.png',
    colors: { $accent: '#FF5A00' },
  };
};
