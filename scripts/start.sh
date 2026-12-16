#!/usr/bin/env bash
# npm start: THE TEST BUILD. rKeyChat run from its source, in this terminal, in the one global Electron.
# Nothing is built: no version raised, no package, no signing, nothing written to dist/, _deliveries or
# /Applications. The standard: ~/Anjou/_publishing/start-and-ship.md (short form in ~/Anjou/AGENTS.md).
#
#   npm start                      the real data (~/.rkeychat): the installed rKeyChat is quit first
#   npm start -- --practice        the practice profile: its own folder, its own keys, its own network
#   npm start -- --practice=two    a second practice copy, to meet the first
#   npm start -- --check           make everything ready and prove the database opens; no window
#   npm start -- --room            the classic room page in the window, not the projects shell
#   RKEYCHAT_SHOT=/path/p.png npm start -- --practice    the window saves a picture of itself (to look without the screen)
#
# The official build is `npm run ship`, and only on Guy's word.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
cd "$HERE"

# Started by the Dock icon (rKeyChat Beta) there is no terminal: a fault before the window opens is said in a window.
if [[ -n "${ANJOU_TEST_LAUNCHER:-}" && -x "$ANJOU_TEST_LAUNCHER/Contents/MacOS/say-fault" ]]; then
  trap 'c=$?; [[ $c -ne 0 ]] && "$ANJOU_TEST_LAUNCHER/Contents/MacOS/say-fault" $c; true' EXIT
fi

PRACTICE=""; CHECK=0
for a in "$@"; do
  case "$a" in
    --practice) PRACTICE="one" ;;
    --practice=*) PRACTICE="${a#--practice=}" ;;
    --check) CHECK=1 ;;
    --room) export RKEYCHAT_SHELL=room ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "npm start: unknown option $a (see: npm start -- --help)" >&2; exit 2 ;;
  esac
done
if [[ -n "$PRACTICE" && ! "$PRACTICE" =~ ^[a-z0-9-]{1,24}$ ]]; then echo "npm start: a practice name is lower-case letters, digits and dashes" >&2; exit 2; fi

[[ -d node_modules ]] || { echo "npm start: no node_modules here. Once: npm install" >&2; exit 1; }

# 1. THE ONE GLOBAL ELECTRON. Under `npm run`, node_modules/.bin is first on the PATH: taken out, so the copy the
#    ship packages with (devDependencies, for electron-builder only) is never the one a test build runs in.
CLEAN_PATH=""; IFS=':' read -r -a PARTS <<<"$PATH"
for p in "${PARTS[@]}"; do [[ "$p" == *node_modules/.bin* ]] || CLEAN_PATH="${CLEAN_PATH:+$CLEAN_PATH:}$p"; done
ELECTRON="$(PATH="$CLEAN_PATH" command -v electron || true)"
if [[ -z "$ELECTRON" ]]; then
  echo "npm start: no global Electron on the PATH. Install it once: npm install -g electron" >&2; exit 1
fi
# Its version is the line that looks like one, not the first line: a global Electron that was just installed fetches
# its program on its first run and says "Downloading Electron binary..." before anything else (2026-12-10, the Linux
# machine: those words were taken for the version and the database module was "compiled for" them). Asked twice at
# most: the second time the program is there.
electron_version() {
  local out line
  out="$("$ELECTRON" --version 2>/dev/null || true)"
  while IFS= read -r line; do
    line="${line%$'\r'}"
    if [[ "$line" =~ ^v?([0-9]+\.[0-9]+\.[0-9]+[-.+0-9A-Za-z]*)$ ]]; then printf '%s' "${BASH_REMATCH[1]}"; return 0; fi
  done <<<"$out"
  return 1
}
EV="$(electron_version)" || EV="$(electron_version)" || true
[[ -n "$EV" ]] || { echo "npm start: $ELECTRON did not say its version. Run it once by hand (electron --version), then start again." >&2; exit 1; }

# 2. THE TEST BUILD'S OWN ICON, "rKeyChat Beta": made by the one shared tool when missing, made again when the global
#    Electron changed, otherwise only named. It holds none of rKeyChat's code and is never remade for a code change.
RUN=""; LAUNCHER=""; MAKER="$HOME/Anjou/_publishing/test-launcher/make-launcher.mjs"
if [[ "$(uname -s)" == "Darwin" && -f "$MAKER" ]]; then
  DEST="$HOME/Applications"; [[ -n "${ANJOU_TEST_LAUNCHER:-}" ]] && DEST="$(dirname "$ANJOU_TEST_LAUNCHER")"
  LAUNCHER="$(PATH="$CLEAN_PATH" node "$MAKER" "$HERE" --dest "$DEST" --if-stale --print-path 2>/dev/null || true)"
  [[ -n "$LAUNCHER" && -x "$LAUNCHER/Contents/MacOS/Electron" ]] && RUN="$LAUNCHER/Contents/MacOS/Electron"
