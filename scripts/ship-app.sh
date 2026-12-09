#!/usr/bin/env bash
# Ship rKeyChat to THIS Mac: bump the version and build counter, package and sign the app, install it into
# /Applications as THE rKeyChat, record it in the machine ledger, relaunch it.
#
#   npm run ship                       bump + build + install + relaunch
#   npm run ship -- --build-only       bump + build; the installers land in ~/Anjou/_deliveries/rkeychat-desktop/
#   npm run ship -- --no-bump          keep package.json's version (a rebuild of the same version, same bytes expected)
#
# After this the app opened from Applications or the Dock IS the newest code, and Settings › Updates says so
# (running version, build, commit, where it runs from). Then `npm run release -- --notes "…"` signs the records and
# puts the build on the update channel, so every other rKeyChat offers "Update to <version>".
#
# ONE rKeyChat ON THIS MAC (Guy, 2026-11-25). The installed app runs its own daemon (in-process) on the device's
# port. A daemon left running from the source tree (`rkeychat start --background`, a test build) holds that port,
# and the installed app would attach to it and show the OLD code with the new icon: that is why "where is our
# local rKeyChat instance" had no simple answer. So this script stops any daemon on the port before it opens the
# new app, and the previous bundle never stays beside the new one in /Applications.
#
# A SHIP IS A COMMIT, AND IT IS GUY'S WORD (~/Anjou/_publishing/start-and-ship.md, 2026-12-01). This is the official
# build; a change is tried and shown with the test build (`npm start`), which builds nothing. So this script refuses
# work that is not committed, and no agent runs it to look at a change.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
cd "$HERE"
BUILD_ONLY=0; BUMP=1
for a in "$@"; do case "$a" in --build-only) BUILD_ONLY=1 ;; --no-bump) BUMP=0 ;; esac; done
[[ "$(uname -s)" == Darwin ]] || { echo "ship-app.sh installs on macOS; on Linux use npm run dist:linux" >&2; exit 2; }
APP_ID="rkeychat-desktop"
DELIVERIES="$HOME/Anjou/_deliveries/rkeychat-desktop"

# What is shipped is a commit, so anyone can find what a version holds. A file git does not know yet counts too: it
# would go into the package unrecorded. (The version bump below is this script's own commit.)
DIRTY="$(git status --porcelain 2>/dev/null || true)"
if [[ -n "$DIRTY" ]]; then
  echo "ship: there is work here that is not committed:" >&2
  head -12 <<<"$DIRTY" >&2
  echo "ship: commit it first (a ship is a commit). To try it without a build: npm start" >&2
  exit 1
fi

# ONE BUILD KEPT (~/Anjou/_publishing/disk.md, Guy 2026-11-26): a build needs room, and every ship ends by removing the
# versions it replaced. Refuse to start with less than 15 GB free: a Mac build and its copies take about 3 GB, and a
# ship that runs out of disk halfway leaves no app at all (lesson disk-filled-after-the-app-was-quit).
FREE_KB="$(df -k "$HOME" | tail -1 | awk '{print $4}')"
if (( FREE_KB < 15 * 1024 * 1024 )); then
  echo "ABORT: only $(( FREE_KB / 1024 / 1024 )) GB free; a build needs 15. See what can go: node "$HOME/Anjou/_publishing/lessons/tools/tidy-disk/tidy-disk.mjs"" >&2; exit 1
fi

# 0. the lessons check: every FAIL is a build stopped before it is made
if [[ -f "$HOME/Anjou/_publishing/lessons/check.mjs" ]]; then
  node "$HOME/Anjou/_publishing/lessons/check.mjs" rKeyChat --release || { echo "ABORT: the lessons check failed (above); nothing was built" >&2; exit 1; }
fi
# a clone that is behind origin ships old code (~/Anjou/AGENTS.md): refuse
git fetch -q origin 2>/dev/null || echo "WARN: could not fetch origin; shipping what is here"
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
if git rev-parse -q --verify "origin/$BRANCH" >/dev/null 2>&1 && [[ -n "$(git log --oneline "HEAD..origin/$BRANCH" 2>/dev/null)" ]]; then
  echo "ABORT: this clone is behind origin/$BRANCH; pull first" >&2; exit 1
