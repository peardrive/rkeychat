# In-app updates

Guy, 2026-11-25: "one main .dmg app in my Applications folder which we can continue to sign and update, so that I have
one location with one main way to launch it and I won't have twenty old builds and outdated versions lying around."
And the updater "should be available in PearKit as a main module that we want everywhere."

## The shape

- **The module is PearKit's.** `pearkit/updates` holds the release record (the shape every installer's `.release.json`
  has, `~/Anjou/_deliveries/AGENTS.md` §3) with `signRelease` / `verifyRelease` over the record's canonical JSON, and
  `UpdateChannel`: which releases are for this computer, which is newest, how far behind this copy is, the download
  and the hand-over to the swap. `pearkit/electron`'s `installUpdate` does the swap; `UpdatesPanel` and `UpdateNotice`
  are the block in Settings and the notice in the sidebar. PearDrive's updater is where it all came from; every app
  now runs the same code.
- **The channel** is a pearcore Space that mirrors `~/Anjou/_deliveries/rkeychat-desktop/`, carried by Guy's Mac.
  Its link and the two keys whose records count are baked into `src/release-channel.js`; Settings › Updates ›
  Advanced shows them. The Space carries the installers and, beside each, its signed record; a record from any other
  key is dropped, however it is worded. A machine that already has the deliveries folder (an agent box, through
  PearDrive) can read the folder directly instead: `POST /api/updates/channel { folder }`.
- **The key that signs** is a key of its own (see "The release key" below). The Mac that carries the files does not
  sign them, and no device, account or project key of the app does.
- **On a device**: the daemon joins the channel Space at start (`src/updates.js`), fetches every `*.release.json`
  it lists (they are tiny), verifies each with rkey's ed25519 and hands the publisher's to the channel. When a
  newer version for this platform is there, the sidebar shows **Update to X** and Settings › Updates says
  "rKeyChat X is ready". One press fetches that installer through the Space, checks it against the record's size
  and sha256, and hands the path to the desktop app.
- **The swap** (`electron/main.js` → `installUpdate`): the new build is asked to load its native modules first
  (better-sqlite3, sodium-native) and refused if it cannot; a detached helper waits for the app to quit, moves the
  running bundle to `~/.rkeychat/updates/previous.noindex/` (never beside the app: Spotlight lists any `.app` it
  finds), puts the new one in `/Applications/rKeyChat.app`, and opens it. A Developer ID-signed build is left exactly
  as it came. On Linux the AppImage replaces `$APPIMAGE`.
- **The way back**: when the new build's daemon does not start, the app says so and offers "Go back to the previous
  version" (the swap in reverse; the failed build is set aside under `failed.noindex/`, and that version is written to
  `~/.rkeychat/updates/failed-start.json` so the copy gone back to does not offer it again).
- **A test build** (`npm start`) and `rkeychat start` have nothing to swap: Install says where the file is. The test build's process is in the global Electron or in the "rKeyChat Beta" launcher, and an update installed "into the bundle this process is in" would replace that; so the window asks `electron/updater.js`, which answers with a place only for the shipped app (never for `Electron.app`, a run marked from source, or a bundle holding `Contents/Resources/test-build.json`).
- **A phone** has no desktop build: the module is a stub there, and Settings shows no Updates block.

## Routes