fi

# 3. THE DATABASE MODULE FOR THIS ELECTRON. pearcore's database (better-sqlite3) is the one module compiled for one
#    runtime at a time. node_modules keeps the copy for plain Node (npm test, `rkeychat start`, the checks). A second
#    copy is compiled for the global Electron in a folder OUTSIDE the repo and moved into the ignored .start/sqlite:
#    compiled inside the repo, the compiler also rebuilt node_modules' copy and every test stopped (lesson
#    compiling-for-electron-inside-the-repo-rebuilt-node-modules). electron/from-source.cjs hands it to the app.
SIDE="$HERE/.start/sqlite"
BIN="$SIDE/node_modules/better-sqlite3/build/Release/better_sqlite3.node"
WANT="electron $EV, better-sqlite3 $(node -p "require('./node_modules/better-sqlite3/package.json').version")"
if [[ ! -f "$BIN" || "$(cat "$SIDE/built-for" 2>/dev/null || true)" != "$WANT" ]]; then
  echo "npm start: compiling the database module for Electron $EV (once per Electron version, about a minute)"
  WORK="$(mktemp -d "${TMPDIR:-/tmp}/rkeychat-start.XXXXXX")"
  mkdir -p "$WORK/node_modules"; cp -R node_modules/better-sqlite3 "$WORK/node_modules/better-sqlite3"
  rm -rf "$WORK/node_modules/better-sqlite3/build"
  printf '%s' '{"name":"rkeychat-start-modules","private":true,"dependencies":{"better-sqlite3":"*"}}' >"$WORK/package.json"
  REBUILD="$HERE/node_modules/.bin/electron-rebuild"
  [[ -x "$REBUILD" ]] || { echo "npm start: $REBUILD is missing. Once: npm install" >&2; exit 1; }
  if ! (cd "$WORK" && "$REBUILD" -f -v "$EV" -m "$WORK" -w better-sqlite3 -o better-sqlite3) >"$WORK/build.log" 2>&1; then
    echo "npm start: the database module did not compile for Electron $EV." >&2
    # The usual reason (2026-12-10, the Linux machine: `npm install -g electron` gave 45.7.0): the global Electron is
    # a newer major than the one this code is tried with, and the database module has no code for it yet. Said in
    # words, with the command, before the compiler's own lines.
    TRIED="$(node -p "String(require('./package.json').devDependencies.electron || '').replace(/^[^0-9]*/, '')" 2>/dev/null || true)"
    if [[ -n "$TRIED" && "${EV%%.*}" != "${TRIED%%.*}" ]]; then
      echo "  This code is tried with Electron $TRIED (package.json); the global one here is $EV, another major version," >&2
      echo "  and the database module (better-sqlite3) is not written for it. Install the one the code is tried with," >&2
      echo "  then start again:" >&2
      echo "      npm install -g electron@$TRIED" >&2
    fi
    ERRS="$(grep -m 6 -E ' error: |fatal error' "$WORK/build.log" || true)"
    if [[ -n "$ERRS" ]]; then echo "  The compiler's first errors ($WORK/build.log has all of it):" >&2; printf '%s\n' "$ERRS" | cut -c1-220 >&2
    else echo "  The last lines of $WORK/build.log:" >&2; tail -15 "$WORK/build.log" >&2; fi
    exit 1
  fi
  rm -rf "${SIDE:?}"; mkdir -p "$HERE/.start"; mv "$WORK" "$SIDE"
  # the copy in node_modules must still be Node's: proven, not assumed
  node -e "new (require('better-sqlite3'))(':memory:').close()" || { echo "npm start: node_modules' database module no longer opens under plain Node. Run: npm rebuild better-sqlite3" >&2; exit 1; }
  echo "$WANT" >"$SIDE/built-for"
fi
ELECTRON_RUN_AS_NODE=1 "$ELECTRON" -e "require(process.argv[1])" "$BIN" || { rm -f "$SIDE/built-for"; echo "npm start: the database module in .start/ does not load in Electron $EV; run npm start again to compile it" >&2; exit 1; }
export RKEYCHAT_SQLITE_BINDING="$BIN"

