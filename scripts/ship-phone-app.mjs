// Puts the latest code of one phone app on testers' iPhones. Run by .github/workflows/phone-apps.yml.
//
//   node ../../scripts/ship-phone-app.mjs [--new-build]     (from apps/customer or apps/staff)
//
// Most changes are JavaScript only, and go to the installed app as an update. A change to the native
// side (a new Expo package, an icon, a permission) gives the app another runtime version, which only
// a new build can have: that goes through Expo's cloud to TestFlight.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const EAS = 'eas-cli@28.5.0';
const CHANNEL = 'testflight';
const newBuild = process.argv.includes('--new-build');

const read = (args) =>
  execFileSync('npx', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
const run = (args) => execFileSync('npx', args, { stdio: ['ignore', 'inherit', 'inherit'] });

function report(line) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

function builds(...filters) {
  const list = JSON.parse(
    read([
      ...['--yes', EAS, 'build:list', '--platform', 'ios', '--channel', CHANNEL],
      ...['--limit', '10', '--json', '--non-interactive'],
      ...filters,
    ]),
  );
  // A failed or cancelled build is on nobody's phone.
  return list.filter((b) => !['ERRORED', 'CANCELED', 'PENDING_CANCEL'].includes(b.status));
}

const { runtimeVersion } = JSON.parse(
  read(['expo-updates', 'runtimeversion:resolve', '--platform', 'ios']),
);
if (!runtimeVersion) throw new Error('Could not work out the runtime version');

if (builds().length === 0 && !newBuild) {
  report('No TestFlight build yet, so there is no app to update. See docs/phone-apps.md.');
} else if (newBuild || builds('--runtime-version', runtimeVersion).length === 0) {
  run([
    ...['--yes', EAS, 'build', '--platform', 'ios', '--profile', 'testflight'],
    ...['--auto-submit', '--non-interactive', '--no-wait'],
  ]);
  report('A new build has started. TestFlight offers it when Apple has processed it.');
} else {
  run([
    ...['--yes', EAS, 'update', '--channel', CHANNEL, '--environment', 'preview'],
    ...['--platform', 'ios', '--message', process.env.UPDATE_MESSAGE || 'Update'],
    '--non-interactive',
  ]);
  report('Update sent. Close the app fully and open it twice to get it.');
}