fi

# 1. bump: PATCH +1 (every delivery bumps PATCH, AGENTS.md §5) and the build counter YYYY-MM-DD.N (N counts up for the day)
OLD_VERSION="$(node -p "require('./package.json').version")"
if (( BUMP )); then
  VERSION="$(node -p "const p='$OLD_VERSION'.split('.');p[2]=+p[2]+1;p.join('.')")"
  node -e "for (const f of ['package.json','app/package.json']) { const p=require('./'+f); p.version='$VERSION'; require('fs').writeFileSync(f, JSON.stringify(p,null,2)+'\n') }"
else
  VERSION="$OLD_VERSION"
fi
TODAY="$(date +%Y-%m-%d)"
LAST_N="$(ls "$DELIVERIES" 2>/dev/null | grep '\.release\.json$' | xargs -I{} node -p "try{JSON.parse(require('fs').readFileSync('$DELIVERIES/{}','utf8')).build}catch{''}" 2>/dev/null | grep "^$TODAY\." | sed 's/.*\.//' | sort -n | tail -1 || true)"
BUILD="$TODAY.$(( ${LAST_N:-0} + 1 ))"
COMMIT="$(git rev-parse --short HEAD)"
if (( BUMP )); then
  git add package.json app/package.json
  git commit -q -m "rKeyChat $VERSION (build $BUILD)" ${SHIP_TRAILER:+-m "$SHIP_TRAILER"} && COMMIT="$(git rev-parse --short HEAD)"
fi
# what the running copy says about itself (src/version.js reads it; git-ignored, shipped inside the app)
printf '{ "build": "%s", "commit": "%s", "builtAt": "%s" }\n' "$BUILD" "$COMMIT" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > src/build.json
echo "rKeyChat $VERSION (build $BUILD, commit $COMMIT)"

# 2. package: the shell, then the signed and notarized Mac app (build-app.sh), copied into the deliveries folder
npm run app:build
bash scripts/build-app.sh mac
BUILT="release/mac-arm64/rKeyChat.app"
[[ -d "$BUILT" ]] || { echo "ABORT: $BUILT was not produced" >&2; exit 1; }
# the versions this one replaces, and electron-builder's copies in release/ (the deliverables are in _deliveries)
tidy() { [[ -f "$HOME/Anjou/_publishing/lessons/tools/tidy-disk/tidy-disk.mjs" ]] && node "$HOME/Anjou/_publishing/lessons/tools/tidy-disk/tidy-disk.mjs" --app rkeychat-desktop --apply | tail -1 || true; rm -rf "${HERE:?}/release"; }
if (( BUILD_ONLY )); then
  tidy
  echo "built, not installed: rKeyChat $VERSION (build $BUILD) is in $DELIVERIES"
  echo "publish it: npm run release -- --notes 'what changed'"
  exit 0
fi

# 3. the build is signed by Peardrive LLC (build-app.sh verified it, seven PASS lines). Never sign it again here.
SIG="$(codesign -dv "$BUILT" 2>&1 || true)"
grep -q '^TeamIdentifier=[A-Z0-9]\{10\}$' <<<"$SIG" || { echo "ABORT: the build is not signed by a publisher; not installing it" >&2; exit 1; }

# 4. quit the running rKeyChat app, and stop a daemon running from a source tree on the device's port (a test build's
#    too). The app is told to quit only when its process was seen: the sentence STARTS an app that is not running.
#    Seen, and ended, by its executable (ps -axo comm), never by command lines (scripts/installed-app.sh says why).
. "$HERE/scripts/installed-app.sh"
if installed_rkeychat_running; then
  osascript -e 'tell application id "com.rkeychat.app" to quit' >/dev/null 2>&1 || true
  for _ in $(seq 1 20); do installed_rkeychat_running || break; sleep 0.5; done
