# rKeyChat as its own app

*2026-10-20. Guy: "I'm done with the browser tabs. Everything needs to be its own app."*

The desktop app is the daemon and its UI in a window: the same `src/ui/index.html` the browser
gets, served by the same `src/server.js`, with Electron as the frame. It is `electron/main.js`,
the same shape as PearDrive's (`peardrive/electron/main.js`), and nothing in `src/` knows it is
inside an app except one fact the preload exposes (`window.rkc.desktop`).

## Test build, ship, release (2026-12-01)

The app is run in exactly one of three ways (the standard for every app: `~/Anjou/_publishing/start-and-ship.md`).

```sh
npm start                 # TEST BUILD: this source in a window, the global Electron, the real data. Nothing is built.
npm start -- --practice   # the same on the practice profile "one" (--practice=two for a second, to talk to the first)
npm start -- --check      # make everything ready, open no window
npm run ship              # SHIP: the official build (version raised, signed, notarized, installed). Guy's word.
npm run release           # RELEASE: that build on the update channel. Guy's word.
```

**The test build** is `scripts/start.sh`. A change is tried and shown this way; nothing is written to `release/`,
`_deliveries` or /Applications, no version is raised, nothing is signed. What the script does, in order:

1. Finds the one global Electron (`npm install -g electron@<the version package.json names under devDependencies>`;
   a newer major may have no database module that compiles, and step 3 then says so with the command), with
   `node_modules/.bin` taken off the PATH first: under
   `npm run` that folder is first and would answer with the repo's own copy, which is there for the ship's packager
   only.
2. Asks the shared tool for the launcher, `~/Applications/rKeyChat Beta.app` (rKeyChat's icon with BETA in the corner;
   `~/Anjou/_publishing/test-launcher/make-launcher.mjs`, made again only when the global Electron changes). The window
   is opened by the launcher's Electron, so the Dock shows one tile named "rKeyChat Beta". A double click on that icon
   runs `npm start` here.
3. Compiles the database module (better-sqlite3) for that Electron, once per Electron version, in a folder outside
   the repo, and keeps it in the ignored `.start/sqlite`. `node_modules` keeps the copy compiled for plain Node, so
   the tests, `rkeychat start` and every agent's `rkeychat` command keep working. `electron/from-source.cjs`, loaded
   before the app, hands the side copy to better-sqlite3.
