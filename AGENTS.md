# rKeyChat: what is particular here

Read `~/Anjou/AGENTS.md` first: it is the foundation every agent follows, whatever model or tool it runs on. This
file only adds what is particular to rKeyChat. `CLAUDE.md` beside it is a link to this file; edit this one.

# Test build, ship, release

Try a change: `npm start` (the test build: this source, in a window, in the global Electron; nothing is built).
It opens the real data (`~/.rkeychat`), so it first quits the installed rKeyChat and stops the daemon on the device's
port: say so before it runs, because every agent listening in a room (`rkeychat wait`) loses its daemon for that
moment. `npm start -- --practice` opens the practice profile instead (its own data folder, keys, port, projects
folder and network, in `~/.rkeychat-practice/`, beside the installed app). `npm start -- --check` makes everything
ready and opens no window.
The same test build by double click: **"rKeyChat Beta"** in `~/Applications` (rKeyChat's icon with BETA in the
corner). It runs `npm start` here, so it opens the real data: never open it to look at something, use
`npm start -- --practice` from a terminal. It is not a build and is never remade for a code change
(`scripts/start.sh` has it made again only when the global Electron changes).
The window names itself: "from source", the branch and the commit, at the top of the page and in Settings › Updates.
Never tell an app to quit by AppleScript unless you have seen its process: that sentence starts an app that is not
running. Quit a test build by its process number.
Ship: `npm run ship`, only when the work is committed and Guy says "ship". It refuses uncommitted work.
Release: `npm run release`, only when Guy says "release".
Unclear which? Ask: "Is this a test build, a ship or a release?"
`rkeychat start` is the daemon without a window. How all of it works: `docs/DESKTOP.md`.

Only a ship proves, in this app: installing over the previous version; the in-app update (Update to X, the swap,
the way back to the previous version); the microphone under rKeyChat's own name; the dock icon and the name in the
menu bar; a file the package leaves out (`build.files` in package.json) and the database module compiled into the
package; the first run of a downloaded copy on a Mac that never had rKeyChat; the Linux build; signing and
notarization. The phone is its own build (`~/Anjou/rkeychat--mobile`), which no test build on the Mac proves.

A change to what is kept on disk (the config, the room store, a move of folders, a migration) is tried on the
practice profile first.

# Which data each way of running opens (2026-12-11, after a test saved over the real config)

On 2026-12-11 a test file run by itself saved a made-up device's config over `~/.rkeychat/config.json` on Guy's
MacBook. The account key was in it and nowhere else. Lesson: `a-test-run-by-itself-overwrote-the-real-config`.

| The way | The data it opens |
|---|---|
| the live dev page (`npm --prefix app run dev:phone`) | none: a fake daemon, nothing of rKeyChat's is read or written |
| the daemon's tests | a temporary folder of their own |
| the practice profile (`npm start -- --practice`) | `~/.rkeychat-practice/`: its own keys, projects and network |
| the test build (`npm start`, "rKeyChat Beta"), the ship, the release, `rkeychat` in a terminal | the real data, `~/.rkeychat` |

- **Tests run only as `npm test`, or `node --import ./test/setup.mjs --test test/<file>`.** Never
  `node --test test/<file>` alone, never a test file run as a script. `src/config.js` now refuses to choose the real
  folder under a test, so the wrong way fails instead of writing; the rule stands all the same.
- **Before any command in this repo, know which row of the table it is.** `node bin/rkeychat.js ...` with no
  `RKEYCHAT_DATA` set is the last row: it acts on Guy's real device. A script, a one-off `node -e`, a harness: name
  its data folder (`RKEYCHAT_DATA=...`) or it is the real one.
- **The config is never written blind** (Guy: "is a file here? ... if we do, dear God, do not overwrite it").
  `saveConfig` reads what is there, refuses another device's config, writes beside and renames, and keeps what it
  replaces in `config-kept/`. Never go around it: no `writeFileSync` on `config.json` anywhere else, and no code that
  deletes `config.json`, `config-kept/`, `pearcore/` or `rooms/` to "start clean". A device that has to become a new
  one moves the old files aside, in the app's own code, and says so.
