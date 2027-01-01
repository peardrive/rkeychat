#!/usr/bin/env bash
# Build the phone app for the iPhone on the cable or wifi pairing, install it, and take the built app off this Mac.
#
#   bash scripts/install-iphone.sh                 the iPhone in IPHONE (default: the one paired iPhone)
#
# Why not `npx expo run:ios`: after building and installing it waits on its own and never returns (2026-11-25: 11 hours),
# so a chain behind it never ran. xcodebuild builds into ios/build/device, devicectl installs, and the built .app is
# removed afterwards: Spotlight lists any .app it finds, and a crossed-out "rKeyChat" in the Mac's app list was this
# build (Guy, 2026-11-26; ~/Anjou/_publishing/disk.md: one build kept).
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
# The iPhone: IPHONE, or the one paired iPhone this Mac lists. Its identifier is not written here: this repo is
# public (the personal scan, 2026-12-30; lesson nothing-personal-goes-to-github).
if [[ -z "${IPHONE:-}" ]]; then
  LIST="$(xcrun devicectl list devices 2>/dev/null || true)"
  ROWS="$(grep -E 'paired.*iPhone' <<<"$LIST" || true)"
  IPHONE="$(grep -oE '[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}' <<<"$ROWS" || true)"
  if [[ -z "$IPHONE" || "$IPHONE" == *$'\n'* ]]; then
    echo "✗ not exactly one paired iPhone here; name it: IPHONE=<its identifier> bash scripts/install-iphone.sh" >&2
    exit 1
  fi
fi
OUT="$HERE/mobile/ios/build/device"
# the shell the phone shows is rKeyChat/app/dist: build it now, or the phone gets whatever the last Mac ship left there
# (2026-11-28: the menu fix was committed after the ship and missed the first phone build)
npm --prefix "$HERE/../rKeyChat/app" run build 2>&1 | tail -1
cd "$HERE/mobile"
npm run bundle 2>&1 | tail -1
# every permission sentence of app.json into the generated project, which is not made again for a build (2027-01-01:
# scripts/patch-ios.mjs says why)
node "$HERE/scripts/patch-ios.mjs"
cd ios
# built for "any iPhone", not for the one on the cable: a build aimed at a locked phone stops before it starts
# ("The developer disk image could not be mounted", 2026-11-11 and again 2026-12-27). Only the install needs the phone.
env -u CLAUDECODE -u ELECTRON_RUN_AS_NODE xcodebuild -workspace rKeyChat.xcworkspace -scheme rKeyChat -configuration Release \
  -destination "generic/platform=iOS" -derivedDataPath "$OUT" -allowProvisioningUpdates build 2>&1 | tee "$OUT.log" | grep -E "error:|\*\* BUILD" || true
grep -q "\*\* BUILD SUCCEEDED" "$OUT.log" || { echo "✗ the iPhone build failed; see $OUT.log" >&2; exit 1; }
APP="$OUT/Build/Products/Release-iphoneos/rKeyChat.app"
# an install that fails (the phone locked or dropped off mid-copy) must say so and keep the built app for a retry:
# this line used to print "installed" whatever happened and delete the app (2026-11-29)
INSTALL=$(xcrun devicectl device install app --device "$IPHONE" "$APP" 2>&1 || true)
grep -E "App installed|bundleID|rror" <<<"$INSTALL" | grep -v "provisioning paramter" || true
if ! grep -q "App installed" <<<"$INSTALL"; then
  echo "✗ NOT installed: the iPhone refused or dropped the install (unlock it, keep it near, then retry):" >&2
  echo "  xcrun devicectl device install app --device $IPHONE \"$APP\"" >&2
  exit 1
fi
# the built app off this Mac (the build cache stays for the next build's speed; only the .app shows in Spotlight)
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u "$APP" >/dev/null 2>&1 || true
rm -rf "${APP:?}" "$OUT.log"
echo "installed on the iPhone; the built app removed from this Mac"
# like every ship script, end with the disk rules (one build kept): the build folder left here otherwise stops the
# next Mac release at its lessons check (2026-11-29)
node "$HOME/Anjou/_publishing/lessons/tools/tidy-disk/tidy-disk.mjs" --app rkeychat --apply 2>&1 | tail -1 || true