4. Bundles the shell into `.start/shell` whenever a file under `app/src` (or PearKit's source beside the repo) is
   newer than the last bundle, and points the daemon at it (`RKEYCHAT_APP`). `app/dist` is left alone: it belongs to
   the ship, `rkeychat start` and the phone bundle.
5. Sets the mark (`RKEYCHAT_FROM_SOURCE`: the branch, the commit, "with changes not committed"). The window shows it
   in its title, in a small label at the top of the page, and in Settings › Updates ("a test build from source").
6. **The real data** (no option): one copy uses `~/.rkeychat` at a time, so it quits the installed rKeyChat (only
   when its process is seen) and stops the daemon on the device's port, then runs its own daemon in-process from this
   source. Agents listening in a room lose their daemon for that moment and attach again.
   **The practice profile** (`--practice`): `~/.rkeychat-practice/<name>/` holds its own `data` (config and keys, a
   port of its own, the room store), `window` (the window's own data, so it runs beside the installed app) and
   `projects` (where its projects are made). Its network is a meeting point on this Mac only
   (`scripts/practice-network.mjs`, port 49748, which ends with the window), so nothing it does reaches a real room.
   It keeps the person's home folder: a seat's agent needs its login. Two profiles (`--practice`,
   `--practice=two`) find each other on that network. A change to what is kept on disk is tried here first.

A test build is given no place to install an update (`electron/updater.js`): the bundle its process is in is the
global Electron or the Beta launcher, never rKeyChat. Install says so and names the file.

To look at a window without the screen: `RKEYCHAT_SHOT=/path/picture.png npm start -- --practice` has the test build
save a picture of its own window a few seconds after the page loads. Quit a test build by its process number.

Only a ship proves: installing over the previous version; the in-app update, the swap and the way back; the
microphone under rKeyChat's own name (the test build asks once under "rKeyChat Beta"); the dock icon and the name in
the menu bar; a file `build.files` leaves out and the database module compiled into the package; the first run of a
downloaded copy; the Linux build; signing and notarization.

Underneath the ship: `npm run dist:mac` packages `release/rKeyChat-<version>-mac-arm64.{dmg,zip}` into
`~/Anjou/_deliveries/rkeychat-desktop/`, `npm run dist:linux` (on the Linux box) the AppImage and deb. Neither is a
way to look at a change.

## First run

A machine with no `~/.rkeychat/config.json` (someone who downloaded the dmg) gets `electron/first-run.html` in
the window: step 1 of 4, their name. `rkc.setup(name)` writes the same config `rkeychat init --human NAME`
would, boots the daemon in-process and loads the shell at `/app/?welcome=1`, which carries on with steps 2 to 4
(Connect your AI, Where projects live, Ready): [first-run.md](first-run.md). No terminal anywhere. Until 0.2.0 the
app showed an error box telling them to run `rkeychat init`, which a dmg has no way to do.

Since 0.3.0 (2026-11-24) the window opens the projects shell at `/app/`; `RKEYCHAT_SHELL=room` or `--room` gets
the classic room page at `/`.

## Where the daemon comes from

Three cases, tried in that order at launch (`ensureDaemon` in `electron/main.js`):

1. **A daemon is already running** on this device's port (`rkeychat start` in a terminal, or
   `--background`). The app attaches to it. Closing the window, or quitting the app, never touches
   it. This is the everyday case on the MacBook: Claude's `rkeychat wait` and the other CLI commands
   depend on that daemon, and the window is just a view on it.
2. **None is running: the app boots it in-process** (`bootDaemon` in `src/daemon.js`, the same
   function `rkeychat start` uses). This is what the packaged app does. Quit stops it.
3. **The in-process boot fails on a native module** (`better-sqlite3`, pearcore's database, is built
   for one Node ABI at a time). The app then runs `node bin/rkeychat.js start` as a child and attaches
   to that. Quit stops the child. Neither way of running the app should land here any more: this is the
   net under them.

The test build (`npm start`) stops whatever is on the port first, so it is always case 2, on this
source, with the database module the start compiled for the global Electron (`.start/sqlite`). The
packaged app is self-contained because `scripts/build-app.sh` rebuilds `better-sqlite3` for Electron
while packaging and for plain Node again afterwards.

Closing the window on macOS leaves rKeyChat in the dock; the dock icon reopens it. On Linux and
Windows closing the window quits.

## What the frame adds

- **Microphone** for dictation and debug notes without a browser's prompt: the permission handler
  allows `media` for our own origin only, and macOS is asked once through `askForMediaAccess`
  (`NSMicrophoneUsageDescription` is in the app's Info.plist via `build.mac.extendInfo`).
- **Links** (`https://…`, sharelinks shown as URLs) open in the system browser, never in a second
  rKeyChat window.
- **One instance**: a second launch focuses the window.

## Debugging it while you use it

Settings → Debug mode → the mic button in the title bar. Talk and keep using the app; press again
and the note lands in `~/.rkeychat/debug-notes/notes/<id>/` and is announced to the
`rkeychat-debug:<device>` pearcore space, whose link is shown in Settings and by
`rkeychat notes`. See [debug-notes-module.md](debug-notes-module.md) for what a note holds and how
the same thing goes into any other app.

## Packaging

**The official build is `npm run ship`** (since 2026-11-25: bump, signed build, installed into /Applications as the one rKeyChat, relaunched; since 2026-12-01 only on Guy's word "ship", on committed work, never to look at a change) and `npm run release -- --notes "…"`, on his word "release" (signed records beside the installers in `~/Anjou/_deliveries/rkeychat-desktop/`, the folder registered in the update channel's Space). Every other rKeyChat then offers "Update to <version>" and swaps itself. The whole flow, the routes and the way back: `docs/updates.md`. What follows is the packaging underneath it.

`npm run dist:mac` (scripts/build-app.sh): signed by Peardrive LLC and notarized (`_publishing/mac/SIGNING.md`).
`build.directories.app` is `"."`: the repo has an `app/` folder (the shell) with its own package.json, which
electron-builder would otherwise take for a two-package layout's application root (lesson
`shell-folder-taken-for-the-app-root`). `app/dist/**` ships, since the daemon serves it at `/app/`. Linux
(AppImage + deb) is built on Linux by `.github/workflows/linux.yml` (push a `v*` tag, or run it from the Actions
tab once it is on the default branch); the artifacts are on the run's page.

## Not yet

- A tray/menu-bar presence. The dock is enough for now.
- Windows builds.