`GET /api/updates` (the channel's state, also pushed as `updates` events), `GET /api/updates/release?id=`,
`POST /api/updates/check`, `/download { id? }`, `/install { id? }`, `/channel { link, publisher } | { folder } |
{ reset: true }`; on the Mac the releases go out from, `POST /api/updates/publish { folder? }` (the channel's Space
found, the folder's installers and records registered) and `POST /api/updates/space` (the Space alone, made when
there is none: the step before the first ship under a new channel). `POST /api/updates/record { record }` signs with
this device's key: for a channel of one's own, which only copies told that key accept. No route signs a release of
rKeyChat.
`GET /api/state` carries `device.version`: the running version, build counter, commit and where the copy runs from.

## Shipping

```
npm run ship                               bump PATCH + build counter, build (signed, notarized), install into /Applications, relaunch
npm run ship -- --build-only               bump + build only (the installers land in _deliveries/rkeychat-desktop/)
npm run release -- --notes "what changed"  sign a record beside every installer of this version, register the folder in the Space, run the deliveries check
git push origin v<version>                 the Linux build on GitHub Actions (.github/workflows/linux.yml); download its artifacts into the folder, then release again
```

A ship is Guy's word for one version, and a release is his word again (`~/Anjou/_publishing/start-and-ship.md`); a
change is tried with the test build, `npm start`, never with a ship. `scripts/ship-app.sh` refuses work that is not
committed (a file git does not know counts), so every shipped version is a commit, and ends by keeping one build
(`tidy-disk`). It writes `src/build.json` (the build counter and commit the running copy reports; git-ignored),
stops any daemon running from a source tree on the device's port before opening the new app (an installed app
attaches to a daemon already on the port and would show the old code with the new icon), leaves nothing beside the
app in /Applications, and records the install in `~/.anjou/versions.json` under `rkeychat-desktop`.
`scripts/release.mjs` signs with the release key, read by its path, and needs the running rKeyChat on this Mac only
to carry the files: the channel's Space is in its database.

## The release key (2026-12-12)

Guy: "a new global key of its own for rkeychat releases kept away from all of the internal app accounts and keys. i
think its fair to make a backup key as well."

Until 2026-12-11 the one key whose records every copy took was the MacBook's device key, in the MacBook's config.
A test wrote over that config and the channel ended: no copy out could be offered an update by any means
(lesson `the-key-that-signs-releases-lived-in-one-config`). Now:

| What | Where | Who holds it |
|---|---|---|
| the release key, private half | `~/Anjou/_keys/rkeychat-release.pem` | Guy, in the company keys folder with the other signing keys |
| the backup key, private half | made as `~/Anjou/_keys/rkeychat-release-backup.pem`, then moved off this Mac | Guy, somewhere that is not this Mac |
| both public halves, and the channel's link | `src/release-channel.js` | every copy (this repo is public: public halves only) |
| the channel that ended | `RETIRED` in the same file | kept so a copy that remembered it drops it, and so its key signs nothing |

- **A copy takes a record signed by either key**, and by no other (`Updates.accepts()`, `verify`). A person who
  named a key of their own in Settings takes that key's records instead. With no key there is no release: never
  "any key".
- **The running app never reads the release key.** `scripts/release.mjs` opens the file at the moment of a release,
  refuses a key the copies do not accept, and refuses when the Space on this Mac is not the one the version names.
- **The tool**: `node scripts/release-key.mjs make` (the key; refuses to write over one), `make --backup`,
  `channel` (asks the running rKeyChat for the channel's Space and writes its link), `status`, `public`. It prints
  and stores public halves only. Making a key is Guy's act; an agent does not run `make`.
- **Losing the first key** costs nothing but a flag: `npm run release -- --key /where/the/backup/is`. The version
  after that names a new first key (`make --replace`) while the copies out still take the backup's records.
- **A default is never written into `settings.json`**: only what a person changed is remembered, so a new version's
  channel reaches a copy that had saved the old one. A saved link or key of a channel that ended is not read at all.
- **What a copy from before 2026-12-12 does**: nothing. It reads the channel that ended and takes that key only.
  Each such computer gets the first version under the new channel by hand, once.
- **Still one place** (open, on the roadmap): the channel's address is a Space owned by the device key of the Mac
  that carries it. If that device starts again as a new one, releases signed by the release key are still good, but
  the copies out look at the old address. The folder channel (`{ folder }`, the PearDrive-held deliveries folder)
  has no such address and is verified by the same two keys.

## Verified (2026-11-25)

- pearkit: 17 tests on the record and the channel (signing, a stranger's record dropped, pending and versions,
  download progress, a refused build, the swap helper run against a throwaway bundle and the way back).
- rKeyChat: `test/updates.test.js` (records signed by the device and verified with rkey, a deliveries folder as the
  channel, an installer whose bytes are not the record's refused, the hand-over to the desktop app), 90 daemon tests;
  the shell's store test and two GUI tests (the block, the release window, one press to restart; up to date).
