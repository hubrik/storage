#!/bin/bash
# The tests of the watch app, on a Mac with Xcode and xcodegen. Screenshots go to pictures/.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf result.xcresult pictures
xcodegen --quiet
node stand-in.mjs &
trap 'kill %1' EXIT
# The newest 46 mm watch there is.
watch=$(xcrun simctl list devices available -j | node -e '
  const all = Object.entries(JSON.parse(require("fs").readFileSync(0)).devices);
  const some = all.filter(([os]) => os.includes("watchOS")).flatMap(([, d]) => d);
  console.log(some.filter((d) => d.name.includes("46mm")).at(-1)?.udid ?? some.at(-1).udid)')
status=0
xcodebuild test -project Watch.xcodeproj -scheme Watch -destination "id=$watch" \
  -resultBundlePath result.xcresult -quiet || status=$?
xcrun xcresulttool export attachments --path result.xcresult --output-path pictures || true
exit $status