# 4. THE SHELL, FROM ITS SOURCE AS IT IS. The daemon serves the projects shell as a bundle of app/src (on the
#    released PearKit installed in app/node_modules). The test build keeps its own bundle in the ignored .start/shell
#    and makes it again whenever a source file is newer, so the window never shows an older shell than the source. app/dist is left
#    alone: that one belongs to the ship, `rkeychat start` and the phone bundle (npm run app:build).
SHELL_OUT="$HERE/.start/shell"; STAMP="$HERE/.start/shell.built"
PEARKIT_PKG="$HERE/app/node_modules/pearkit/package.json"
STALE=0
if [[ ! -f "$SHELL_OUT/index.html" || ! -f "$STAMP" ]]; then STALE=1
elif [[ -n "$(find app/src app/index.html app/package.json app/vite.config.ts app/tailwind.config.cjs app/postcss.config.cjs "$PEARKIT_PKG" -type f -newer "$STAMP" -print -quit 2>/dev/null || true)" ]]; then STALE=1; fi
if (( STALE )); then
  VITE="$HERE/app/node_modules/.bin/vite"
  [[ -x "$VITE" ]] || { echo "npm start: the shell's modules are missing. Once: npm --prefix app install" >&2; exit 1; }
  echo "npm start: bundling the shell from app/src (it changed since the last start)"
  mkdir -p "$HERE/.start"; NEXT="$HERE/.start/shell.next"; rm -rf "$NEXT"; : >"$HERE/.start/shell.stamp"
  if ! (cd app && "$VITE" build --outDir "$NEXT" --emptyOutDir) >"$HERE/.start/shell.log" 2>&1; then
    echo "npm start: the shell did not bundle. The last lines of .start/shell.log:" >&2
    tail -15 "$HERE/.start/shell.log" >&2; exit 1
  fi
  rm -rf "${SHELL_OUT:?}"; mv "$NEXT" "$SHELL_OUT"; mv "$HERE/.start/shell.stamp" "$STAMP"
fi
export RKEYCHAT_APP="$SHELL_OUT"

# 5. THE MARK: the window says where this copy comes from (electron/main.js, Settings › Updates).
BRANCH="$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo '?')"
COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo '?')"
CHANGED=""; [[ -n "$(git status --porcelain --untracked-files=no 2>/dev/null)" ]] && CHANGED=", with changes not committed"
export RKEYCHAT_FROM_SOURCE="$BRANCH, $COMMIT$CHANGED"

# 5b. DOES THE NETWORK ANSWER THIS ELECTRON. On the real data only (the practice profile has its own network, on this
#     Mac). The program the window runs in is not the installed rKeyChat and not node: something on the Mac that
#     filters the network can know those two and hold this one back, and then the test build looks as if every other
#     device were off (2026-12-10, scripts/network-answers.cjs). Asked here, then in node, to say which one is deaf.
#     It never stops the start: a Mac with no network is an ordinary place to work.
network_note() {
  [[ -n "$PRACTICE" ]] && return 0
  local bin="${RUN:-$ELECTRON}" here plain
  here="$(ELECTRON_RUN_AS_NODE=1 "$bin" "$HERE/scripts/network-answers.cjs" 2>/dev/null || true)"
  [[ "$here" == "yes" ]] && return 0
  plain="$(PATH="$CLEAN_PATH" node "$HERE/scripts/network-answers.cjs" 2>/dev/null || true)"
  if [[ "$plain" == "yes" ]]; then
    echo "npm start: WARNING: the network answers node and does not answer the program this window runs in:" >&2
    echo "  $bin" >&2
    echo "  Something on this Mac that filters the network (Little Snitch, the firewall) has no allow for it. Until it" >&2
    echo "  is allowed there, this test build hears no other device and no other device hears it." >&2
  else
    echo "npm start: the network does not answer (is this Mac offline?): no other device is heard for now" >&2
  fi
}

if (( CHECK )); then
  network_note
  SQLITE="$(ELECTRON_RUN_AS_NODE=1 "$ELECTRON" -r "$HERE/electron/from-source.cjs" -e "const d=new (require('better-sqlite3'))(':memory:'); console.log(d.prepare('select sqlite_version() v').get().v); d.close()")"
  echo "npm start: ready. Electron $EV at $ELECTRON, the database opens (sqlite $SQLITE), the shell is bundled, $RKEYCHAT_FROM_SOURCE"
  [[ -n "$RUN" ]] && echo "npm start: its window opens as \"$(basename "$LAUNCHER" .app)\" ($LAUNCHER)"
  exit 0
fi