fi
for LEFT in $(installed_rkeychat_pids); do kill "$LEFT" 2>/dev/null || true; done
# An app that was already quitting can be stuck in its own exit (2026-12-09: the main process sat for an hour in Node's
# handle cleanup, its daemon long stopped). It answers neither the quit nor the kill, the bundle was replaced under it,
# and `open` then only woke the stuck process: the ship said "shipped" with no rKeyChat running. So what is still there
# after five more seconds is ended for good, and nothing is installed under a process that would not go.
for _ in $(seq 1 10); do installed_rkeychat_running || break; sleep 0.5; done
for LEFT in $(installed_rkeychat_pids); do echo "the old rKeyChat ($LEFT) was stuck in its quit; ended"; kill -9 "$LEFT" 2>/dev/null || true; done
for _ in $(seq 1 10); do installed_rkeychat_running || break; sleep 0.5; done
if installed_rkeychat_running; then echo "ABORT: the installed rKeyChat is still running ($(installed_rkeychat_pids | tr '\n' ' ')) and would not quit; nothing was installed" >&2; exit 1; fi
node bin/rkeychat.js stop >/dev/null 2>&1 || true
for _ in $(seq 1 20); do curl -s -m 1 "http://127.0.0.1:$(node -p "try{require(require('os').homedir()+'/.rkeychat/config.json').port||4455}catch{4455}")/api/rooms" >/dev/null 2>&1 || break; sleep 0.5; done

# 5. install: the new bundle takes the place of the old one; nothing is left beside it (the updater keeps its
#    previous copy under ~/.rkeychat/updates/previous.noindex, out of Spotlight's sight; a ship keeps none)
DEST="/Applications/rKeyChat.app"
rm -rf "$DEST.new" "$DEST.previous"
ditto "$BUILT" "$DEST.new"
rm -rf "$DEST"
mv "$DEST.new" "$DEST"
VERIFY="$HOME/Anjou/_publishing/mac/verify-signed.sh"
if [[ -x "$VERIFY" ]]; then
  NOTARIZED=""; if xcrun stapler validate "$BUILT" >/dev/null 2>&1; then NOTARIZED="--notarized"; fi
  VOUT="$("$VERIFY" "$DEST" $NOTARIZED 2>&1)" || { echo "$VOUT" >&2; echo "ABORT: the app installed in /Applications is not signed as it was built (see the FAIL line above)" >&2; exit 1; }
  echo "installed copy: signed by the publisher${NOTARIZED:+, notarized}, $(grep -c '^PASS' <<<"$VOUT") checks pass"
fi
# the build output is not a second app on this Mac (lessons: stray-app-copies), and older versions go
tidy

# 6. the machine ledger (~/.anjou/versions.json, one entry per app id; AGENTS.md §7)
mkdir -p "$HOME/.anjou"
node -e "
const fs=require('fs'),f=process.env.HOME+'/.anjou/versions.json';
let l={};try{l=JSON.parse(fs.readFileSync(f,'utf8'))}catch{}
l['$APP_ID']={version:'$VERSION',build:'$BUILD',commit:'$COMMIT',installedAt:new Date().toISOString(),app:'$DEST',source:'$HERE'};
delete l.rkeychat;
fs.writeFileSync(f,JSON.stringify(l,null,2)+'\n')"

# 7. relaunch through LaunchServices: its own process, its own daemon, its own permissions
open "$DEST"
# shipped means running: the installed app answers on the device's port, and says it is this version from this place
PORT="$(node -p "try{require(require('os').homedir()+'/.rkeychat/config.json').port||4455}catch{4455}")"
RUNS=""
for _ in $(seq 1 60); do
  RUNS="$(curl -s -m 2 "http://127.0.0.1:$PORT/api/state" 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const v=JSON.parse(s).device.version;console.log(v.version+' '+v.from)}catch{}})" 2>/dev/null || true)"
  [[ "$RUNS" == "$VERSION $DEST" ]] && break
  sleep 1
done
if [[ "$RUNS" != "$VERSION $DEST" ]]; then
  echo "ABORT: rKeyChat $VERSION is installed in $DEST but is not what answers on port $PORT (it says: '${RUNS:-nothing}'). Open it and look before releasing." >&2
  exit 1
fi
echo "shipped: rKeyChat $VERSION (build $BUILD) → $DEST, running"
echo "to the update channel (every device on it sees it): npm run release -- --notes 'what changed'"
