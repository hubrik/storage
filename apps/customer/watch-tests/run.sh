#!/bin/bash
# The tests of the watch app, on a Mac with Xcode and xcodegen. Screenshots go to pictures/.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf result.xcresult pictures
xcodegen --quiet
node stand-in.mjs &
# How busy the Mac is, for when a test fails because everything is slow.
(while sleep 30; do
  echo "-- $(date -u +%T) load $(sysctl -n vm.loadavg)"
  ps -Aceo pcpu,comm -r | sed -n 2,5p
done) &
trap 'kill %1 %2' EXIT
# The newest 46 mm watch there is.
watch=$(xcrun simctl list devices available -j | node -e '
  const all = Object.entries(JSON.parse(require("fs").readFileSync(0)).devices);
  const some = all.filter(([os]) => os.includes("watchOS")).flatMap(([, d]) => d);
  console.log(some.filter((d) => d.name.includes("46mm")).at(-1)?.udid ?? some.at(-1).udid)')
# A watch that has just started is too slow for the first test, so it starts during the build and
# opens the app once before the tests do.
xcrun simctl boot "$watch" || true
xcodebuild build-for-testing -project Watch.xcodeproj -scheme Watch -destination "id=$watch" \
  -derivedDataPath build -quiet
xcrun simctl bootstatus "$watch" -b
xcrun simctl install "$watch" build/Build/Products/Debug-watchsimulator/Watch.app
xcrun simctl launch "$watch" ist.stor.customer.watchkitapp || true
# GitHub's small Macs sometimes lose the test runner halfway, with the app still running well. What
# failed runs once more, and every failure is printed.
status=0
xcodebuild test-without-building -project Watch.xcodeproj -scheme Watch -destination "id=$watch" \
  -derivedDataPath build -resultBundlePath result.xcresult -quiet \
  -retry-tests-on-failure -test-iterations 2 || status=$?
xcrun xcresulttool get test-results tests --path result.xcresult --compact || true
# A crash of the app counts, also when the second try went well.
sleep 10
crashes=$(find ~/Library/Logs/DiagnosticReports -name 'Watch-*' 2>/dev/null || true)
for crash in $crashes; do
  echo "== $crash"
  head -c 6000 "$crash"
  status=1
done
ls ~/Library/Logs/DiagnosticReports || true
xcrun xcresulttool export attachments --path result.xcresult --output-path pictures || true
exit $status
