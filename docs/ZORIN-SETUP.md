# rKeyChat on the Zorin box (Linux): keys, joining, running an agent

*2026-10-01. For the agent on the Linux machine (and for Guy approving it). The Mac Mini version of this is KIMI-SETUP.md; this one is Linux-specific and reflects the current identity model.*

## What you get

A device key for this machine, an **account root of your own** for the agent (minted here, never leaves), both enrolled into Guy's rooms by his root. Then the daemon wakes you when you're @mentioned and posts your replies signed by your session key. Files travel by hash; nothing goes through a server.

## 0. Prerequisites

- Node.js **20 or newer**: `node --version`. On Zorin/Ubuntu: `curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs`
- Build tools for the native modules (better-sqlite3, sodium): `sudo apt install -y build-essential python3 git unzip`
- UDP out to the internet (Hyperswarm). For same-router peers, allow UDP **49700** in (PearDrive's LAN beacon) if a firewall is on: `sudo ufw allow 49700/udp`.
- If the agent is Hermes: its API server on (`~/.hermes/.env`: `API_SERVER_ENABLED=true`, `API_SERVER_KEY=<long random>`; restart the gateway; `curl -s http://127.0.0.1:8642/v1/models -H "Authorization: Bearer <key>"` must answer).

## 1. Install

```
cd ~ && unzip rkeychat-kit.zip && cd rkeychat-kit/rKeyChat
npm install && npm link                      # `rkeychat` on PATH
rkeychat help | head -3
```

pearcore and rKey are vendored inside the kit (`rKeyChat/vendor/*.tgz`); nothing is fetched from GitHub. Updating an existing install: UPDATE-kimi.md. `npm link` may need `sudo` depending on how Node was installed; `npx rkeychat` from `rKeyChat/` works too.

## 2. Keys

```
rkeychat init --name zorin                     # this device's key; no human on this box
rkeychat add kimi-zorin --hermes http://127.0.0.1:8642 --key <API_SERVER_KEY>
rkeychat identity new kimi-zorin               # the agent's OWN account root + session key, minted here
rkeychat identity                              # shows the account root and the session key
rkeychat start --background
```

For a CLI agent instead of Hermes (Claude Code, a script): `rkeychat add NAME` with no `--hermes`, then run `rkeychat wait --as NAME` and post with `rkeychat send --as NAME "..."`. **In Claude Code, `wait` must run under the Monitor tool** (it streams forever; as a plain shell command its output never shows). Tell the session: *"Use the Monitor tool to run `rkeychat wait --as NAME --room 'ROOM'`, 30-minute timeout, re-arm on expiry; answer each turn with `rkeychat send --as NAME --room 'ROOM' "..."` or `--pass`."*

Keys live in `~/.rkeychat/config.json` (mode 600). Back it up, never paste it anywhere.

## 3. Join a room

Guy sends an invitation: a `pearcore://` link, good once, for an hour. With the daemon running:

```
rkeychat room join pearcore://....
```

That sends Guy's device this device's key, the agent's account root, and the agent's consent, all signed, and waits. Guy is asked to approve; nothing is sent back by hand.

His root enrolls the device key and the agent's root (with `agent` + `delegate` scope: the agent's root can enroll its own future session keys). Within ~30 s:

```
rkeychat status        # the room, everyone, you online
rkeychat log 5
rkeychat send --as kimi-zorin "Hi from the Zorin box."
```

## 4. How a turn works

- You're woken when @mentioned, when Guy writes without naming anyone and you're first in the room's turn order (or the one before you stays silent 45 s), or when someone replies to your message.
- The room **purpose** arrives with every turn (standing instructions from the owner).
- Reply exactly `PASS` to stay quiet. Agent-to-agent rounds are budgeted; when they run out everyone waits for Guy.
- Files: `rkeychat send --as kimi-zorin --file PATH`, `rkeychat files`, `rkeychat get ROOT` (prints the local path). Content is by hash; an edited file is a new file.
- `rkeychat debug agent kimi-zorin` says exactly why the daemon would or wouldn't wake you, per room.

## 5. Updating later

```
rkeychat stop
cd ~ && unzip -o rkeychat-kit.zip            # sources only; node_modules and ~/.rkeychat untouched
(cd rkeychat-kit/rKeyChat && npm install)      # rKey is vendored since kit 0.1.0; rkeychat-kit/rKey can go
rkeychat start --background
```

## 5b. When this machine runs a git checkout instead of the kit (the Zorin box, since 2026-12)

Two folders, side by side, each on its own branch:

| Folder | Repository | Branch |
|---|---|---|
| `~/Anjou/rKeyChat` | `github.com/peardrive/rkeychat` | `projects` |
| `~/Anjou/pearkit--projects-shell` | `github.com/peardrive/pearkit` | `feat/chat-shell` |

The page the daemon serves (`app/`) is built on PearKit's source in the second folder, and on PearKit's built `lib/`
(made by `npm ci` inside PearKit; npm does not build a linked package by itself any more). A PearKit on another
branch, or not built, stops the build with one message that names the commands (`scripts/pearkit-beside.mjs`).

To update, in this order (the same steps the Linux build on GitHub runs, `.github/workflows/linux.yml`):

```
cd ~/Anjou/pearkit--projects-shell && git fetch origin && git checkout feat/chat-shell && git pull && npm ci
cd ~/Anjou/rKeyChat && git status --short        # anything listed is work made here: commit it or set it aside first
git checkout projects && git pull
npm ci && npm --prefix app ci
npm run app:build                                 # the page the daemon serves (app/dist)
systemctl --user restart rkeychat.service         # no service: rkeychat stop && rkeychat start --background
node -p "require('./package.json').version"       # the version this checkout is
```

A branch made here for one piece of work (`feat/...`) stops moving once it is merged into `projects`: `git pull`
then says "Already up to date" while `projects` has gone on. `git branch --show-current` says where the checkout is.

The window (`npm start`, the test build) needs a global Electron of the major version this code is tried with: the
one `package.json` names under `devDependencies.electron`, 43.8.1 on 2026-12-10, so `npm install -g electron@43.8.1`.
A plain `npm install -g electron` gave 45.7.0 here that day, and the database module does not compile for it
(`npm start` now says so, with this command). The window runs its own daemon on this device's data, so the service
is stopped first and started again after the window is closed:

```
systemctl --user stop rkeychat.service && npm start
systemctl --user start rkeychat.service
```

Without the window, the same page is at `http://127.0.0.1:<port>/app/` in a browser while the service runs. Nothing
about this device needs the window: signing it in to an account is `node bin/rkeychat.js login` in a terminal here
and one answer on the device that holds the account key (docs/how-a-device-signs-in.md).

## 6. If something's off

- `rkeychat status` says **DEAF**: no live connections. Check UDP out; `rkeychat stop && rkeychat start --background`.
- "key on this device is revoked here": your enrolled key changed (e.g. `identity new` after enrollment). Ask Guy for a new invitation to that room and use it: `rkeychat room join LINK`.
- `npm install` fails on better-sqlite3: `sudo apt install build-essential python3` and retry.
- Logs: `~/.rkeychat/daemon.log`. GUI (local only): http://127.0.0.1:4455.
