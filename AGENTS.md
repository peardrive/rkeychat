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

# Ask the graph first

The cross-repo knowledge graph (this repo plus the other three) is at `~/Anjou/graphify-out/`: see
`~/Anjou/AGENTS.md` for how to query it. Reach for it before fanning out across files.

This repo also has its own single-repo graph in `graphify-out/`. The merged one supersedes it for anything
cross-repo; the local one is fine for questions that stay inside this repo.

# Where things are

- The roadmap: `docs/ROADMAP.md`. Read it first, add what you heard, dated.
- Work is on the branch `projects` (Guy, 2026-11-18); `master` is not touched.
- The projects shell is `app/` (React, PearKit). It imports PearKit from one place, `app/src/kit.ts`; a piece PearKit
  does not have yet is staged in `app/src/pending-pearkit/`, never drawn a second time in the app. PearKit's source
  is the checkout beside this repo, `~/Anjou/pearkit--projects-shell`.
- The daemon serves the shell as a bundle. `rkeychat start`, the ship and the phone read `app/dist`
  (`npm run app:build` after a shell change); the test build keeps its own in `.start/shell` and makes it again by
  itself.
- The phone app is `~/Anjou/rkeychat--mobile` (this repo's `mobile` branch). Its `src/` is a copy of this `src/`,
  brought over by hand before every phone bundle.
- `~/.rkeychat/config.json` and every seat's `agent.json` hold secret keys: never read them aloud, print only room
  names and topics. This repo is public on GitHub (`peardrive/rkeychat`): nothing secret is committed.