# The window TAKES THIS PROCESS OVER (exec), in the launcher's starter when there is one: the Dock then shows one
# tile, named "rKeyChat Beta". After exec no trap runs; whatever must end with the window watches its process number.
open_window() {
  if [[ -n "$RUN" ]]; then exec "$RUN" -r "$HERE/electron/from-source.cjs" "$HERE"; fi
  exec "$ELECTRON" -r "$HERE/electron/from-source.cjs" "$HERE"
}

if [[ -n "$PRACTICE" ]]; then
  # 6a. THE PRACTICE PROFILE: its own data folder (config, keys, rooms, pearcore), its own port, its own window
  #     storage, its own projects folder and its own network. Kept between runs. Never the real network: the one
  #     meeting point it is given is on this computer. The home folder stays the person's, so a seat's agent still
  #     finds its login; nothing of rKeyChat's own is read from or written to ~/.rkeychat.
  P="$HOME/.rkeychat-practice/$PRACTICE"
  mkdir -p "$P/data" "$P/window" "$P/projects"
  export RKEYCHAT_DATA="$P/data"
  if [[ ! -f "$P/data/config.json" ]]; then
    FREE_PORT="$(node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")"
    node bin/rkeychat.js init --name "practice-$PRACTICE" --human practice --port "$FREE_PORT" >/dev/null
    printf '{ "workspace": "%s", "workspaceChosen": true }\n' "$P/projects" >"$P/data/settings.json"
    echo "npm start: made the practice profile \"$PRACTICE\" in $P (a person named practice, no rooms yet)"
  fi
  PORT="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).port||4455" "$P/data/config.json")"
  NET_PORT=49748
  if ! pgrep -f "^node scripts/practice-network.mjs $NET_PORT" >/dev/null; then
    # ends with the window: it watches this process number, which the window takes over
    node scripts/practice-network.mjs "$NET_PORT" "$$" &
  fi
  export RKEYCHAT_PRACTICE="$PRACTICE"
  export RKEYCHAT_WINDOW_DATA="$P/window"
  export RKEYCHAT_BOOTSTRAP="127.0.0.1:$NET_PORT"
  echo "npm start: TEST BUILD, practice profile \"$PRACTICE\" ($RKEYCHAT_FROM_SOURCE)"
  echo "  its data: $P   its page: http://127.0.0.1:$PORT   the installed rKeyChat and ~/.rkeychat are not touched"
  open_window
fi

# 6b. THE REAL DATA (~/.rkeychat). One copy uses it at a time, so the installed rKeyChat is quit first, and a daemon
#     left on the device's port (`rkeychat start --background`, an earlier test build) is stopped: the window attaches
#     to a daemon it finds, and would show that one's older code. A change to what is kept on disk (the config, the
#     room store, a move of folders) is tried on the practice profile first; the ship has no further guard to keep.
unset RKEYCHAT_DATA RKEYCHAT_PORT RKEYCHAT_BOOTSTRAP RKEYCHAT_PRACTICE RKEYCHAT_WINDOW_DATA
network_note   # said before the installed rKeyChat is quit: with a deaf test build this Mac is off for the others
PORT="$(node -p "try{JSON.parse(require('fs').readFileSync(require('os').homedir()+'/.rkeychat/config.json','utf8')).port||4455}catch{4455}")"
# never told to quit unless its process was seen: the sentence STARTS an app that is not running. Seen by its
# executable (ps -axo comm), not by command lines (scripts/installed-app.sh says why).
. "$HERE/scripts/installed-app.sh"
if installed_rkeychat_running; then
  echo "npm start: quitting the installed rKeyChat (one copy uses ~/.rkeychat at a time)"
  osascript -e 'tell application id "com.rkeychat.app" to quit' >/dev/null 2>&1 || true
  for _ in $(seq 1 60); do installed_rkeychat_running || break; sleep 0.5; done
  if installed_rkeychat_running; then
    echo "npm start: the installed rKeyChat did not quit. Quit it, then start again." >&2; exit 1
  fi
fi
up() { curl -s -m 1 -o /dev/null "http://127.0.0.1:$PORT/api/rooms" 2>/dev/null; }
if up; then
  echo "npm start: stopping the rKeyChat daemon on port $PORT (the test build runs its own, from this source)"
  node bin/rkeychat.js stop >/dev/null 2>&1 || true
  for _ in $(seq 1 40); do up || break; sleep 0.5; done
  if up; then echo "npm start: something still answers on port $PORT. Stop it (rkeychat stop), then start again." >&2; exit 1; fi
  sleep 1 # an earlier test build lets go of its window lock a moment after its port
fi
echo "npm start: TEST BUILD on the real data ($RKEYCHAT_FROM_SOURCE). Nothing is built; the installed rKeyChat is untouched and opens again from Applications."
open_window