- Any other file that cannot be made again (a key, a record only this device holds) gets the same three: read
  first, beside and rename, keep the one before.

# Interface work: on the live dev page first (Guy, 2026-12-07)

"I don't see why we wouldn't do this for desktop and phone, just because iteration and actually playing with stuff
would be way faster ... piecemeal, like one button at a time, one little element or component at a time."

- A change to the interface (a button, a component, a layout, a page) is made and played with on the live dev page
  before anything is built: `npm --prefix app run dev:phone` serves the shell on the network
  (`https://<this Mac's address>:5181/app/`, self-signed, so the phone's browser asks once; Tailscale's address works
  off the Wi-Fi). It runs on the fake daemon (`app/src/mock`), so it touches no real data, and every saved file shows
  on the phone within a second. On the phone: Safari, Share, Add to Home Screen opens it full screen, like the app.
- The page's Debug button is the way Guy talks back: the voice and every tap stream to this Mac while the note
  records, into `~/.anjou/dev-notes/rkeychat/<id>/` (note.json, the recording, trace.jsonl; the dev server prints
  each step as it lands). Read the newest note there when Guy says he left one, before anything else.
- What the dev page cannot show (say so instead of guessing): the camera and anything native to the phone app (the
  keyboard as the app sees it, copy and share through the app, the notes space, the real network). Those wait for
  the phone install. A piece that works on the dev page is then a test build, a ship or a release, as always.
- The fake daemon grows with the interface: a new route the shell calls gets its mock the same day, so the page
  always opens.
- **A process, or a way things go wrong, is drawn as a practice scene before it is built** (Guy, 2026-12-11: "a
  super clever way to do this ... i like that as a build for walkthrough of when we are trying to do something or
  when things go wrong"). Account › Practice scenes (`app/src/mock/scene.ts`, `?scene=<id>`): the page as one device
  of the story, each side of it a scene, walked through on the phone and answered with a debug note. Its screens are
  made of the shared pieces (`StepsDialog`, `Dialog`, `KeyChangeCard`, `TypeToConfirm`, `NumberedLines`, `StatusRow`,
  in `app/src/kit.ts`), never written out by hand: "fixing them once ought to fix them everywhere they are applied".
  A note about one screen is answered in the piece, then every scene is walked again.

# Proposals: options to press before anything is built (Guy, 2026-12-14)

"Show me options", "give me a few designs", "explore this" mean a **proposal**: five working options of the element,
built inside the shell on the live dev page at the place it will live, switched by the glass proposal bar
(Account › Proposals, `?proposal=<id>`). Option 1 familiar (or Guy's exact description), 2 an analogue, 3-5 creative
(games, real-world). PearKit, visual over verbose, every button working on the fake daemon. Then Guy **picks**, then
it is **built**. The standard: `docs/PROPOSALS.md`; the registry: `app/src/proposals/`.

# Ask the graph first

The cross-repo knowledge graph (this repo plus the other three) is at `~/Anjou/graphify-out/`: see
`~/Anjou/AGENTS.md` for how to query it. Reach for it before fanning out across files.

This repo also has its own single-repo graph in `graphify-out/`. The merged one supersedes it for anything
cross-repo; the local one is fine for questions that stay inside this repo.

# Where things are

- The roadmap: `docs/ROADMAP.md`. Read it first, add what you heard, dated.
- Work is on the branch `projects` (Guy, 2026-11-18); `master` is not touched.
- The projects shell is `app/` (React, PearKit). It imports PearKit from one place, `app/src/kit.ts`; a piece PearKit
  does not have yet is staged in `app/src/pending-pearkit/`, never drawn a second time in the app. PearKit is the
  package from GitHub (root and `app/`): since 2026-12-25 the `develop` commit `github:peardrive/pearkit#bac710e`
  (through PR #69, the share window and the page links; PearKit's guides allow a `develop` commit), to become `#semver:^0.5.0` once v0.5.0 is released;
  imported by name
  from `'pearkit'` (update names from `'pearkit/updates'`), never by a path into it; no checkout beside the repo.
  Every pop-up goes through PearKit's `AppModal` (`import { AppModal as Modal } from 'pearkit'`).
- The daemon serves the shell as a bundle. `rkeychat start`, the ship and the phone read `app/dist`
  (`npm run app:build` after a shell change); the test build keeps its own in `.start/shell` and makes it again by
  itself.
- The phone app is `~/Anjou/rkeychat--mobile` (this repo's `mobile` branch). Its `src/` is a copy of this `src/`,
  brought over by hand before every phone bundle.
- `~/.rkeychat/config.json` and every seat's `agent.json` hold secret keys: never read them aloud, print only room
  names and topics. This repo is public on GitHub (`peardrive/rkeychat`): nothing secret is committed.

# PearKit's chat sets: the owner's answers (Guy, 2026-12-16)

PearKit's guides `Chat/USING.md` and `AddMenu/USING.md` ask these once; the answers, so no agent asks again:

- **Add button: the Dock stack** (`addLook: 'stack'`; on a phone it is the small list by itself). Inside the field at
  its right end, then the mic, then Send, all one height.
- **Delete: two kinds** (Guy, 2026-12-16 evening, asked again by Chat/USING.md at PearKit 6445f40; it replaces his
  earlier "the author and the project's owner"): anyone may delete any message **for me** (gone from this device only,
  `hidden-messages.json`, `POST /api/messages/hide`, Undo in the toast), and its author or the project's owner **for
  everyone** (`POST /api/redact`, "Message removed"). `onDeleteForMe`, `onDeleteForEveryone`, `roomOwnerId`. Not yet:
  an agent's person deleting its message for everyone (`onBehalfOf`) and "lost", both need a room rule; see the
  roadmap.
- Done 2026-12-16 on PearKit v0.4.0: `AddStack` in PearKit's `Composer` `add`, `MessageActions` under every message;
  the staged `add/`, `GlassComposer`, `AddFanIcon`, `EmojiReactions` and the rest are deleted. Then on PearKit
  `develop` 6445f40 the same day: every message is PearKit's own MessageRow (`app/src/components/RoomList.tsx` gives
  it `renderText`, `below` and `foldLines`), and the field is PearKit's `size="lg"`, `fieldClassName`, `sendable`.
  The old row lives on only as the looks of the `messages` proposal (`app/src/proposals/MessageLooksRow.tsx`).
- **Tools under a message: none at rest** (Guy, 2026-12-19 and his pick of 2026-12-20; Chat/USING.md says the tools
  are always shown, this is the owner's answer for rKeyChat). A message at rest shows its words and, on its bottom
  right edge, the reactions it was given. A hold (phone) or a plain click (computer) opens it: the author over it,
  the emoji pill (seven and the whole list), then the small list: the time, Reply, Copy, Details, Delete. Details is
  a whole page. Staged in `app/src/pending-pearkit/` (`CalmRow`, `CalmHeld`, `CalmLine`, `calm.ts`, `calmLooks.ts`)
  until PearKit has the pieces; PearKit's MessageRow and MessageActions are used only under the `messages` and
  `wide` proposals. The roadmap entry "A calm conversation" has his words and what is still open.
- **A permission that waits: a card in the conversation** (Guy, 2026-12-21: "Permission request as a card"), the
  line on the field says "Waiting for you". **The emoji on a held message: the seven most used** (the same day).
- **The agent's mode is on the agent, nowhere else** (Guy, 2026-12-21). On an agent's page, right under its name:
  one glass pill (`ModePill` in `AgentHead`, staged in `app/src/pending-pearkit/`) that grows down into Ask, Edits,
  Plan, Auto and shrinks back on a pick. Kept per agent by the device it runs on. Never add the mode as a row, a
  menu entry or a setting anywhere else; a new per-agent setting of that weight is asked first (roadmap, "The agent's
  mode: what is still to answer").
