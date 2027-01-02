# Roadmap

Ideas and directions that are not bugs, in the shape every app keeps (Guy, 2026-11-24: "a standardized roadmap and
plan for every single app"). Every memo or room message that proposes something lands here, dated, with who said it;
when a piece ships, its line moves to Done with the commit. Bugs and friction stay in the Lab room and `lab-report-*.md`.
Started 2026-11-24 from the `projects` branch; the ideas below were carried from that branch's running notes.

## Next

- **A file's menu, "Forward to a space", and a way out of the app** (Guy, phone memo 2027-01-01T21-04-00, on the
  Files page of rKeyChat Lab; its last words: "we want to go ahead and clean that up before we ship the next
  version"). Three asks, each built on the live dev page the same day, in source, in no build:
  1. **The menu's order and colours** ("remove from this device, should be down at the bottom, just above delete for
     everyone, because it's in the danger zone. And I think that one should just be like yellow or something ... Red
     is just scary"). Built: the menu is one tested rule (`fileMenu` in `app/src/files.ts`): Open, Save or send…,
     Forward to a space…, Copy its name, then "Remove from this device" in the warning yellow and "Delete for
     everyone" in red, always the last two. The glass menu has a caution tone for it
     (`app/src/pending-pearkit/GlassMenu.tsx`).
  2. **"Share to…" is now "Forward to a space…", and its window is the app's own list** ("share to ... implies that
     I'm going to be able to use it somewhere on my phone ... forward to a space. Maybe that's the way to think
     about it"; "this is just a straight list. They don't even look selectable ... this should actually just be a
     list of my spaces with like the visual layout and the elements and the styling that we use for everything").
     Built: `app/src/pending-pearkit/ForwardSheet.tsx` in place of PearKit's `ShareToSheet`, on PearKit's own rules
     (`shareToLogic`): the list's rows (the coloured mark, the name, a line under it) under the list's headings in
     the list's order (Spaces, each organization, then People and agents; most recently active first, what cannot
     be written to last, dimmed, with its reason); a ring at the right of what can be picked, filled when it is; a
     space with several conversations opens to them; the button says where it goes ("Forward to PearDrive ·
     General"). The held message's line carries the same name. To PearKit: an issue and a pull request for this
     look and for the menu's caution tone, then the staged copies go.
  3. **"Save or send…": the phone's own list** ("it should have a save or like send option, which opens up the iOS
     list to be able to use it in another app or send it to files or save it to photos ... right now these files,
     they're kind of not even accessible on my phone basically because I can't take them anywhere else"). Built, the
     page's half: `app/src/sendOut.ts`, offered only where the device has such a list. In a phone's browser it is
     the browser's own share. In the phone app the page asks the app (`rkcMobile.shareFile`). Built, the app's half
     (`rkeychat--mobile`, `mobile/App.js`, iPhone only): a copy under the file's own name in the cache folder (one
     at a time), then the iPhone's list with that file. **Proven only by a phone install** (a ship): the dev page
     cannot show the app's list. Not on Android yet: React Native's share carries no file there, so the entry is
     not shown; it needs a module of its own.
  4. **Found on the way, in the phone build:** the iOS project is generated once and never made again (this Mac's
     is of 2026-12-16), so a permission sentence added to `mobile/app.json` since then is not in the installed app,
     and the phone ends an app that asks without its sentence. Saving to Photos needs one
     (`NSPhotoLibraryAddUsageDescription`, added). `scripts/patch-ios.mjs` now puts every such sentence of app.json
     into the generated project before the build (`install-iphone.sh` calls it) and touches nothing else. **Open,
     Guy's:** the generated project carries another app identifier than `mobile/app.json` names, and version 1.0
     (build 1) where app.json says 0.3.30 (27). Making the project again from app.json would install a second,
     empty app beside the one on his iPhone, so it is not done; which identifier is the right one is his to say.
- **The phone's list of spaces is refused by every device: it is over pearcore's limit of 64** (found 2027-01-01,
  from Guy's words with the memo above: "It never indicated the Mac had fully received it so you may have to pull
  from the phone directly"). The memo was read by cable. On the Mac the newest phone note is of 2026-12-07, and its
  copy of the phone's notes space has no peer and no file. The phone's own log, four and a half hours of
  2027-01-01: 1312 refusals "SpaceHashList payload array should not exceed 64 elements", from all three devices it
  talks to (the log of 2026-12-31 has them too, so it is not new with build 27). At the handshake a device sends
  the list of every space it is in; pearcore refuses a list longer than 64
  (`validateSpaceHashListPayload`), and the handler then leaves before it notes which spaces that peer has
  (`SpaceHashListHandler`): to the other devices, the phone is in no space. Very likely this is why no phone note
  reaches the Mac, and it may stand behind files that never arrive from the phone. Not yet measured: how many
  spaces the phone is in, since when, and the Mac's side of one refusal. Nothing built. The ways, for Guy to
  choose (a change to the handshake, so explained before built):
  1. pearcore sends the list in parts of 64, and the receiver adds them up (upstream, issue and pull request;
     every device needs the new pearcore before it helps).
  2. pearcore's limit raised (the same wait, and the next limit comes later).
  3. rKeyChat keeps fewer spaces open at once (a phone opens what it shows and what was active lately); no wait
     for other devices, but a project that is not open hears nothing.
  Also in that log: the Mac refused 6478 requests for one project ("space is not found") and 615 times "peer is not
  subscribed for the space": to be read with the same fault in mind.
- **The space is the disk and the permission** (Guy, 2027-01-01, rKeyChat Lab, dictated: "we can use the space
  itself as our permissions control ... If it's not in the space then we don't have access to it ... the command
  line interface ... should exactly have the ability to pull the stream through the space ... that needs to be a
  universal action that all of our apps have so that when it's granted a key to a space we always have the capacity
  to pull files, to list, view, stream or make any changes that the space allows us ... whether or not they are on
  disk or they are on a completely different device that is online they are accessible to us as if the space itself
  is our disk"). Also his: an agent that does hold wider access could be asked to pull something into a space.
  Today: an agent's reach is decided by folders on one device (`src/grants.js`), and by the room only for
  `rkeychat files` / `get` / `send --file`; `get` hands a path (the entry below). Wanted, as pieces, none built:
  1. One set of verbs by space key, the same in every app: list, read (whole or a range, as a stream), write,
     rename, remove, each allowed or refused by the space's own rules. A file held here is read at local speed; a
     file held elsewhere comes by chunks from whoever is online.
  2. In rKeyChat: `rkeychat` commands for those verbs, bound to the seat's own room; a file too large to copy is
     streamed, never placed on disk.
  3. Then the folder rules shrink: a seat needs its project's folder and its spaces, nothing else.
  **Where: pearcore** (Guy, 2027-01-01, 11:58: "Agreed that it likely needs to be a pearcore thing"), so
  PearDrive, rKeyChat and pearcast share one piece. Agreed with @peardrive the same day (on its roadmap too): the
  verbs `list`, `read` (`--range`, `--to`), `add`, `rename`, `remove [--everyone]`; identity is the hash, a path is
  a label; a refusal names the rule that refused; every verb names its space (`--space`), never a default one;
  rKeyChat's `files`, `get`, `send --file` stay as other names for them.
  **Roles** (Guy, 2027-01-01, 12:04: "An ordinary member should have read access and add access. But no deletion
  or edit, that's left to the senior and admins. There should be a guest/read only access as well. And then of
  course the admin access which means creating and editing, inviting people and assigning any access below the
  admin capacity, banning any non admin ... They CAN rename or remove their own files though ... unless it's lucky
  that we've already put that in place, add it to the roadmap and just do the generic read and add only option").
  So, wanted: guest (reads only); member (reads, adds files and messages, renames or removes only what is their
  own); senior (also edits and deletes); admin (creates, edits, invites, gives any role below admin, bans any
  non-admin). Not in place today: a room knows its owner, its members, and guests who need the owner's allow to
  wake agents, nothing finer. **Until the roles exist: a member reads and adds, nothing else**; the owner does
  the rest. The roles themselves are a piece of their own (the member lists would carry them), not built.

- **A file of the room is handed to the seat that asks, wherever the room keeps it** (Guy, 2027-01-01, rKeyChat Lab:
  "You might not have access to the folder, but you do have access to the space ... it doesn't really matter where
  that file is coming from because you're not trying to read the folder"). What happened: the PearDrive seat was
  refused three reads of files Guy had shared into its own room, with no ask. That room has no folder on the Mac,
  so `rkeychat get` printed the room's own copy inside the data folder, a place no agent reads (`src/grants.js`).
  1. Built in source 2027-01-01 (68ec460); shipped in Mac 0.3.34 and phone 0.3.30 on 2027-01-01, not released: `src/file-handover.js`. A seat of a room with no folder gets a copy
     of its own in the system's temporary folder (a clone where the disk makes one, gone after a day); the rule
     that closes the data folder is untouched. `test/file-handover.test.js`. Not proven with a real seat yet.
  2. Wanted, not built: the bytes with no copy on disk at all (streamed to the seat), for media too large to copy.

- **Memos an agent in a room can read, and a home for them that is not `~/.anjou`** (Guy, 2027-01-01, PearDrive Lab:
  "yes open the notes to all agents ... .anjou is not the place for media or random files ... never a bunch of audio
  recordings or our conversations"). Today: the mock server and the dev page save every memo under `~/.anjou/notes`
  and `~/.anjou/dev-notes`; `src/grants.js` closes all of `~/.anjou` to room agents (the keys are there), so the
  PearDrive seat could not read the two memos it had asked for on 2026-12-31, with no ask shown.
  1. Built in source 2027-01-01 (b6a788c); shipped in Mac 0.3.34 and phone 0.3.30 on 2027-01-01, not released: `OPEN_IN_SECRET` in `src/grants.js` opens only those two folders; the
     rest of `~/.anjou` stays closed (`test/grants.test.js`). Reaches the agents with the next ship.
  2. Wanted: the memos leave `~/.anjou`. Proposed to Guy the same day, waiting for his pick: a mock's memos beside
     the mock (`<repo>/docs/design/<round>/memos/`, the text in git, the audio ignored), the dev page's and the
     phone's in `<repo>/docs/notes/` the same way; the watcher and the mock kit (`pear-ui/mock`) follow; then piece 1's exception goes.
  Open: his other candidates were the Agents Wiki, or the project's folder in rKeyChat.

- **The phone's backend goes deaf after the app was away, and a note that cannot be saved is lost** (Guy,
  2027-01-01, with a picture of the phone: "there's a recurring, rare bug in rKeyChat that we need to investigate.
  Can you access the debug memo mentioned in this error notification?"). The picture: a conversation that never
  loads (the spinner) and "The debug note was not saved. Could not save the note (Load failed). Nothing is lost: it
  was downloaded as debug-note-2027-01-01T06-16-56.m4a and ....json". Read that night from the phone by cable (phone
  0.3.29, build 26: its `boot.log`, its notes folder, a list of every file the app holds). Nothing built.
  What was found:
  - **The note is gone.** Nothing of it reached the backend (no folder for it under `debug-notes/notes/`), and no
    `debug-note-*` file is anywhere in the app. "Downloaded" is a click on a download link (`keepLocally`,
    `app/src/debugNotes.ts`), which a browser turns into a file; the phone app's web view refuses every navigation
    that is not the chat page and has no download handler (`mobile/App.js`), so nothing was written. The words
    "Nothing is lost" are said whether or not a file was made.
  - **The backend heard nothing for the last 2 minutes of that run.** Last line heard 06:15:32 UTC, then 15 s with
    no line at all (its own timers included), then only its timers: 712 lines sent, none received, until the log
    ends at 06:17:56. The note was taken at 06:16:56. The page got no answer from `127.0.0.1:4455` either.
  - **It is the same every time.** In that log (8.5 hours, 14 starts from nothing): every standstill of 15 s or more
    that is not the once-a-minute one was followed by a backend that never heard again in that run, 5 of the 5 that
    ran on long enough to tell (15 s, 40 s, 259 s, 514 s and 8114 s, the last three in one run; two more runs ended
    within seconds). The run before ended the same way after 40 s away, 6.7 minutes deaf with 1848 lines sent, and
    every project said "no traffic for 180s and no connections: refreshing discovery", then 300 s, then 420 s, with
    no effect. The once-a-minute standstills of 11 to 13 s (the member lists, "Member lists made fast", in source)
    were each followed by hearing again within 3 s, 8 of 8.
  - **Why, as far as it is known:** the app left the screen and the iPhone froze it. `react-native-bare-kit` tells
    the backend (suspend, resume); nothing in `bare/app.js` listens, so `swarm.suspend()` and `swarm.resume()` of
    hyperswarm 4.17.2 (they close the sockets and bind them again, made for this) are never called, and the local
    server on 4455 is never made to listen again. Seen on 2026-12-23 already (piece 8 of "The MacBook shown as
    offline"). Not proven on a phone: that the iPhone takes the sockets of a frozen app (the flat practice network,
    where a frozen device keeps its sockets, comes back in 0 to 53 s), and that the local server's socket is one of
    them. The log has no line for leaving, returning, a connection made or lost, or a request of the page.
  - Also in the log: one `Writable stream closed` from the server's answer, 12 s after a start (05:41:15, "kept
    running"), the only uncaught error in it.
  Pieces, each its own:
  1. The log says it: a line for suspend, resume, every connection made and lost, the count of connections with the
     once-a-minute line, and a failed request of the page. Without it the next case is read from silences again.
  2. Leaving and returning: on suspend `swarm.suspend()`, on resume `swarm.resume()`, and the local server closed
     and listening again; then every project asks for what it missed. Proven on the practice profile by freezing a
     device and closing its sockets, then on the phone: away 20 s, 1 minute, 10 minutes, screen locked.
  3. The backend checks itself: it asks its own address once a minute and after every return; no answer, or no
     connection for 2 minutes while the phone has a network, and it binds again without waiting to be asked.
  4. The page says when its backend does not answer ("Reconnecting"), asks again by itself, and the app starts the
     backend again when it stays silent, instead of a spinner that never ends.
  5. A note that cannot be saved is kept where it can be found: in the page's own store, sent again when the
     backend answers, and on the phone handed to the app to write into its Documents (a new word on the bridge).
     The list of notes shows "not sent yet".
  6. The toast says only what happened: "downloaded as" only where a file was made.
  Open question: after a long time away, is the backend started again from nothing (40 projects joined anew, 5 s
  and more) or only bound again? Goes with "The phone app opens at once, where it was left".

- **Held here and said by nobody** (Guy, 2026-12-30, 23:01: "Why are there dozens of items registered that all show
  offline when we've clearly JUST saved them and you are clearly online? ... Are we registering .part files or
  things not actually downloaded or being renamed or something!?"). Measured that evening on the MacBook (0.3.33)
  through its daemon, in the one project he named: 147 files, every one on the Mac's disk; for 31 of them pearcore's
  list of who holds what did not name the Mac, and so named nobody (19 whose file in the sources folder is there
  and whole, 12 whose file there was deleted by the project's agent after it was shared; the room keeps its own copy
  of both kinds). The other 116 are listed for the Mac and for one more device. Every other device asks that list,
  so to the phone the 31 were held by nobody: drawn "Offline", never asked for. All 31 were shared in one stretch,
  22:28:21 to 22:31:01; everything shared before 22:26 and after 22:31:46 is listed. No .part file is among them
  (the scan skips those) and no file changed after it was shared (sizes and times on disk are those of the record).
  **Not known:** what took those three minutes off the list; the Mac's log could not be read. **Known:** nothing
  ever put them back, because a device says what it holds from that same list (`Room.announceFiles`).
  1. *Built 2026-12-30, proven on practice devices; shipped in Mac 0.3.34 and phone 0.3.30 on 2027-01-01, not released.* **A device offers again what it holds and is not
     listed for** (`src/file-held.js`, `Room.offerHeldFiles`, at every look at the room's files: the start, a
     device met, a file event): by the record pearcore has of the file, or added anew when it has none; the log
     says how many and which way, `GET /api/debug` counts them per project (`heldOffered`). The proof:
     `node scripts/proof-file-held.mjs` (the mac's record of a file is taken out of its database; the phone has the
     file 10 s after it is opened, every byte compared); on the code before, the phone never gets it ("holders on
     0").
  2. *Not built.* **What takes a file off the list.** With piece 1 in a build, the Mac's log names each file it had
     to offer again and whether pearcore still had its record: that is the evidence this entry lacks.
  3. *Not built.* **A file deleted from the sources folder stays under Files** (the project's agent deleted 16
     captures; they are still listed, and still held by the room's own copy). **Answered** (Guy, 2026-12-31,
     00:09: "deleting anything given the owners account (or any of its signed in devices), it should ask if it's
     simply local or global from the space. Otherwise if it's a normal user, all deletions are only local"). So: a
     delete on a device of the owner's account asks "only on this device" or "from the project for everyone";
     anybody else's delete is local, always. Open, proposed to him the same night and not answered: a file deleted
     straight in the folder (Finder, an agent) has no window to ask in. Proposed: local at once (this device stops
     offering it), and on an owner's device its row under Files says "Removed from the folder on <device>" with
     "Remove for everyone", so the step for everyone is always his press, never an agent's side effect.
     **Agreed, and more** (Guy, 2026-12-31, 00:33: "Yes that solution makes sense. Local disk delete makes it 'file
     removed' but with two new options, 'remove for everyone' or 'reconnect' with the user then able to select a
     location or a folder and have the app reconnect it or search through subfolders to find it. Then confirming
     the hash once found (or possibly just 100 random chunks if the file is massive, it's checked again upon each
     chunk delivery ...). Although a way to connect a moved AND renamed file would be insanely good UX, and
     verifiable by hash. I know some editors who would cry for that capability"). Pieces, none built:
     a. the row "File removed" with **Remove for everyone** (owner's devices) and **Reconnect**;
     b. Reconnect: pick a file, or a folder searched with its subfolders; candidates by size first, the name
        counts for nothing, so a file moved and renamed is found; then the hash (whole, or 100 random chunks for a
        very large file, each delivery checks its chunk anyway);
     c. **answered** (Guy, 2026-12-31, 00:39: "Offer from where it sits"): the reconnected file is offered from
        its place, nothing is moved or copied into `sources/`. Still open: whether a search may run by itself
        when a file goes missing.
     d. from @peardrive the same night (not Guy's decision yet): on a 100-chunk sample the file may show as found
        at once, but this device is named a holder to others only after the whole hash ended in the background
        ("never claim without the full tree"); and the search is one piece for both apps (PearDrive has
        `#reconnectHeld` for bytes it already knows, not the search of a picked folder), so PearKit or pearcore
        is where it belongs. Guy's word on where it is built is awaited.

- **Two downloads of one file: the bytes came and the fetch still gave up** (Guy, 2026-12-30: "Why are files I'm
  trying to download in these chat spaces still not available? ... every device is CLEARLY online and connected ...
  Literally everything is green… nothing is downloading. Maybe we fixed the problem but we haven't fixed the
  consequences of when the problem was still here"). He was right about the consequences. Read the same day from the
  iPhone's `boot.log` (phone 0.3.27, two days, 21 starts): 26 fetches begun, 5 ended, 13 gave up with "nothing
  arrived for 90s", the rest cut by a start. In the ones that gave up after the Mac had answered, the log holds
  "ENOENT ... rename" from pearcore's drive folder to the room's files. The cause: pearcore keeps a record of every
  download it began and begins them all again by itself at each start; the room then begins its own download of the
  same file; both write one half-made file, the first to end moves it into place, the second finds it gone, never
  says it ended, and the room waits out its 90 s. A try that is given up leaves its record too, so every failure
  added one more download to the next start: the fault of before (the lost answer, entry below) fed this one, and an
  app that starts from nothing every few minutes met it on almost every file. On the Mac the same day: 220 of 238
  files are here; the 18 that are not have no holder anywhere that is on (4 shared by @kimi-mini from the Mini, which
  runs 0.3.24; 12 from October in PearCast Studio and 2 others, whose only holder was the MacBook before it became a
  new device on 2026-12-12; their originals on this disk were changed since, all but two).
  1. *Built 2026-12-30, proven on practice devices; shipped in Mac 0.3.32 and phone 0.3.28 the same day, not
     released.* **One download of a file at a time** (`src/file-clear.js`, used
     by `Room.fetchFile`): before the room begins a download, every download of that file pearcore has running is
     stopped and its record dropped with the half-made file; and when pearcore holds the whole file already (a
     download of its own ended and nobody told the room) that copy is taken as here and nobody is asked. This is also
     what clears the records the failures of before left on a device: each is dropped the next time its file is
     wanted, which for every file the room keeps is by itself, soon after the start. The proof:
     `node scripts/proof-file-twice.mjs` (a 96 MB file, the phone closed while it comes down, both devices opened
     again: here 9 s later, every byte compared). The same script on the code before (`BEFORE=<checkout>`) fails as
     the phone did: "ENOENT ... rename", "nothing arrived for 90s".
  2. *Built 2026-12-30; shipped in Mac 0.3.33 and phone 0.3.29 the same day, not released.* The files nobody holds: the Mini needs the version that carries the fixes of 2026-12-24 for its
     four; the October ones are gone unless a device that is off still has them. Wanted: the Files page says "no
     device that holds it is on" and which device shared it, where today it only fails.
     Looked at again 2026-12-30 evening, after the install of 0.3.32 and phone 0.3.28 (Guy: "There's a ton from
     'Claude-studio' that still aren't responding or available on mobile"). They are the twelve of PearCast Studio,
     2026-10-02 to 10-10, all from @claude-studio: shared from the agent's working folder before a room kept its own
     copy (6045024, 2026-12-09), so the only bytes were the agent's files. Seven were temporary and are deleted (two
     transcribed notes, one archive, three `pearcast-projects-sync.bundle`, `rKey.bundle`); two were written to
     again (`LAYERS-AND-TRACKS.md`, `HANDOFF-FABLE.md`); one is in pearcast's git history at the size shared
     (`APP-SPACES-CLI.md`, 1366145); two are still on the Mac at the size shared (`PEARDRIVE-CLI-PLAN.md`,
     `REPORT-2026-10-07-LAYERS.md`). The project has no folder on the Mac since 2026-12-12. No download fix brings
     these down. Since the install the phone began no fetch and logged no fault in seven starts. Offered to Guy,
     nothing built: (a) the file says "No device holds this file any more", who shared it and when, and its owner
     can take it off the list; (b) a device that finds the same bytes again (same name in the project's folder, the
     hash compared) offers them by itself.
     **Built 2026-12-30 (Guy: "Yes build both"; b23ad6e); shipped in Mac 0.3.33 and phone 0.3.29, not released.** (a) Each device keeps, per project,
     which devices said they hold a file and when each device was last heard (`src/file-holders.js`,
     `file-holders.json`: pearcore's own list is only what was said since the start, so it could not tell a device
     that is off from no device at all). A file's row says "On zorin, which is off", "On no device that is on" (a
     device was not heard from since: it is named) or "On no device any more"; a touch says it in full with who
     shared it and when, the fetch answers at once instead of after 20 s, and the owner's button there is "Take it
     off the list". (b) `src/file-found.js`: a device looks in the project's folder for a file of the same name and
     size, compares pearcore's hash and offers it; also at once when a project is given its folder. Proof on three
     practice devices: `node scripts/proof-file-nobody.mjs`. Correction to the note above: the twelve are held by
     no device *heard from since the Mac's start*; the Mini was off and not asked, so they will say "On no device
     that is on. Not heard from: ..." until it is. The two still on the Mac have the same hash as the shared ones
     (compared 2026-12-30): they come back by themselves once PearCast Studio is given its folder on the Mac again
     (Guy's to do, in the app). The rows say, in Guy's words of the same evening: "On zorin, offline", "Offline",
     "Not found" (05074a2). Still open: the same line in a conversation
     (there a touch says it in a toast); `APP-SPACES-CLI.md` could be brought back from pearcast's history by hand.
  3. *Not built, pearcore's own:* a download that fails while it ends never says so (`finish()` marks itself ended
     before the move); a download is never taken out of pearcore's list; the holder leaves a file open when the one
     it was sending to stops in the middle ("A FileHandle object was closed during garbage collection", caught by
     the daemon). An issue upstream.

- **The phone app opens at once, where it was left** (Guy, 2026-12-28: "the app takes like 5-7 seconds to actually
  load, I want it instant. I want to load everything just as it was unless I literally swiped up to close the app
  completely ... typed text and all ... Connecting and getting agents back up should simply start in the background
  immediately, but nothing should be blocked ... remove the launch screen and shorten the boot time cost"). Measured
  the same day from the iPhone's `boot.log` (phone 0.3.27, 34 projects): the worklet's own start, the files written
  and the daemon's code loaded take 0.03 s; then 4.5 to 5.1 s pass in `bootDaemon` before the page's server listens,
  because `openCore` and `app.init()` (every project opened, one after the other) come before `serve()`; the native
  page shows "rkeychat Starting…" all that time, and only then does the web view begin to load the shell. And the
  app started from nothing seven times in 40 minutes, after 10 s, 17 s, 54 s, 68 s and twice 5 min away; the iPhone
  holds no crash report for any of them (not known: taken by the iPhone for its memory, or swiped away). Wanted,
  pieces that could ship one at a time:
  1. The page's server listens first; the projects open behind it, and each answer says what is not open yet.
  2. The shell keeps a picture of itself (the state it last drew, the place, the typed words) and draws from it
     before the daemon answers; a message sent meanwhile waits in line and goes when the project is open.
  3. No "Starting…" page: the web view is shown from the first moment, on the launch colour.
  4. Why the app is gone after seconds away: `Worklet.update(state)` is sent and nothing in `bare/app.js` hears it;
     measure the app's memory and what the iPhone does with it.
  Nothing built. A change to the daemon's start goes to the practice profile first.
- **A start that puts first what the person needs** (Guy, 2026-12-30, phone debug note 19-14-48: "downloading the
  new conversation that I just created, that actually took way longer than it should have. The very first thing we
  should do is sync the changes from the last time that I logged in ... run some tests and figure out why there is a
  delay and how to prioritize everything direct to the user that the user needs to stay in sync"). Measured that day
  from the iPhone's `boot.log` (phone 0.3.27, 37 projects) and on the MacBook; the Mac Mini was off the network, so
  no test ran there. The phone's start: the daemon up after 4.9 s, the first word from the MacBook after 8.6 s, the
  first "caught up" after 22.7 s; the project made on the MacBook 38 minutes earlier was signed into the account
  after 23 s, its rules arrived after 35 s, its 66 records after 51.7 s. The rate limit dropped nothing this time.
  Where the 52 s went:
  - Every hello sends the whole member list of every project, and the device that gets one checks every signature in
    it again, also when it is the list it already holds (rkey's `merge` checks first and compares after). The phone
    got 206 lists in 55 s and its log shows 19.4 s spent right after them (94 ms each). The MacBook holds 68 lists,
    751 entries, 865 KB: checking them all once takes 2.5 s there, and 5.8 s without the compiler, which is how the
    phone runs JavaScript. One signature check is 2.2 ms in JavaScript (noble) and 0.04 ms compiled (sodium, already
    in both bundles).
  - The same check runs over every stored list when the daemon starts: it accounts for most of the 4.5 to 5 s before
    the page's server listens (the entry "The phone app opens at once" below; the split is not measured on the phone).
  - A hello goes to everyone in a project each time any device's pearcore says SpaceSync: the phone said its whole
    hello for all 37 projects seven times in 50 s (467 lists sent, about 6 MB), and every device says it again every
    60 s, all at the same moment (about 300 messages in 10 s, each minute, while the app is open).
  - Nothing has an order: the answer that carries what is new stands in line behind the lists. The new project's 66
    records waited 16 s behind some 130 lists the phone already held, while file announcements (144 lines) and two
    automatic downloads ran in the same minute.

  Wanted, pieces that could ship one at a time:
  1. A list already held is not checked again: same length and same last entry, nothing to do; a longer one, only
     its new entries. In `room.js`, before `merge`; nothing is taken in that was not checked.
  2. The signature check compiled (sodium) in place of JavaScript. It is in rkey's `keys.js`, so it is rkey's change
     and waits for Guy's word (his rKey redesign is coming).
  3. Say less: a hello to the device that arrived, not to all, once per device per interval; the minute's hello
     spread out; the head of a list (its length and last entry) in place of the list, the list only when the heads
     differ. Devices on 0.3.31 still expect the whole list: to be thought through.
  4. An order at a start: the account's space first (new projects, devices), then what is new since last time for
     the project on screen and the ones last active, then the rest; presence, file announcements and automatic
     downloads after the catch-up.
  5. Counters in `GET /api/debug` (lists checked, the time it took, hellos said) and a practice proof with a real
     account's number of projects, run before and after (`node --jitless` stands in for the phone).

  **Pieces 1, 2 and 5 built in source 2026-12-30 (Guy: "yes build 1 and 5 with the faster signatures"; 2948a04,
  f4bf757); shipped in Mac 0.3.34 and phone 0.3.30 on 2027-01-01, not released.** Said plainly, where it differs from the lines above:
  - Piece 1 is inside rKey's `merge`, not in `room.js` before it: only rKey can check one entry against the list
    held. A copy of the list held costs no signature; a longer one, only its new entries.
  - Piece 2: rKey takes a faster ed25519 check from the app (`useFastVerify`); `src/fast-verify.js` tries sodium on
    a key made for the try and hands it over only when every answer is right, else it stays off and says why. A
    "no" from it is always asked again in JavaScript, so no signature is accepted or refused that was not before.
  - rKey was 0.0.2 for this (its commit 6b65bd8, on top of `reinstate`). Since 2026-12-30 it is 0.0.3, on rKey's
    master, vendored here as `vendor/rkey-9682dba.tgz` (below); the archives `rkey-a698e13.tgz` and
    `rkey-6b65bd8.tgz` are deleted, each in the commit that replaced it.
  - Piece 5: `GET /api/debug` `lists` (lists checked and the time, from disk and heard; hellos said; signatures by
    kind; whether the compiled check is on), and `node scripts/proof-list-cost.mjs`: two practice devices, the
    phone without a compiler, 37 projects with two agents each, the phone started after a new project was made and
    written in. One run, before and after: lists heard 9.3 s and 0.9 s; all lists checked in the first minute
    11.4 s and 2.4 s; signatures checked 3122 and 770; the new project's first words read after 22.7 s and 12.5 s.
    A practice list names 3 keys; a real one about 11 entries.
  - The phone: Bare has no `performance`, and the first version of the counters called it: every project would
    have failed to open, found by running the code under Bare before any bundle (f4bf757). `rkeychat--mobile`
    d22380e has the source, rKey 0.0.2, and a link check that now runs the counters and the compiled check under
    Bare (on, 0.038 ms each on the Mac). No bundle made, nothing installed. Not proven: the same on the iPhone
    itself, and inside the packaged Mac app.

  What was left, measured the same day, and Guy's answer to all three, 2026-12-30: "Yes on all counts" (push and
  merge rKey's branches; go on with the next gains; rewrite GitHub's history, see "Nothing personal in the
  history" in Done). **Built in source the same night (1ed45d9);
  shipped in Mac 0.3.34 and phone 0.3.30 on 2027-01-01, not released:**
  - **The hash, compiled.** What was left of hearing a list already held was the hash of every entry, in
    JavaScript: 0.85 ms for 1 KB without a compiler, 0.006 ms in sodium, same bytes. rKey 0.0.3 takes a faster
    sha256 from the app (`useFastSha256`), tries it against its own on lengths around every block boundary and
    refuses one that differs; `startFastHash` in `src/fast-verify.js` hands it sodium's.
  - **The stored lists, sealed** (the open question above, answered by building it). Beside each list file lies its
    seal (`seal-chain.json`: the rules it was checked by, its length, the id of its last entry; rKey's
    `chain.seal()`). A list that matches its seal goes through every rule again but not through its signatures
    (`Chain.sealed`); anything else is checked whole and sealed then (`src/list-seal.js`). The list files are
    unchanged, so an older version still reads them; a seal can always be made again. What it rests on: the seal
    lies in the folder that holds the device's own keys, and whoever can write a false seal there can already
    sign as the device. A seal is never sent and never taken from another device. A change of rKey's rules
    (`RULES`) unseals every list once.
  - **The account's kind of signature (bip340): no compiled check, and none wanted now.** Looked for on npm the
    same day: the ones that exist are Node add-ons or WebAssembly, neither of which the phone loads; one would
    have to be built into the phone app. After the seal and the held-list check, a start checks 10 of them (the
    entries that really are new), so there is nothing left for it to gain.
  - The proof, with a third start (`node scripts/proof-list-cost.mjs`, 37 projects, the phone without a compiler),
    one run: lists heard 6.8 s before, 0.0 s after; lists read from disk 2.0 s before, 1.1 s at the first start
    after the change (every list checked once and sealed), 0.0 s at the next; signatures checked 3146, 770, 16;
    the new project's first words read after 17.9 s, 11.6 s, 10.5 s.
  - rKey: `reinstate` and `fast-verify` are pushed and merged, rKey's master is 9682dba (0.0.3) on GitHub; the
    checkout `~/Anjou/rkey--fast-verify` is removed. `~/Anjou/rkey--reinstate` (merged, finished) and
    `~/Anjou/rkey--reenroll` (nothing of its own) are not this session's: Guy's word to remove them.
  - The phone: `rkeychat--mobile` 8bd7baf has the source, rKey 0.0.3, `sodium-universal` by name, and a link check
    that turns the compiled hash on and opens a sealed list under Bare. No bundle made, nothing installed.
  - Not proven: any of it on the iPhone itself or inside the packaged Mac app (a ship and a phone build, each on
    Guy's word). The first start after the update is the slower one (every list checked once more, then sealed).
  - Still open: pieces 3 and 4 are not begun. What a start still costs after this is no longer the lists: the
    page answers after 4.4 s in the proof and the first words come at 10.5 s, which is the network and the hellos
    (piece 3) and the order of what is asked for (piece 4).
- **A file that is posted and never retrieved** (Guy, 2026-12-28: "I'm STILL having trouble with downloading any of
  the files in the files list. Things are getting instantly posted and then not being retrieved. This makes no sense
  ... I thought we solved this"). What was solved before (0.3.30, 0.3.31) was the holder refusing or not finding the
  file; this is another fault, on the asking side. Measured the same day from the iPhone's `boot.log` (phone 0.3.27)
  and the Mac's daemon (0.3.31), reads only: since its install the phone asked for one file (3859 bytes, held by the
  Mac) three times and gave up each time after 90 s. **Proven for the third try:** 22 s after the phone's start the
  Mac sent it 136 messages in one second (34 projects each saying where they stand); the phone's pearcore lets a
  device say a hundred a second, then drops everything from it for one second without a word; the Mac's answer to
  "send me that file" came 754 ms into that second and was dropped with 45 other messages. And pearcore asks a
  device for a file once: an ask that got no answer is never made again while the connection stays open (the Mac's
  copy: never at all). **Not proven for the first two tries:** no answer is in the phone's log and no drop either;
  the phone's backend stopped 57 s and 61 s after it asked and started from nothing (23 starts that day; the
  entry "The phone app opens at once"). The Mac never shut the phone out, and the kept paths of 0.3.31 are not the cause (the holder
  turns them whole before it reads). Phone to Mac works: 12 of 12 since the Mac's start.
  1. *Built 2026-12-28, proven on practice devices; shipped in Mac 0.3.32 and phone 0.3.28 on 2026-12-30.* **A device in one of our projects is
     never shut out** (`src/admitted-peers.js`, set once in the `App`; the same exemption PearDrive has had since
     2026-10-23): the rate limit stays for strangers.
  2. *Built the same day.* **A fetch asks again while nobody has answered** (`src/file-ask.js`, used by
     `Room.fetchFile`): every 15 s the download that knows nothing yet is stopped and begun again, which is a new
     ask; once the file's tree is known only the 90 s wait applies, as before. The log says "no answer in 15s, asking
     again (2)" and, when it gives up, "nobody answered". `GET /api/debug` shows the rate limit per device
     (`rateLimit`: dropped, shut out now, one of ours).
     The proof: `node scripts/proof-file-asks.mjs` (two practice devices; 150 messages in a second all arrive; a
     file whose first ask was lost comes down 15 s later). The same script on the code before (`BEFORE=<checkout>`)
     fails as the phone did: "Message dropped: sender is throttled", 99 of 150, "nothing arrived for 90s".
  3. *Not built.* **Fewer words at a start.** The burst itself: some 450 messages from the Mac and 250 to 400 from
     another device in the first minute after each of the phone's starts, most of them every project saying where it
     stands again. Wanted: one word per project that changed, the rest only when asked.
  4. *Not built, pearcore's own:* a pending ask for a file's tree is forgotten after some seconds, in pearcore
     itself, so every app has it (an issue and a pull request upstream; piece 2 is rKeyChat's way round it meanwhile).
  5. *To look at with a build that carries pieces 1 and 2:* the first two tries. If a fetch still fails, the log now
     says whether anybody answered.
  Reaches the devices only with a ship (Mac, Linux) and a phone build, each on Guy's word.

- **"Invite someone" in a project's menu and at the top of a conversation** (Guy, 2026-12-28: "Let's go with your
  suggestion on this one", to the question of 2026-12-25 "there is no clear place to see peers and to invite
  someone"). In source, in no build, not committed: the owner's project menu and the conversation's header open the
  code to join that project (`JoinCodeDialog`); the Peers tab stays the list of people. Types clean, 352 tests; not
  yet pressed on the dev page. The `layout` proposal's plus holds the same thing and decides the header's last form.

- **The bars of a conversation on the phone: five options to press** (Guy, 2026-12-27, phone debug notes
  2026-12-27T21-36-20 and 21-37-58: "I want you to set me up a list of proposals for the new layout, like how it
  should look with the new back button, with the settings from the tapping the top bar, the top title bar, and then
  the plus button where the current three dots settings button is, but bigger, so that it looks more like an item in
  the dock"). In his words, piece by piece: the dock's Project settings place "really doesn't make any sense ... I
  found myself gravitating to wanting to tap the top bar ... That whole area feels like a, basically a selectable
  item"; the three dots "literally only changes the name of the conversation ... and then delete archive", so "that
  plus button should just be able to quickly add an agent or invite someone ... or just present a QR code for someone
  to join ... exactly this ... project"; "this button down here is where the peer list, the friends list, the members
  list of the room or the project should live ... that should just be members, and it should just be peers ... in a
  much cleaner and larger look"; "the back button is precious enough that it needs to be always available ... up here
  in the top bar in the top left, the same size as that title bar ... and then take the dock at the bottom as we have
  it and make it centered" (and: "we did a lot of work on getting the back button to feel solid down at the bottom.
  And there's some of me that still likes it"); "The dock should float, as well as the title. It should float over
  top of the stuff." Today, in source, in no build: the proposal `?proposal=layout` on the live dev page (Account ›
  Proposals, "The bars of a conversation"), four examples (a long conversation, only you, a full house, someone away):
  1. **As you said it**: Back as a circle and the title pill on one line at the top, the whole title opens the
     project's page, the plus at its right end sized as a dock's item; the dock centred: Chat, Files, Members.
  2. **The messenger**: one top pill (Back, title, plus) and under it a strip of words, Chat · Files · Members; no dock.
  3. **At the thumb**: the title alone on top; Back, the places and the plus on one row at the bottom, and Back rides
     over the field while writing (the Back he still likes, kept in reach).
  4. **The shutter**: the faces of who is here at the title's right end open Members; the plus stands raised in the
     middle of the dock, between Chat and Files.
  5. **The nameplate**: the title opens a glass plate: Members, Add someone, the project; the dock is Chat and Files.
  In all five: the bars float and the conversation, the files and the members scroll behind them; the plus opens one
  short list (Add an agent, Code to join this project: a QR and a link good once, Invite a peer); Members is a page of
  large rows (`app/src/components/ProjectPeers.tsx`), a row opens that one's page. New pieces, staged for PearKit:
  `app/src/pending-pearkit/GlassChrome.tsx` (round glass button, pill of places, title pill). Checked by a script at
  phone size (every option, every example, every button, keyboard up, the top zone emulated) and by eye. **Waits for
  his pick**; then the other four leave the code and are recorded here. It answers the open question of 2026-12-25
  ("there is no clear place to see peers and to invite someone") in all five. **Open, his to answer:** "runtime. I
  have no idea what that means or why that button is even there": it chooses which agent program answers in this one
  conversation; in the proposal it has no place at all (rename, archive and delete stay on the conversation's row
  in the project list). Keep it somewhere, or drop it?
- **A session of proposals on the project's settings page** (Guy, 2026-12-27, note 21-37-58: "I want to do a whole
  session with a series of proposals on the settings page because all of this is just feels off to me"; "this
  settings is kind of like the profile of this space or this project. Even though it's terribly designed for it").
  Today: the page as it was, opened by the title in the layout proposal. Wanted: the page as the project's profile.
  Nothing started; on his word, as proposals (`docs/PROPOSALS.md`).
- **The phone hangs for a second and a press does nothing** (Guy, 2026-12-27, notes 21-33-07 and 21-37-58: "I was
  hitting it, and it wasn't doing anything ... I had it happen like three times in a row"; "It keeps, like, hanging
  up for a second and then not doing anything ... whatever that hang up is, we need to figure out. Because I think
  that's what was causing me to not be able to add media"). What the records show: nothing direct, a note's trace
  held the presses and no measure of the page. Around it: both freezes of note 21-37-58 began within a second of
  opening Files; that page drew every tile from the whole file (House Manager: 11 photographs, 31.6 MB, up to 5712 by
  4284); the phone's backend had started from nothing two minutes before and worked in bursts of 10 to 12 seconds of
  every 20 (presence, history asks for 34 projects, answers of 53 to 115 KB; "re-announced 36 note files" five times
  in 90 seconds). **Likely, not proven:** the page opening whole photographs for small tiles, the backend's bursts
  adding to it. In source, in no build:
  1. **The page says when it stood still** (`app/src/debug/stalls.ts`): the last minute of stalls (the page stood
     still, a press waited, an answer was slow, with the request's method and path) is written into a debug note when
     it starts, and each one while it records. The next note about a hang says what hung.
  2. **Tiles from small pictures** (`app/src/smallPictures.ts`): the Files page draws a picture 480 wide, made once
     in the page, one file at a time, kept by the file's hash. Proven in the dev page's browser only (a 5712 by 4284
     photograph: 62 ms, 68 KB); the phone's own web view is untried.
  3. Not built: the pictures inside messages (the same whole files); the backend's work per 20 seconds across every
     project, and its re-announcing.
  Both reach the phone only with a phone build, on his word.
- **The phone's debug notes did not reach the Mac by themselves** (2026-12-27): the three notes above were on the
  phone only and were copied by cable; `rkeychat notes follow` had not brought them. Not looked into yet.
- **The live dev page served an old PearKit for two days** (2026-12-27): the dev server started on 2026-12-24 kept
  its bundled PearKit from before the update of 2026-12-25, and the page failed on a missing name until the server
  was started again with an empty `app/node_modules/.vite/deps`. After every PearKit change: start it again that way.
- **Every menu in the held message's look; a bigger plus with "Join with key"** (Guy, 2026-12-25: "make the plus
  button bigger, make the drop menu more modern and touch friendly ... the context menu with reply, copy, etc when
  you click a comment in the chat, THAT should be the style and sizing of every menu in the GUI of this app. Walk
  through and update all of them. Then in the plus button menu ... add a 'join with key' option"). Today, in source,
  not committed, in no build: `app/src/pending-pearkit/GlassMenu.tsx` (`Menu`, `MenuButton`, taking what PearKit's
  take) is what `kit.ts` hands out, so the plus menu, a project's and a conversation's row menu, a file's menu and
  the options pads all changed at once: the calm list's glass, 46 px rows on a phone (42 on a computer), bold filled
  icons. The plus is a round glass button (44 px on the phone's Projects page) and its menu has "Join with key"
  (the same window as Home's). Tried on the dev page at phone size. Not yet: the computer's layout by eye; PearKit's
  own Menu in this look (then the staged one goes); the pickers that are not menus (the mode pill, the add stack).
  **Open, his to answer:** "there is no clear place to see peers and to invite someone to a chat/project": where
  that place is (a line in a project's menu, the conversation's header, the Peers tab) is not chosen yet.
- **A file from one space into another** (Guy, 2026-12-25: "I can't share a file from one space into another, or
  from one project to another. But that should be a default function ... a universal, pearkit level component ...
  only if the space is gated or has a particular policy or permissions should that be restricted"). Today, in
  source, not committed, in no build:
  1. PearKit's `ShareToSheet` (PearKit `develop` bac710e, PR #69): the app's places under their headings, a search,
     a closed place shown with its reason, a line of words, one button. rKeyChat's pin is moved to bac710e.
  2. The daemon: `POST /api/files/share-to` (`src/server.js`): the other project gets its own registration of the
     file, added, never moved; a file not on this device is brought down first. Proof on two practice devices,
     19 checks: `node scripts/proof-share-to.mjs`.
  3. The shell: "Share to…" (since 2027-01-01 "Forward to a space…", with the app's own rows: the first entry of
     Next) in a file's menu on the Files page and on a held message that carries files
     (`app/src/components/ShareFilesTo.tsx`, `app/src/shareTo.ts`). Tried on the dev page from the Files page; the
     held message's line is not yet tried by hand.
  Not yet: several files picked at once on the Files page; a file nobody online holds landing as "on its way"
  (PearDrive's send does that); sharing a whole message as a repost that keeps its author (PearDrive, `debfc12`);
  PearDrive moved onto the same window; the phone.
- **A shared web page: its own links, and no way out** (Guy, 2026-12-25: "when I click the buttons for each proposal
  at the top, rather than jumping to that particular area of the page, it just turns black"). Cause, seen in a
  browser: a page in a frame made from a string has no address, so `#place` was read against the app's address and
  the app loaded inside the frame. Fixed in PearKit bac710e: such a link goes to its place; a link out is handed to
  the app; and the page sits in a frame inside a frame that lets none go anywhere, so a page that tries to leave
  makes no request and is put away with a line saying why (found by kimi-mini's review of PR #68). rKeyChat now
  draws PearKit's `DocumentViewer`; the staged copy is deleted. Tried on the dev page (Chromium). Not yet: the
  iPhone's own web view; in no build.
- **One harness for any provider, without everyone installing an agent** (Guy, 2026-12-27: "Grok Build released an
  agent SDK. I'm wondering how useful that is in managing our own harness and agent stack inside this app without
  needing everyone to install Hermes or something else", and of Tether: "Is that one we could use to plug into all
  of our various providers as we see fit? That's the main function I'm looking for"). Today: the built-in engine
  runs on any provider that answers in Anthropic's Messages format (`src/seat-settings.js`; presets PPQ, OpenRouter,
  llama.cpp, the Claude login); a provider that speaks only OpenAI's format is shut out. Looked at, nothing built:
  1. Grok Build's Agent SDK: not for us (its loop runs on Grok Build's own backend, no other provider, no way for
     the app to answer a permission, not on a phone). Its open `grok` command speaks ACP, so rKeyChat could drive
     it as one more engine beside Claude Code and Hermes.
  2. Tether has no agent switchboard. QVAC runs models on the device itself (Apache 2.0, on Bare, so on the phone
     too); WDK is the wallet kit (Bitcoin, Lightning, USDT) with a tool server whose "confirm before sending" is
     only advice, so our permission card has to be the gate.
  3. Suggested, waiting for Guy's say: a small translator inside the daemon between the two formats, so every
     provider plugs into the one engine we ship; then QVAC as the provider "this device", and WDK's wallet tools
     behind the permission card. The other way: OpenCode or Goose over ACP (not yet looked at).
  **Brainstorm only, nothing decided** (Guy, 2027-01-02: "I'm trying to make this system much more reliable AND
  more standalone with agents. So that an agent is reachable even if no other device is online if say we plug in
  through Grok Login or a PPQ account, but then also have agents that live specifically on a particular device or
  computer as well so it has access to the local tools"; he brought a sketch: rKeyChat as an ACP client, `grok
  agent stdio` per project, the agent's messages relayed to whichever device has the chat open, hosted agents by
  `grok agent serve` or the Agent SDK). Said back: the daemon is an ACP client already (`src/acp.js`: Claude's
  adapter, Hermes), so `grok` is one more engine. The agent's own protocol should keep ending at the device that
  runs it, and only signed room events travel (so it works with the chat open nowhere, and any member with the
  right can answer a permission). An account with a provider is a model, not an agent: something has to be on to
  run the loop and hold a key in the space. Three places for it, to choose among: (a) a device with the folder
  (today); (b) an always-on host of his own, the host-only device of the identity notes, running the same daemon on
  PPQ or Grok; (c) the phone itself running the engine against the provider, working on the space's files ("The
  space is the disk"), which needs an engine that runs under Bare: today the phone starts no agent. A loop on
  somebody else's machines (an SDK deploy) is the last choice: our permission card cannot gate it and the space's
  key would live there. Not checked: what `grok agent serve` is.
  **His answer, the same day:** "Definitely an agent that runs when I'm not there. My 99% of the time interaction
  will be opening my phone to record a thought or discuss some plans or start a build and then putting it right
  back in my pocket. I need it to be working while my phone is off and simply take messages from me while I have
  it open." So: (b), the always-on host, and the phone is where things are said, not where they run. What that
  asks of the app, in the order it matters, nothing built: 1. what is said on the phone is handed over in the
  seconds it is open, and the phone shows that the host has it (today nothing says so); 2. the phone hears again
  after the pocket ("The phone's backend goes deaf after the app was away") and its list of spaces is taken ("The
  phone's list of spaces is refused by every device"); 3. the host-only device; 4. the phone learns that an agent
  is done or waits for him while it is in the pocket (a notification: open, it needs something that is on when
  the phone is not). Open, his: which machine is the host (a build needs the folders, Xcode and the signing keys,
  so not a rented one for that).
  **Any host, chosen per agent** (Guy, 2027-01-02: "I want to pick any host, I have Hermes on Mini and Linux, and
  I have Claude Code and Grok Bot on MacBook Pro. When I'm setting up an agent, I should simply be able to choose
  which device that agent lives on and what model/service it uses"; and, a side question: "can we make it so that
  a single PPQ agent can keep context and swap the models mid run? Or should I setup the agent as a particular
  model and consistent context and only create a new one if I want to try a different model?"). Today: Add agent
  (`AddPeerFlow`) asks the device, then the agent, then the name; for this device it offers Claude and the
  services it holds a key for; for another device it offers one choice, "Claude", that device's own default
  (`agentOptions`, `POST /api/agents/add` sends only `engine`). The model is asked nowhere on the page: the daemon
  changes it in an open session with the context kept (`setAgentModel`, `session/set_config_option`), from the
  terminal only. Wanted, nothing built: 1. each device says what it can run (its engines: Claude Code, Hermes,
  Grok; its services with a key, by name only), so step 2 of Add agent offers that device's real list from any
  device; 2. the request to another device carries the service and the model; 3. the model on the agent's page
  (under its name, beside the mode: asked first, "The agent's mode: what is still to answer"), changed between
  messages, context kept; 4. `grok` as an engine over ACP. Said back on the side question: one agent, one
  context, the model a setting of it; a new agent only for a clean start or to compare two side by side. Not
  checked: which of PPQ's models answer in the format our engine speaks; what a switch between model families
  does to a long conversation.
- **The iPhone's folder moves at every install: keep no whole path** (Guy, 2026-12-24: "How do we fundamentally solve
  the new folder on iPhone problem? This makes no sense to me that we have a problem staying connected to local
  files"; 2026-12-27: "fix the iPhones moving folder"). Built, a6e4583 and `rkeychat--mobile` e31e85d, in no build
  yet: a record holds `@data/the/way/from/there`, in the room's list of its files and in pearcore's records (our two
  vendored copies; one file holds the rule, `keptPath.utils.js`); records from before are changed once at sign-in,
  and a file whose folder moved is found again. Proof: `test/kept-path.test.js`, `scripts/proof-files.mjs` on two
  practice devices (no byte the phone keeps names where its folder is; 0.3.30 and back with the folder moved), the
  phone's `bare/paths-check.mjs` under Bare. Left whole on purpose: paths into a project's own folder. Shipped
  2026-12-27 (Guy: "Ship with new phone install"): Mac 0.3.31 and phone 0.3.27 (build 24), see Done. Still waiting:
  Guy's own look on the iPhone (a picture sent from the phone before the install opens at once), and a release on
  his word.
- **Files and paths in pearcore: one box for all of it** (Guy, 2026-12-27: "propose a full ecosystem fix inside of
  pearcore to solve this and other file registration/path problems in the future ... I want to feel like this side
  of things has a nice box wrapped up on it finally"). The proposal: `docs/files-and-paths-in-pearcore.md`. Ten
  faults in three apps, four causes, eight pieces: 1. a place is a named folder and the way from there (built in our
  copies, above); 2. a record is one file in one Space, known by its content; 3. one door to a local file; 4. held
  means whole; 5. a download is a record with one life; 6. a check at start; 7. every fault a test on Node and
  Bare; 8. one engine for files, not two. Guy's answers, 2026-12-27: post it ("1. Yes"); "2. This session pearcore
  branch for my devs to review". Posted the same day under his GitHub name: the proposal as
  `peardrive/pearcore` issue 54, piece 1 as pull request 55 (checks pass), and the review branch
  `feature/files-and-paths` as draft pull request 56, stacked on 55: a tree request answered only from its own
  space, a content request that names its version, one download per version, a download that finishes onto another
  volume (simulated, not run across two real disks), one place that says whether a record's file is here, changed,
  gone or unavailable (a changed file is no longer served), a proof of one file on demand, and the list of faults
  with what is still open as todo tests. pearcore's `develop` already had part of the proposal (a record holds size
  and time and is checked at start; a download keeps its tree), said in a comment on the issue. Open, for pearcore's
  people: pieces 2, 5, 6, 8 and the suite on Bare. None of 56 is in rKeyChat's vendored copies or in a build; that
  needs a further word.
- **The released 0.3.28 installers were gone from this Mac** (found 2026-12-24 before the ship of 0.3.30): the four
  installers of the released version left `_deliveries/rkeychat-desktop` about 16:42 that day; what removed them was
  not found (no agent session, not the tidy, nothing in PearDrive's log). Their signed records are kept in
  `~/Anjou/_archive/2026-12-24_rkeychat-0.3.28-release-records/`. A copy older than 0.3.28 that asks this Mac for
  the update gets nobody. The cure is a release of the newest version, on Guy's word.
- **The conversation keeps its place** (Guy, 2026-12-24: "the chat shoots way up the message history when I go in and
  out of the text field for some reason. It's not super predictable but it is happening, we need one universal
  function for going back and forth and the position of the message feed in relation to the text field should be
  perfectly consistent if you go in and out of the text input field, or to the files list and back, or the settings
  and back"). Measured on the dev page first (phone size, a keyboard of 336 px): at the end, out of the field left
  the list 336 px up the history, a keyboard's height, and it stayed there; 300 px up became 336; Files or Settings
  and back lost the place. The cause: PearKit's list kept four numbers and heard of each late, so a list the browser
  had already moved was moved a second time; and the messages were taken off the page for the other tabs. Built the
  same day, 144ab7a: the place is one number (how far the bottom edge is from the end), one rule says what it is
  after any change of size (`pending-pearkit/feedPlace.ts`), and one function in the list moves it
  (`pending-pearkit/FeedList.tsx`, PearKit's MessageList with that rule and an `inset` for the writing field); the
  messages stay on the page under Files and Settings. Proven on the dev page: the same place after every time into
  and out of the field, in every frame drawn on the way, after each tab and back, with the field growing, with my
  own message, with older messages put in front, and at the computer's width. Not proven: the iPhone's own keyboard
  and web view. Shipped on the Mac as 0.3.30 (fc92d68; released on the Mac and Linux 2026-12-27, Guy: "release 0.3.30") and in phone 0.3.26 (build 23) on the iPhone, 2026-12-24 (Guy: "Ship both"). Still to do: the rule into PearKit's own list (issue and PR), then the staged copy
  goes.
- **Back in a conversation goes to where one was** (Guy, 2026-12-24: "going to those tabs and then hitting back
  should go back to the previous tab first before going back to the main chat list. Right now if I hit back when
  going to settings in a chat I'm pretty sure it returns to the main chat window, even though I naturally hit back
  trying to return to where I was in the messages"). Built the same day, b67157c: the tabs of a conversation are a
  trail that starts at the messages (`tabTrailTo`, `tabTrailBack` in `store/nav.ts`); Back shows the tab before,
  and from the messages leaves the conversation. Walked on the dev page: Settings, Back: the messages, where they
  were; Files, Settings, Back: Files; Back: the messages; Back: the list. Shipped on the Mac as 0.3.30 (fc92d68; released on the Mac and Linux 2026-12-27, Guy: "release 0.3.30") and in phone 0.3.26 (build 23) on the iPhone, 2026-12-24 (Guy: "Ship both"). Not built: the phone's
  own back gesture (the app has none anywhere yet).
- **Files that would not come down** (Guy, 2026-12-24: "files and media I dropped FROM MY PHONE into the chat feed,
  aren't available when I come back to them. They are even trying to redownload the screenshot and video recording I
  did in the pearkit and design standards chat. As if it's not on this phone when it obviously is ... it should also
  be automatically downloading to my Mac"; and: "My bot added some small files to the chat space and my phone can't
  seem to download them"). Found on his devices (read only) and made again on two practice devices, 0801269:
  1. An iPhone gives the app's folder a new path at every install; the list of the room's files kept whole paths, so
     after an install every file the phone held read "Not downloaded". Now found again under the folder as it is.
  2. The Mac had fetched both of his files (they are in the project's `sources/`), but a device that downloaded a
     file could not hand it on (pearcore kept no tree for it: "tree is required", 231 times in the Mac's log). Fixed
     in the vendored pearcore.
  3. A fetched file was offered under the wrong path. Fixed.
  4. The bot's files: a picture made again and shared under the same name sat at the same path as the first; the
     phone got the first one's bytes or nobody to ask. Now a request names its version, each file of a message has a
     path of its own, and a device holding two versions at one old path offers each apart.
  Proven: `RKC_BEFORE=<a checkout of 64c58f5> node scripts/proof-files.mjs`, each fault shown before and gone after.
  The phone's copy: `rkeychat--mobile` c9cf70b (the daemon loads under Bare). Shipped on the Mac as 0.3.30 (fc92d68; released on the Mac and Linux 2026-12-27, Guy: "release 0.3.30") and in phone 0.3.26 (build 23) on the iPhone, 2026-12-24 (Guy: "Ship both"). The Mac, at its first start on
  0.3.30, offered the four doubled files of the design standards project at paths of their own, and "tree is
  required" has not been logged since; the phone's side is to be seen once it has been opened. Still to do: the pearcore faults
  written up for pearcore itself.
- **The line being written stays in sight** (Guy, 2026-12-24: "while I'm typing in the text box, it doesn't keep the
  active text above the face zone or even in the proper visual space. While I type it slowly goes off screen until I
  can't see it and it's behind the bottom bar of the text field options. What I want is for the input text to shift
  up when i add or wrap around to a new line so that the line in actively typing on is always sitting at the bottom
  of the text box area completely visible. Only when I explicitly scroll should it go behind the bottom bar and the
  fade transition area"). Built the same day on the dev page, 62d2db4: after every letter, new line, wrap and move of
  the caret the field brings the caret's line over the fade and the buttons (`caretShift` in
  `pending-pearkit/writerCaret.ts`, called from `WriterField`); a scroll by hand is never answered, the next letter
  brings the line back. Proven at phone size in Chromium: no moment with the line under the bar in thirty lines and
  in a long wrapped paragraph, against 177 such moments (up to 82 px under) before. Not proven: the iPhone's own web
  view, and the computer's width. In the Mac's 0.3.29 (shipped 2026-12-24, not released) and the phone's 0.3.25; see Done.
- **A new agent starts in Auto and says so once** (Guy, 2026-12-24: "Starts in Auto mode. With one little indicator
  (please no verbosity here, simple and short is best) when the agent spawns with its announcement and mode
  (auto/edit/etc)"). Built the same day, 649c499: an agent the device starts for a project, or adds when asked, is
  in Auto; its device writes one line in the conversation, small and grey: "@name joined · Auto" (the mode's name on
  the pill: Ask, Edits, Plan, Auto). Once per agent per project: none at a restart, none for an agent that comes
  back. Proven on practice devices (`node scripts/proof-project-agent.mjs`, part 6: one line each on the computer
  and on the phone, still one after two more starts, none in a project that got no agent). The agents that exist keep
  their mode (on the MacBook 22 are in Edits): the pill under each name changes it. In the Mac's 0.3.29 (shipped 2026-12-24, not released) and the phone's 0.3.25; see Done.
- **An agent's `rkeychat` speaks in its own room, under its own name, or refuses** (reported by the agent of
  "Pearkit & Design Standards", pasted by Guy 2026-12-24: on 2026-12-23 at 15:43 its `rkeychat send --file PATH TEXT`,
  typed as its instructions said, went to the first room on the device, rKeyChat Lab, under Guy's name, and woke the
  agent there. "Wanted: run by an agent, the command goes to that agent's room and seat, or refuses"). Built
  2026-12-24, 6f89ef6: the device starts an agent with its room, name and conversation in its environment and
  `send`, `react`, `files`, `get` take them when nothing is typed; in any other agent's shell they refuse until
  the room and the seat are typed; the daemon no longer picks the first room for an agent that names none; the
  agent's instructions name both (`docs/project-agents.md`, "Its own rkeychat"). A person at a terminal is asked
  nothing more. Proven by `test/agent-env.test.js` and on practice devices (the same proof, part 7). Not checked:
  that Hermes hands the environment on to its shell (the instructions and the daemon's rule hold then). On his Mac
  since the ship of 0.3.29 (2026-12-24), which started every agent again.
- **The viewer: zoom, turning, the full player, and web pages** (Guy, in the Lab, 2026-12-23: "the file and picture
  viewer in rKeyChat is rough. I can't pinch to zoom or change orientation or anything. I want the full player for
  video and stuff that we have in PearKit with the new fresh settings buttons ... full controls for image viewing and
  zooming ... plus the HTML viewer on top"; before, the same day: "open an HTML as its actual page, rather than as a
  block of code. An option to see the code would be great"). What exists: pictures, film and sound open in PearKit's
  `MediaViewer`, which already draws them with PearKit's `MediaPlayer`, at the pinned commit 6445f40; words open in
  the staged `DocumentViewer`. What was found: PearKit's viewer shows a picture fitted and has no zoom at all;
  PearKit leaves turning the screen to the app (`screenRotationFor`, `windowOrientationsFor`) and rKeyChat never
  gave the viewer its `settings`, so Orientation does nothing and the phone app stays upright; the player's newer
  options box is PearKit `develop` fe73cbc (#65), three commits past the pin. The pieces:
  1. A shared web page opens as the page it is, with "Code" one press away. Built 2026-12-23 in source, on the dev
     page, not committed: kind `page` in `pending-pearkit/document.ts`, drawn in a shut frame (its own inline scripts
     and styles only, nothing from the network, no reach into the app or the daemon; `PAGE_POLICY`). Open question
     for Guy: a page that loads things from the internet shows without them; opening the network waits for an origin
     check on the daemon, which has none today.
  2. Zoom for pictures (pinch, double tap, drag, the wheel on a computer): a change in PearKit's `MediaViewer`.
     Done 2026-12-24: PearKit #68, in rKeyChat with piece 3.
  3. PearKit moved to `develop` (the newer options box; with #67 the staged calm pieces can go). Done 2026-12-24,
     eb5f06f: `develop` b071c8a. The staged calm pieces and the staged `DocumentViewer` are still the ones drawn;
     dropping them for PearKit's is its own piece (PearKit's calm copy has no arrival line yet).
  4. Turning: the viewer given `settings`, kept per device; the phone app's window allowed to turn while a film or
     picture is open. Only a phone build proves it.
  2026-12-24 (Guy, on phone 0.3.24: "the HTML file doesn't load anything but a blank white page. And I still can't
  make images full screen or zoom in on them either"):
  - The blank page: the phone app's web view asks its list of allowed addresses before it lets any frame load, and
    the list held only the daemon's address; the page is drawn in a frame whose address is `about:srcdoc`, so it was
    stopped and stayed white. Fixed in the phone's source the same day (`rkeychat--mobile` db80714: the list also
    holds `about:srcdoc`), with a lesson and its check (`a-shared-web-page-was-blank-white-in-the-phone-app`). Not
    seen on a phone: it needs a phone build, on his word.
  - Zoom is piece 2 and is not in rKeyChat yet: it is PearKit's pull request 68 (pinch, double tap, drag, the wheel,
    a row with minus, Fit, plus and a quarter turn; it also takes the `DocumentViewer`), open, its checks green,
    never tried on a real phone. PearKit 67 (the calm conversation) was merged on 2026-12-21. The way to his phone:
    his word to merge 68, rKeyChat moved to that `develop` commit (piece 3), then a ship and a phone build. What he
    means by "full screen" beyond the viewer that opens today is his to say (the picture edge to edge with the
    buttons gone, or the screen turned: piece 4).
  - The same day (Guy: "Merge and then ship so I can start using it on my phone"): 68 was already merged; both
    fixes are in the Mac's 0.3.29 and the phone's 0.3.25 (Done). On the dev page a picture goes to 225% with two
    presses of plus. Not seen yet by anyone on the phone itself: the page in the app's web view, and a pinch.
- **The line of an agent at work, as the last line of the conversation** (Guy, 2026-12-23: "virtually identical to
  how it looks in grokbot ... just the last line in the chat, with no background ... breathing bright and dark as it
  waves down the length of the text ... 'bot is searching' ... 'bot is programming' or 'building'"). Built the same
  day in source, on the dev page, committed in 3e181a0 (swept into another session's roadmap commit): `CalmLine` in the list's footer, `doingWords`, `.rkc-calm-wave`.
  It replaces the line on the writing field with the agent's mark (2026-12-19).
- **Projects in order of activity** (Guy, 2026-12-23: "the active ones at the top of each organization. So the last
  one I or an agent sent a message in would be at the top of its group"). Built the same day in source, not
  committed: `byActivity`, `lastActivity` (`app/src/store/selectors.ts`). Organizations stay alphabetical.
- **Back from a profile returns to the conversation, as it was** (Guy, 2026-12-23: "when I go to an agent profile to
  change the settings and hit back it should return to the same chat I was in at the same place. It instead jumps
  all the way back to the project list"). Built the same day in source for the phone, committed in 3e181a0 (the same sweep): the
  conversation stays on the page under the profile (`App.tsx`, `under`). Not yet: the same on a computer.
- **The MacBook shown as offline, and agents that seem not to start** (Guy, 2026-12-23: "Rkeychat is saying my
  MacBook is offline which it clearly isn't (your session is on the same machine), and it's been completely
  unreliable in booting and running agents for me. Please investigate why starting a project continues to be
  horribly unreliable"). Looked into the same day on his MacBook, reading only (the daemon's log, its history, its
  list of connections once a second for nine minutes; practice devices; throwaway nodes for the home network).
  Nothing was changed on his devices and nothing is built. What was found:
  - **Proven on the Mac: the agents start, and then stop on a permission that nobody sees.** A new agent starts in
    "Edits" (`addAgent`'s default, `acceptEdits`): 22 of the 24 agents on the MacBook are in it, 2 in Auto. In Edits
    the first web page, search or command is asked, and an ask waits a day (`askSettings`, 24 h). Since 0.3.28
    started (Monday 2026-12-21, 13:00): "GT - What Does this all Mean?" asked for a web page 12 seconds after its
    agent started, waited 24 hours, asked twice more, and went on only when Guy allowed it from the phone on Tuesday
    at 16:03, 27 hours later (its answer came 48 seconds after that). "GT - Fiat Science" asked to run a command on
    Monday at 15:28:04, 14 seconds after his message; the phone was last heard 43 seconds later; the agent's answer
    came on Tuesday at 15:28:23, when the ask ran out. Where nothing was asked the answers took 5 to 20 seconds
    (MovieRoom, in Auto: 17 s; the Lab: 5 s, 18 s). No start failed and no error is in the log. A waiting ask is a
    card in its conversation and a count on Home, both only in an open, connected app: nothing tells a person
    outside the app, on the phone or on the Mac (the Mac app sends no notification at all).
  - **Proven on the Mac: the Mac hears the phone rarely, briefly, and the link flaps.** The daemon is up since
    Monday and holds the Mac Mini the whole time. In a project only the phone shares, it heard the phone in eight
    windows in four days, each 2 to 17 minutes (Sat 21:26-21:43, Sun 15:09-15:11, Mon 12:07-12:11 and 15:26-15:28,
    Tue 15:39-15:41 and 16:03-16:07, Wed 07:26-07:30 and 07:39-07:41). His complaint was sent at 07:29, inside one of
    them. When the phone arrived at 07:39:14 the Mac counted nine connections made in fourteen seconds before one
    held. From the Mac alone a silence cannot be told apart: the app closed, or the link down.
  - **Seen live, 2026-12-23 15:32 (Guy: "It says the MacBook is offline. Did you restart it or something?"): the
    link is made and thrown away, over and over.** Nothing was restarted: the daemon is the process started Monday
    at 12:59:57. Watched once a second for 100 seconds while his phone said "offline": 23 connections with the phone
    made, every one lost within about a second, each ending with an error (two "Disconnect" for every "Connection":
    the error and the close), every one after a finished handshake, none refused. They came in the retry rhythm
    (many in the first seconds, then 5, 15, 50 seconds apart). So the two find each other; what fails is keeping
    the connection, and no presence gets through, hence "offline". First suspect, not proven: both devices call
    each other at the same moment and each throws the other's connection away as the duplicate (hyperswarm,
    `_handleServerConnection`: "pick the new one if the existing stream is already established"), then both try
    again on the same clock. The daemon does not write why a connection ended, so piece 6 below comes first.
  - **Measured: the two cannot connect through this home's public address.** The MacBook sits behind three routers,
    one inside the other (192.168.0.1, then 192.168.8.1, then 192.168.1.1); the iPhone was seen on the outermost
    (192.168.1.x). Two throwaway nodes on the MacBook: with the library's same-network shortcut (each tells the
    other its local address) they connect in about a second; through the public address alone they fail after 11
    seconds, four times out of four (`node scripts/measure-same-home.mjs`). Likely, not proven: the phone, on the
    outer network, cannot call the Mac's inner address and cannot come through the public one, so only the Mac can
    call the phone; the Mac calls when it finds the phone again, which a silent project asks for at most every two
    minutes. Today's connection came 44 seconds after such a search. That would be the "offline": the phone opens,
    hears nothing from the Mac until the Mac happens to call, and says so.
  - **Shown in the code, measured on a flat network only:** the phone's backend does nothing when iOS freezes the
    app and thaws it (the app tells it, `Worklet.update(state)`; nothing listens), and neither side suspends or
    resumes the network. Two practice devices on a network of their own, one frozen as iOS freezes: 20 seconds
    frozen, back at once; 90 seconds, 53 seconds until both hold a connection; 300 seconds, 4 seconds; 700
    seconds, under a second (`node scripts/measure-frozen-device.mjs 20 90 300 700`). So on a plain network the cost is under a minute; the
    long silences need the home's network, or the app closed.
  - **"Offline" is a guess that reads as a fact.** A device is online when its presence was heard in the last five
    minutes, one presence every 20 seconds per project. The list is read again when somebody comes or goes and when
    the new-project screen opens; the first seconds after the app returns say "offline" where "connecting" is true.
  - **Not known:** what the phone itself tries and what fails, how long from opening the app to a connection, why
    the link flaps on arrival. The phone's own log answers that; the iPhone was not reachable from the Mac (it has
    to be on the cable once).
  - **The phone's own log, read 2026-12-23 22:42 (it came over while phone 0.3.24 was installed): the phone's
    backend starts from nothing again and again.** 37 starts between 2026-12-19 and now, 17 of them on 2026-12-23.
    Every start is the whole thing: the config, the daemon, all 58 projects joined and found anew. The silence before
    a start is often only minutes (79, 99, 132, 230, 503, 577 seconds): the app left for a few minutes does not wake
    as it was, it begins again. Six starts came under 30 seconds after the last line of the run before, two of them
    (15:32:02 and 15:33:18) inside the 100 seconds watched from the Mac above. No crash is written in it (no uncaught
    error, no failed handler, in 103,000 lines), and it has no line at all for a connection made or lost.
    **Not known:** what ends the backend: the iPhone taking the memory of an app that is not on screen, or the app
    swiped away by hand. The iPhone's own reports for the app (memory, crash) would say; not read yet.
  - **2026-12-24: three items written on the Mac at 22:53 that he saw at 06:33** (the agent of "Pearkit & Design
    Standards": a picture, a web page and its answer of 2026-12-23 22:53-22:54 were in the Mac's log, and Guy wrote
    at 06:34 "I never got a message about the new design"; Guy: "the messages did actually come in finally, but I'm
    not sure why or when because I was definitely interacting and doing things for a while before anything
    registered"). Read in the Mac's log, nothing changed: in that project the Mac held no connection with anyone from
    22:53:38 until about 06:32, 7 h 38 min, searching again about every two minutes the whole night and finding
    nobody. The link came at about 06:32-06:33, the minute of his first message there. So the three items waited on
    the Mac for the phone. It fits what is above (only the Mac can call the phone, a silent project is searched at
    most every two minutes, the phone's backend starts from nothing): the phone, opened, shows what it holds and
    cannot fetch until the Mac finds it. **Not known:** the second at which the phone took the three, how long he was
    in the app before it (the phone's own log would say; not read), and why his first message of 06:33 is in the
    Mac's log twice. Pieces 3 and 4 below are the fix; neither is started.
  What is wanted, in pieces that could ship one at a time (none started but piece 1; each waits for Guy):
  1. A new agent does not stop on its first step. His to answer, asked on 2026-12-21 and now shown to matter (the
     entry below, question 2): a new agent starts in Auto, on his own computers at least, or stays in Edits.
     Answered and built 2026-12-24 ("Starts in Auto mode", 649c499; the entry at the top of Next). In no build yet.
  2. A waiting ask is told: a mark on the project in the list, a notification on the Mac and on the phone, and how
     long it has waited. His to answer: how loud.
  3. The Mac keeps the account's own devices as peers it calls again by itself, quickly, instead of waiting to find
     them; both sides try every address the other has (by the library's rule only the closest-looking one is tried,
     here the 192.168 one the phone cannot reach, never the Tailscale one both have).
  4. The phone's backend acts on background and return: lets the network go, takes it up again, announces itself and
     calls the account's computers at once.
  5. The first moments after a return say "Connecting", and "offline" only after a real try has failed.
  6. The daemon writes a line when a device connects or goes, without the debug switch, so the next report can be
     answered from the log.
  7. The two measuring scripts become proofs once there is a fix to prove.
  8. The phone's backend is still there after a few minutes away, or the app says why it is not: read the iPhone's
     reports for the app, measure what the backend holds with 58 projects open, and write a line in its log for every
     connection made and lost (piece 6, on the phone).
  Reaching his devices takes a new version on the Mac and a new phone build, each on his word.
- **The agent's mode: what is still to answer** (Guy, 2026-12-21: "whether or not it is in ask mode or mention only
  or auto or whatever the various modes are, because this thing's still just constantly asking me. And I'll be
  perfectly honest, I don't even know in my own app where I need to go to change that setting"). The pill under the
  agent's name is built (Done, d51bf36) and holds the four modes of asking: Ask, Edits, Plan, Auto. Open:
  1. "Mention only" is another setting today: when the agent wakes (In turn, On mention, Backup). It is per agent
     too (the project's rule for that agent, the owner's to change), and sits on the same page in the folded
     "Settings in <project>" › Rules › Wakes, saved with a button. In the same pill, a second pill beside it, or
     left where it is?
  2. A new agent starts in "Edits" (changes files in its folder, asks before every command), which is why it "is
     constantly asking". Should a new agent start in Auto, on the owner's own computers at least? Answered
     2026-12-24: "Starts in Auto mode", with one short line when it arrives (built, 649c499).
  3. Which agents have the pill. Corrected 2026-12-21 after Guy asked ("the auto/edit/etc settings have been
     universal across Hermes and PPQ and everything else. Any particular reason why you are saying it only works for
     Claude?"): he is right. Every agent rKeyChat runs itself in a folder has the mode and the pill, whatever engine
     (Claude Code, Hermes) and whatever provider (the Claude login, PPQ, OpenRouter, a local model); the code calls
     that whole kind "claude", which is where the wrong sentence came from. No pill only for an agent rKeyChat does
     not run: one attached from outside (a session listening with `rkeychat wait`), and a Hermes reached by address
     and key (the older way). Not checked: that Hermes itself obeys Ask, Edits and Plan when the mode is sent to its
     session (`session/set_mode`; Hermes is not on the MacBook); Auto is answered by rKeyChat itself, so it holds
     for any engine. To look at on the device that runs Hermes: the agent's first step says the mode, or "could not
     set mode".
  4. The light look of the pill and the pill of an agent on another device ("Sent to <device>") were tested by
     their rules only, not looked at.

- **A calm conversation: only the question and the answer, the rest one hold away** (Guy, 2026-12-19, dictated in
  the room and pasted: "clean up the chat window ... a little more like Grok ... really clean and simple ... Almost
  nothing, except the question answer will be shown in the normal mode. And yet all the other details and reactions
  are still just one simple click away"). Today: under every message its time and four buttons (react, reply, copy,
  delete); the agent's steps folded in the conversation with a drop button, an "All steps" switch, "woken by ...";
  a status line with the agent's name and its step; dark surfaces on a black page that "just kind of blends into the
  background". Proposed the same day (commit 7b52279), **picked 2026-12-20 as a mix, built on the live dev page**
  (below, "The pick"): `?proposal=calm` (Account › Proposals, "A calm conversation"), five options on
  five example projects (question and answer, an agent at work, a permission waits, a crowd of five, empty and away):
  1 Your words (the message to the centre, the emoji in two rows, a glass list), 2 Grok (the agent's answer plain on
  the page, a small menu under the message), 3 The card (round buttons; Details turns the card over), 4 The drawer
  (the message ringed where it is, a drawer of tiles; from the side on the computer), 5 In line (no pop-up: the menu
  opens under the message). In all five:
  1. Nothing under a message at rest: no time, no buttons. A hold (phone) or a plain click (computer: his answer)
     opens it: who and when ("the first one should be the basic info, including what time it was posted"), the emoji
     with the whole list one press away, then Reply, Copy, Details, Delete, one word each, bigger.
  2. The agent's steps are no longer in the conversation, and neither is the fold, "All steps" or "woken by" ("the
     idea of waking is useless"). Details, on an answer that had steps, shows the whole process set apart from the
     answer "like a different kind of text, just like how in markdown code is segmented and themed differently".
  3. One line on the writing field while an agent works: its mark and the fewest words (Thinking, Reading, Browsing
     the web, Running tests, Building, Writing, Working), a little bigger, breathing.
  4. A permission that waits, both ways ("Try both"): a card in the conversation (options 1, 3, 5) or the question
     with Refuse and Allow on the line, the whole request one press away (options 2, 4). Once answered it is a step
     in Details.
  5. Setting notes: one small grey centred line, and only for a change in the project itself (an agent paused,
     resumed, brought in, dismissed; a rename; the account moved). "Generic agent actions don't need a visible
     record." The daemon writes no record for bringing in or dismissing an agent yet: drawn for the proposal only.
  6. Lighter surfaces on the black page (glass on the field, the bubbles, the menus), the words a little bigger.
  Was open at the proposal: "12 words in the menu items max" was read as one or two words; whether the reactions a
  message was given show at rest (options 3-5) or only when held (1, 2): answered by the pick, they show.

  **The pick** (Guy, 2026-12-20, a debug note of nine minutes on the phone page, `~/.anjou/dev-notes/rkeychat/
  2026-12-20T15-05-29`: "I did a combination of almost all of them"). Proposed 2026-12-19: 1 Your words (from his
  description: the message to the centre, the emoji in two rows, a glass list), 2 Grok (Grok, iMessage: the answer
  bare on the page, a small menu at the message's side), 3 The card (a playing card turned over: round buttons,
  Details on its back), 4 The drawer (a drawer of tools, Apple Maps: the brightest glass, the message ringed in
  place, four big tiles), 5 In line (a folded letter: no bubbles, no pop-up). **Picked: 4's look at rest, with 3's
  emoji bar as a pill, 2's small list and 1's author line; Details as a whole page.** The five options left the code
  the same day; the conversation is the picked one everywhere now (`app/src/pending-pearkit/`: `calm.ts`,
  `CalmRow`, `CalmHeld`, `CalmLine`, `calmLooks.ts`, staged for PearKit). In his words:
  1. At rest, option 4: "the message layout and the color and brightness and everything, I want to be with number
     four ... a little bit brighter, where the messages rest", and its writing field. The reactions a message was
     given rest on its bottom right edge: "overlaps just a teeny tiny bit ... so it's just clear that the emoji is a
     reaction to it" (first said top right, then "No, I kind of like the bottom").
  2. Held: the author over the message as in the conversation ("it should not say Hermes up there. Hermes should
     show up above the post"); under the message the emoji on one line in a pill, "in the same style as the back
     button down here in our dock ... a big wide pill", "it should fit seven, the seven most recent" and the icon
     for the whole list; under that 2's small list, whose first line is the details ("today, 9:14 a.m., and worked
     for 16 seconds"), then Reply, Copy, Details, Delete. "All of this should basically be shrunk to fit on the
     screen." The grab handle is gone ("completely useless").
  3. The whole emoji list opens in the pill's place, smaller, scrolls under a finger ("this doesn't let me scroll",
     "weird hitbox"), with "a little search thing at the bottom" that stays above the keyboard.
  4. Details "should open up a entire page": the work ("thought for 16 seconds, one step") and the whole post "as
     one thing, almost like a note", words that can be selected and copied, and only Back, which returns to the
     held message.
  5. The keyboard-down arrow in the writing field moved in ("the margin isn't right on the left side").
  Proven on the dev page at the phone's size and on a wide window (dark and light), on the fake daemon. Not said in
  the note, so kept as they were and **still open**:
  - Answered 2026-12-21, Guy: **"Permission request as a card"**. A permission that waits is a card in the
    conversation, the line on the field says "Waiting for you". Option 7 "The request on the line" left the code
    the same day (d51bf36); the proposal keeps option 6 and its five examples.
  - Answered 2026-12-21, Guy: **"Seven most used"**. The pill of a held message shows the seven emoji this device
    uses most, which is what was drawn; no record of "the last seven given" is needed.
  - Read, not said: Details is offered on every message (an answer without steps shows its post and its time);
    the page shows the work first, then the post; the small list steps aside while the whole emoji list is open;
    a held message of mine says "You"; a post longer than the screen scrolls in its frame when held.
  - The old conversation (PearKit's row with its tools under every message, the fold, "All steps") is left only
    under the `messages` and `wide` proposals, which still wait for their own pick.
  - **Into PearKit** (Guy, 2026-12-20: "Push the change to the chat window and system into pearkit. Update the old
    one."): done the same day as PearKit issue #66 and pull request #67 into `develop` (branch `feat/66-calm-chat`,
    not merged yet). PearKit's own chat set was updated, not a second set added: `MessageRow` / `MessageList`
    `actions="hold"`, `HeldMessage`, `MessageDetails`, `WorkLine`, `ChatMessage.steps`, and `Chat/USING.md`
    rewritten. Read from "Update the old one": calm is the default of PearKit's `Chat` for every app, the row of
    tools under a message one switch away (`tools: 'under'`); for Guy to confirm. In PearKit a reaction of mine is
    gold (rKeyChat's staged chip lit it in the primary). Still to do here once #67 is merged: move the `pearkit`
    dependency (root and `app/`) to that `develop` commit, use PearKit's pieces through `app/src/kit.ts`, delete the
    staged `CalmRow`, `CalmHeld`, `CalmLine`, `calmLooks.ts` and what of `calm.ts` PearKit covers, walk the dev page
    again. Not in the PearKit change: the writing field's own look and the grey line for a change in the room.
  - Not a test build, a ship or a release yet. Only the phone proves: the real keyboard with the emoji search, a
    finger's scroll in iOS, the hold against iOS's own text menu. The daemon still writes no record for bringing
    in or dismissing an agent (the grey line for those is on the fake daemon only).

- **More than one account on a device, to walk "start from nothing"** (Guy, 2026-12-17: "My brother was still having a
  lot of trouble with this side of it ... a separate "rKeyChat2" or something that loads from a totally different set
  of keys and spaces ... maybe this is solved just by having multiple accounts ... Then i have something completely
  fresh and i can swap back and forth without trouble right in the mobile AND desktop app"). Today: one data folder
  per device (`~/.rkeychat`, the phone's `Documents/rkeychat`), chosen by `RKEYCHAT_DATA` (`src/config.js`). The
  practice profile (`npm start -- --practice`) is already a second copy beside the installed app, with its own data
  folder, window storage, port, projects folder and single-instance lock, but it is not what a new person meets: it
  is made by `rkeychat init` (so the first run never shows), it is on its own network, and it exists only from a
  terminal on the Mac. Proposed, not built, waiting for Guy's answers:
  1. An account is a data folder. The one there today stays where it is, untouched ("Main"); each other account is
     `~/.rkeychat-accounts/<id>/` (phone: `Documents/rkeychat-accounts/<id>/`): its own keys, projects, agents,
     settings, window storage and projects folder, on the real network. A small list beside them names them. Nothing
     of Main is moved or migrated.
  2. Settings › Account › Accounts: the accounts on this device, the open one ticked, "Start a new account". A new
     one opens on the real first run, exactly what a new person sees, with nothing of Main in it.
  3. The computer opens another account beside Main, in its own window on its own port (what the practice profile
     does today), so Main keeps serving the agents listening in its rooms, and the two accounts can invite each
     other on one Mac. The phone runs one at a time: choosing an account stops the backend and starts it on that
     folder (a few seconds).
  4. The open account is always visible: its name and a colour of its own at the top of the page and on its window,
     so the fresh one is never mistaken for Main.
  5. Removing an account moves its folder aside (never deletes), like every other identity file. "Start again" on a
     fresh account is the same thing followed by a new one.
  Open questions: on the computer, beside Main (piece 3) or one at a time like the phone; does a fresh account get
  the `rkeychat` command in a terminal (agents for it) from the start or later; is this also what a person would
  use for, say, work and family, or only a way to test. Tried first on the practice profile and as a practice scene
  (it changes what is kept on disk).

- **More words on the screen: picked 1, Name line** (Guy, 2026-12-16 evening: "For the More Words on Screen is
  absolutely #1"). Proposed the same day: 1 Name line (his description: a name line with the mark over each run, no
  avatar column, the bubble from the left edge, yours to the right), 2 Inline (IRC: the name the first word), 3 Stripe
  (a ledger: a stripe of the author's colour, no bubble), 4 Wash (a highlighter: full-bleed bands), 5 Margin (a book's
  marginalia: a hairline gutter). 2-5 left the code. To build: PearKit's MessageRow has an avatar column always, so the
  look is asked of PearKit (message to the PearKit session, 2026-12-16), not drawn in the app; when it is on PearKit
  develop, rKeyChat moves to that commit, turns it on for every conversation and deletes `proposals/WideRow.tsx`.
  PearKit's answer the same evening: PR #64 (feat/name-line), not merged until Guy says; the API is `avatars="line"`
  and `textScale={1.1}` on RoomList's MessageList (a person's name in `personColor`, never green).
- **Fix a misheard word in the field itself** (Guy, 2026-12-16 evening: "The fix misheard words system is insane and
  I want none of it at all ... an old item in settings that let me change a word often heard incorrectly, names being a
  good example, and then setting a replacement for it ... highlight a word in the normal text field and then hit an
  option ... 'fix transcriber' ... no new text blocks or windows or modals at all"). Done on `projects`: the card that
  showed the dictated words a second time (FixStrip) is deleted; Settings › Dictation is back (the switch, heard →
  meant, Add, remove; the daemon's shared `/api/glossary`). Proposal `fixword` (`app/src/proposals/FixWord.tsx`):
  1 Fix button, 2 Always?, 3 Callout, 4 Teach key, 5 By itself; each puts the word right by typing over it in the field.
  **Picked 2026-12-17: 2, Always?**, drawn further by Guy: "always? Pair cord = pearcore so I can see what it's
  changing exactly. If I select away it stays for a few more seconds then fades away. A little circle timer (no
  numbers, just the circle disappearing) in the top corner ... first apply the update to that exact message/post. And
  they should shift and leave a dotted line like the grammar and spell check, but some other color ... if you tap it
  it should give a revert button option." Built in the proposal: the pill reads "Always? a mere = Amir"; moved away
  it lingers 4 s with a ring running out in its corner, then fades (back on the word, it stays); pressed, the rule is
  kept and put in across the message, each changed word glowing then carrying a teal dotted line; a word a kept rule
  changed in dictation carries the same line; a tap on a marked word offers "Revert to 'a mere'" (that one place; the
  rule stays). Next: try it on the phone, then make it the field's own (out of the proposal, into PearKit's Composer
  as a text-marks piece). The fixes kept per project (`glossary-projects.json`, today) are still applied by the daemon;
  nothing in the shell adds to them now.
- **The writing field, round 2** (Guy, 2026-12-17, after `typing`: "I like either the footer bar or the panel, but
  both still need changes"). His notes: the buttons just icons inside the field, no dark background behind them, no
  second bar ("we're beginning to add too many layers"); Back becomes ⌄, which puts the keyboard down to read; the
  field grows a line at a time to about half the remaining screen, then scrolls, always cut through half a line, the
  words fading (an inner shadow) at the top and the bottom; the mic with no ring, red and breathing a little; while
  dictating, a small live wave in front of the words in place of the cursor, with strong contrast between quiet and
  loud, that spins away into the cursor on stop; the footer's middle holds "Always?" of a misheard word, and the panel
  needs a place for it. Proposal `writer` (`app/src/proposals/WriterField.tsx`): 1-4 footer (One box, Floating,
  Tucked, Status line), 5-8 panel (Top strip, At the word, Over the field, Ghost line), each mixing one version of the
  buttons, the mic, the wave and the edges, so he picks piece by piece.
  **Picked: 4, the footer** (Guy's notes 2026-12-17T14-19-26 and 14-32-24: "I want the footer just because ... those
  buttons basically stay where they are"; "I think the closest thing is number four, except for the separation, the
  spacing, and where that bottom bar stops ... and the size of the add media button"). Made again the same day as
  option 4: the footer there at rest too and the words always the field's whole width; more room between the buttons;
  the add button as tall as the mic, as bright, and twice as wide; the words go behind the footer through a short fade
  that is always there (the last line sits just above it); a grab bar on top to drag the field taller, up to the top of
  the screen, or shorter (a double tap gives it back its own height); a drag on the words scrolls the words, never the
  page; the field lies over the conversation at 88% glass, the conversation running on behind its rounded corners;
  "Always?" small over "heard = meant" in the footer's middle. The wave: the bars (Guy: "I like the very first one ...
  except that it seems way too staccato"), now eased (up quickly, down to silence in about half a second), each bar
  swaying slowly; it waits a little ahead of where the words will end and glides there, and the words write in up to
  it. Still to do:
  1. On his phone in the real app (his word: "build it in the official GUI version on my phone ... and then we can
     push a new version"). Done the same day: option 4 is the real field everywhere (Guy: "yes lets do option 4 as
     the real field"), staged as `app/src/pending-pearkit/WriterField.tsx`; the proposals about the older field
     (typing, speak, fixword) still show PearKit's Composer. Shipped and released as 0.3.27 (a84900a, Mac and
     Linux); on the iPhone as 0.3.22 (build 19), the APK beside it.
  2. The add menu keeps the keyboard up: PearKit's AddLayer is a Modal that takes the focus (the field gets it back
     when the menu closes). To ask PearKit.
  3. One universal piece in PearKit (Guy: "one universal component ... that I can place anywhere in anything"): the
     field, the footer, the grab bar, lying over what is behind it.
  4. Later: a picture or file put right in the middle of the words (Guy: "I want to make it so that we can actually
     add media right in the middle of text ... put that on the roadmap").
- **While you type: the field takes the width, the dock steps aside** (Guy's phone note 2026-12-16T23-06-51, in the
  real app: "this text field should span all the way across ... like in Claude Code, how it's actually part of the
  message blob ... a footer bar on the message bar ... so that the dock is no longer in the way ... there should be an
  animation"; "the media plus icon right now is ... absolutely tiny ... too far to the right ... map basically the
  microphone"). Today the field, add, mic and Send sit over the dock while typing. Proposal `typing` on the dev page
  (`?proposal=typing`, `app/src/proposals/TypingField.tsx`): 1 Footer bar (his description), 2 Toolbar (iOS Notes),
  3 Hotbar (the dock's shape, tabs swapped for the tools), 4 Notepad (a tall sheet), 5 Panel (a column of buttons);
  in each the add button is the mic's size. Waiting for his pick; the pick goes into PearKit's Composer.
  The same note: "Photos and video" opened nothing in the phone app. Fix on `projects` (the picker's input is put in
  the page while open, which WKWebView needs); proven only by the next phone install.
- **The glass dock: Back and the three tabs at the bottom; liquid glass; everything a little bigger** (Guy,
  2026-12-16, on the phone: "the navigation at the top, after you click on a conversation, is really clunky and far
  away, because the main dock is at the bottom ... keep the dock right there ... one circle button, and it's the back
  button to the main. And on the right side we have a 3-button dock, and it's the 3 tabs we now have up top ... in the
  same style and layout as the action button on the liquid glass layout"; "the top of the page just has one big line
  ... I don't think we need the name to be editable from that window ... a number of times I've tried to go back and
  found myself in the rename window"; "everything should be a little bigger, maybe like 15 or 20% ... someone like my
  dad will have an even harder time"; the desktop keeps its top tabs for now).
  Reference: liquidglass.onemorethink.dev (github.com/bilalgursen/liquid-glass, MIT). Its glass is a WebGL2 shader;
  taken here in CSS (blur and saturation of the page behind, a thin tint, a rim lit from the upper left) with its
  motion (the swap in, the quick tempo, the press swell, the droplet on a gooey bridge, an SVG goo filter).
  Built on the dev page only, the proposal `glass` (`?proposal=glass`): 1 Droplet (the chats icon travels into a
  circle that buds off the dock and becomes Back; the tabs come down into the pill), 2 Slide (no goo), 3 Today.
  With it: a glass header of one line (name, project, ⋯ for rename/archive/runtime, the debug button), PearKit's
  menus and dialogs in glass, the dock pages at 115%. Pieces: `app/src/pending-pearkit/GlassDock.tsx`, `glass.tsx`.
  Open: the pick; 15 or 20%; whether the conversation's messages get bigger too; the glass on PearKit's own buttons
  (not reached yet); then into PearKit, and the desktop.
  **Picked 2026-12-16** ("I like the slide option for the animation ... Let's go with that one. I like the larger sizing
  on the main page too. I think 15% is safe for now"): 2 Slide, the pages at 115%. 1 Droplet (the circle budding off
  on a gooey bridge, an SVG goo filter on the tint) left the code. From his three debug notes the same morning
  (2026-12-16T15-12-08, -15-34, -34-34): the dock **stays while typing** ("if I start typing something here, and then I
  leave and go back to a different conversation to copy something ... or maybe even go to files ... the dock needs to
  be there"), and **far more compact** ("a ton of extra space at the bottom below the dock, and then ... a huge amount
  of space between the dock and where we type": the field counted the home bar a second time; the dock now sits into
  the home bar's inset like iOS's own). Back used to "simply drop away in a few frames fade": the circle now slides
  back in behind the pill. Four proposals on top of the slide dock, made the same day (dev page only):
  - **The glass touch** (`?proposal=touch`): "a little warp and shockwave — very subtle ... just a tiny one right on
    and immediately around the button — sort of to the same range as a larger drop shadow ... that animation actually
    was everywhere". 1 Shockwave (his), 2 Lens (iOS 26), 3 Pond, 4 Glint, 5 Jelly; one listener answers every button
    (`pending-pearkit/GlassPress.tsx`).
  - **Glass buttons** (`?proposal=buttons`): "glassy button options for the settings, and then for the send message".
    1 Like the dock, 2 On touch, 3 Pebbles, 4 Keycaps, 5 Lantern; PearKit's buttons dressed by their classes
    (`glass.tsx`, BUTTON_SKINS), the field's own in `pending-pearkit/GlassComposer.tsx`. With it, his third note:
    PearKit's add button, "a three card fanned out with little plus button ... inside the message block ... the
    universal thing for adding attachments" (AddFanIcon, staged from PearKit `feat/chat-composer` be25042b, which also
    holds AddStack, the cards fanning up, and VoiceInput), and the mic where the paperclip was.
  - **Talk to it** (`?proposal=speak`), below.
  - **Messages edge to edge** (`?proposal=messages`), below.
  **Into the app, 2026-12-16** (Guy: "commit and push ... the speech to text ... the new dock ... the animations and
  the style ... the new add media button in the proper way using the PearKit instructions"; "shockwave was good"; his
  note 2026-12-16T17-43-59 on the field): the glass dock is the phone's page (proposal `glass` keeps 3 Today to
  compare); every press answers with the Shockwave (picked; Lens, Pond, Glint and Jelly left the code and the proposal
  `touch` with them); the field is one line, the same height as the mic and Send (44, under the dock's 62), dark glass
  ("glassy while being black"), the add button bare inside its right end opening PearKit's Dock stack (the list on a
  phone; Files and Media open the system's pickers, the picks wait over the field and go with Send), and a long
  message grows the field to ten lines, then scrolls inside it ("I can't even see my entire message or scroll up and
  down in my message"). The computer gets the same field and the mic. Glass buttons stay a proposal (1 Like the dock
  is what the app has). Done by the guides PearKit wrote that day (`Chat/USING.md`, `AddMenu/USING.md`); the answers
  are in AGENTS.md. Still open: the swap below; the field while typing (his note: "I actually wonder if when I do the
  text input field if the doc should change again", the Claude app's composer in mind: text over a row of buttons),
  a proposal.
- **More words on the screen, and who is talking** (Guy, 2026-12-16: "a proposal separately on how to get the text
  as wide as possible in the view or in the layout ... 5 different options on how to get as much text as possible
  without losing who's in the conversation and which agents are talking and which chats are mine ... how should we
  make the style and aesthetic continue to be in line with everything else"). Proposal `wide` on the dev page:
  1 Name line, 2 Inline (IRC), 3 Stripe (a ledger), 4 Wash (a highlighter), 5 Margin (marginalia); the words 10%
  bigger in all; drawn through MessageList's `renderMessage` (`app/src/proposals/WideRow.tsx`), so it lives on after
  the move to PearKit 0.4.0. Open: the pick, then into PearKit's MessageRow.
- **The computer, like the phone** (Guy, 2026-12-16: "how to bring everything that we've worked out and the style and
  the new elements that we have on mobile into an intuitive and familiar interface for the desktop ... whether or not
  we need a dock or where the dock should be, if it's up in the top ... make 5 proposals"). Proposal `desktop` (open
  the dev page on the Mac in a wide window): 1 Sidebar (Slack, the Claude app), 2 Dock (the phone's, at the bottom),
  3 Top bar (Safari, visionOS), 4 Rail + tabs (a browser), 5 Stage (Stage Manager); made of the app's own pages and
  the phone's glass (`app/src/proposals/DesktopShell.tsx`). Open: the pick; then the desktop build.
- **Delete for me, delete for everyone** (Guy, 2026-12-16 evening, picking option 1 of PearKit's Chat/USING.md:
  "Two kinds"). Built: for me (this device only: `hidden-messages.json` per room, `POST /api/messages/hide`, the
  message leaves this device's conversation, Undo in the toast; nothing is sent to the room) and for everyone (the
  author, or any message for the project's owner: the existing redaction). Open, both a rule every device must
  accept, so explained to Guy before building: (1) the person an agent works for deleting its message for everyone
  (`onBehalfOf`): today the room accepts a redaction only from the author or an admin; (2) "lost" (every person
  deleted it for themselves): needs each "for me" to be told to the room, which today it is not, so the others would
  learn who hid what.

- **The last staged PearKit pieces** (2026-12-16, after the move to PearKit v0.4.0, Done below). Asked of PearKit the
  same day and built in its PRs #62 and #63, merged into PearKit `develop` at 6445f40 (not released: v0.5.0 waits on
  Guy). rKeyChat moved onto that commit the same evening (branch `pearkit-6445f40`): PearKit's MessageRow draws every
  message with `renderText` (names, bare addresses), `below` (the space-link blocks) and `foldLines` (half the
  window); the field is `size="lg"` with `fieldClassName="rkc-field-glass"` and `sendable`; RoomMessage (kept only as
  the `messages` proposal's looks), the SelectionReply and MarkdownText copies, the `.rkc-composer` CSS and the tray's
  own Send are gone. Still to do: `#semver:^0.5.0` once released; `scripts/pearkit-beside.mjs` after the next ship;
  delete, answered (two kinds) and built the same evening, two parts open (the entry below). Live
  dictation (words while you speak) is a separate PearKit piece, for Guy. Still kept, each to go into PearKit: the
  Dialog's screen fit, `step`, `actionsLayout`, `testID`; the glass dock, `GlassPress`, `glass.tsx`;
  `chats-circle-solid`; and the pieces PearKit
  never had (SidebarRows, SwipeRow, StepsDialog, KeyTree, LinkBlock, links, WebQRCamera, DocumentViewer…). Open:
  whether rKeyChat's live dictation (words while you speak) becomes PearKit `VoiceButton`'s engine; 0.4.0's
  voice input writes the words only after the recording, so the mic stays beside it as `Composer` `trailing`.

- **Talk to it: the mic comes back, with fixes kept per project** (Guy, 2026-12-16, debug note 15-34-34: "a microphone
  button that is our speech to text model and system that we did a long time ago, and even had a really clever 'when
  you see this output, correct it to this' system, so that we could basically improve the speech to text over time,
  especially in the context of any particular project ... that is absolutely the biggest barrier right now to me
  using this as my most important or core function of project management and working with agents because I can't
  talk to it"). What exists: the daemon still has all of it (src/live.js: 16 kHz PCM over the `/api/live` WebSocket,
  words back about once a second; src/stt.js: Parakeet TDT 0.6B v3 in sherpa-onnx, 0.24 s for 7 s of speech on the
  M1 Max; src/glossary.js: the fixes, learning from a retyped word; `via: 'voice'` signed on the message so agents read
  it as spoken). The old page's mic was lost when the projects shell replaced it. Proposal `speak` on the dev page
  (stand-in engine: the phone's mic for the level, the example's words): 1 Live words (the old mic), 2 Hold to talk,
  3 Mic or Send, 4 Captions, 5 Dictaphone; in every one the words come back with known fixes underlined, and a tap on
  a misheard word teaches a fix for the project. Pieces: (1) the pick on the dev page; (2) the shell's mic on the real
  `/api/live` socket, `via: 'voice'` on the message; (3) the fixes per project (today one list per device), kept in the
  project's space so every device of the account hears the same; (4) the phone: its words are written by the account's
  computer (Parakeet does not run on the phone today), and what it says when that computer is asleep (example 3).
  **Built 2026-12-16**, Live words (option 1; the proposal keeps the others to compare): (2) on the computer the mic
  streams to `/api/live` and Parakeet's words grow in the field; a message with spoken words goes `via: 'voice'`;
  (3) the fixes per project are in the daemon (`glossary-projects.json` beside the shared list; `GET
  /api/glossary?project=`, `POST /api/glossary/learn` with `project`; `/api/live?project=` and a voice message use
  them; test/glossary-projects.test.js); a tap on a misheard word teaches one. Not yet in the project's space: each
  device keeps its own. (4) turned round: the phone writes its own words, on the phone (iOS on-device speech through
  `expo-speech-recognition` in rkeychat--mobile, the project's fixed words given as hints, the fixes put in after),
  so it works with the computer asleep. Open: (3) in the space; Parakeet on the phone (sherpa-onnx is deferred in
  the phone's bundle) if Apple's words are not good enough.

- **Messages edge to edge** (Guy, 2026-12-16, debug note 15-15-34: "make the text just a little bit larger, maybe
  10%-ish ... all the messages to span the entire width of the frame ... the smallest possible margin on the left side
  and then ... double the margin on the right side ... a slight lift of the messages ... my message is to sit all the
  way to the right side ... one header row above the message that has both the profile icon and the name ... the
  profile image basically has this whole column over on the left side, which is wasted space ... propose five
  different ways"). Proposal `messages` on the dev page: 1 Name line (his), 2 Flat rows (Slack, Discord), 3 Script
  (a screenplay), 4 Tabs (the app's folder tabs), 5 Ribbons (a ledger's coloured ribbons); the text 10% bigger in all.
  Pieces: `pending-pearkit/MessageRow.tsx`, `messageLooks.ts`. Open: the pick; then into PearKit's MessageRow.

- **A very big post becomes a file** (Guy, 2026-12-15, debug note on the phone: "anything over a certain size should turn
  into a file ... so that we can kind of limit how things are blasted into the room"). Today a long post folds at half
  the window (0.3.25). The open question: where the line is, and whether the agent's message carries the start of it
  and a tile, or only the tile.

- **Conversations that opened empty, and a key change shown as an event** (Guy, 2026-12-15, a debug note on the Mac
  in 0.3.23: "I've got a full-on failure to load any message history ... if this is related to us having to issue
  new keys and then re-sign in all of the agents, then we need to have some sort of a way to show that the key
  change ... happened for a user or an agent ... But all those old messages should still load into their proper
  conversations ... a key change isn't necessarily a change of project ... It should just be an event").
  Found: nothing was lost. Since the account move about 23 agents are members of every room without being active
  there; the check "is this seat already described here" counts active agents only, so every start wrote each of
  their settings again into every room (189 of the newest 200 records in Business Manager). A history page is 50
  records, all of them those, and the shell shows none of them: the conversation looked empty. Fixed the same day:
  a seat is described only where it is active (`seatActiveIn`), and a history page skips seat settings
  (test/seat-control.test.js). Wanted next: (1) a key change (a person's or an agent's device signed in again, the
  account moved) drawn as one quiet line in the conversation where it happened; (2) the agents that are members of
  every room without being active there, taken out (the leftovers of 12-13's adoption), after Guy has seen the list.

- **Mentions and tags for people and agents: the next proposal** (Guy, 2026-12-15: "Next up I want to work on the
  user/agent tagging and mentioning system. Mark it down for next on the list, we will do that as a proposal next").
  To be done as a proposal (docs/PROPOSALS.md): @ for a person, an agent or a team, in the composer and in the
  messages; what a mention wakes or notifies. Guy's list, 2026-12-15: "the obvious pop up list when you hit the @
  symbol to select the rooms members • a simple and instant search filter on that pop up • a clear change in color
  or boldness or style or all of the above on the text of the name to show its actionable • Maybe have the name an
  actual button PearKit style in the middle of the message. Explore these plus some other fun options or features
  ... in the context of our project and organization system." **Proposed 2026-12-15** (`?proposal=mentions`, in a
  project's chat: the field and the messages): 1 Your words (the @ list of who is here, filtered as you type, then
  "not here · comes as a visitor"; names as small embossed pills, yours gold; a tap opens a card: page, bring in,
  dismiss, mention), 2 Slack (sections, @here/@agents, Tab, #project), 3 Party (a strip of faces, "Call in →"),
  4 Addressed (a To strip above the field; only those named answer), 5 Pings (live awake/answering dots on names, a
  gold @ badge for mentions of you elsewhere). Examples: a crowded MovieRoom, only you, @house-manager asleep and not
  here, @launch-crew, you were mentioned. New pieces: MentionPill, the bold at and hash icons.
  **Picked 2026-12-15** (Guy: "Let's go with 1 and the gold tag for my own mentions"; on the visitor line: "It
  should say 'not here, joins as a visitor' and it requires a second confirmation that we can invite the agent
  @mentioned into @project"). Built in the real chat (`app/src/components/Mentions.tsx`): the @ list of who is in
  the project (people, then agents), filtered at once; "Not here, joins as a visitor" lists your agents on each
  computer (the project's owner only), and picking one asks "Invite @x into Project?" before anything happens;
  names in a message are embossed pills inside the formatted words (PearKit's MarkdownText staged with
  `renderText`, `pending-pearkit/MarkdownText.tsx`), your own gold; a tap opens a card (its page, Mention, Invite);
  the gold @ by the field counts mentions of you not read yet elsewhere and takes you there. Declined from the
  proposal, kept here: 2's sections, @here/@agents and #project; 3's faces; 4's "only those named answer" (worth a
  setting later); 5's live awake/answering dots. Teams in the list wait for teams in the daemon. The proposal's
  code left with the pick.

- **My agents, in and out of any project in one step** (2026-12-14, Guy, after finding 15 agents of other projects in
  Library: "I control the bots. The bots are mine. Like I should just be able to easily in one step remove them or
  add them to a room without any complication or hesitation. That is kind of fundamental"). Any device of the
  account with a signing key does it. Wanted:
  1. **Slide left on an agent** (in a project's Agents, anywhere an agent is listed): its options, among them Remove
     from this project, at once.
  2. **The agent's page starts with its projects**: a plain list of the projects and conversations it is in, each
     with sign out; then "Add to a project" (or a conversation): pick from the list and the same agent is signed in
     there too.
  3. The use: one agent per project, named for it; another agent brought in explicitly for a job (a PearKit agent
     into a project to align a proposal with PearKit), then sent back out, still in its own project.
  Today: Remove is in each project's ⋯ menu on an agent row (4ac9f1c) and Add agent can bring an agent from
  another project; there is no per-agent list of its projects and no slide.
  The cause of the 15 (fixed d49f544): 12-13's adoption signed every agent of the MacBook into three drafts.
  Proposed 2026-12-14 (docs/PROPOSALS.md, the first proposal built that way): `?proposal=agents` on the dev page, in
  project settings › Agents: 1 Swipe (iOS Mail), 2 Switches (Spotify "Add to playlist"), 3 Board (Trello; drag), 4
  Party (game party and summon screens), 5 Web (Tailscale's map). Five examples in the bar. Waiting for the pick.
  **Picked 2026-12-14: 1 Swipe**, with Guy's changes: any agent can be taken out, its own project's too, and a project
  may have none ("there just is one by default unless the user turns that setting off ... it can just be a stream of
  posts"); the swipe buttons smaller and in PearKit's newer look (SwipeRow: small embossed round pads); no "visiting"
  or "send back" until the next question is settled. 2 Switches, 3 Board, 4 Party, 5 Web left the code (their
  why: docs/design/agents-in-and-out-options.html).
  **Round 2, the open question** (Guy: "I can't decide if ... the agent should live on its own like a person with a
  particular role ... But I keep gravitating back to projects first, agents made as the project voice"): 6 Voices
  (every agent a project's voice), 7 Contacts (agents stand alone with roles, like people), 8 Voice + guests (one
  voice per project, guests with roles, a guest on every show), 9 Crew (XCOM: crew with classes, projects as
  missions), 10 Staff (agents belong to an organization; "always here" in all its projects). Examples: Library's
  mess, borrow PearKit, a project with no agent, @red-team everywhere, the MacBook asleep. Waiting for the pick.
  Still to build whatever is picked: a setting "a new project gets an agent" (on by default).
  **Round 3 (2026-12-15)**, Guy after trying it ("in practice it all felt a little weird"): keep it agents. A project
  has a home agent, which can be taken out or never made; an agent's home is a setting when it is made and may be
  left blank; some visit other projects. "Send back" or a small "Bye" for a visitor, so leaving never feels like
  deleting. And teams: several agents with a prompt and context, brought into a project and dismissed together,
  drawn like an iOS Messages group bubble, opened like a project in the list; a team may have a home (a project, an
  organization) or none. Round 2's 6 Voices, 7 Contacts, 8 Voice + guests, 9 Crew, 10 Staff left the code.
  Proposed: 11 One list (his words), 12 Huddle (Slack huddles), 13 Tree (branches that fold, swipe a branch to send
  it all back), 14 Call in (teams first: call in, "on the job", Done), 15 Homes (grouped by where each lives, nearby
  first). Examples: Library's visitors, call in a team, an agent with no home, make a team, no agent + asleep, a team
  with a home. Waiting for the pick.
  Fixed from his note 2026-12-15T05-04-19 (not proposals): every dialog closes by a tap outside (the frame covered
  the backdrop on the web) and shows its X even without a title; a project row in the list swipes to Remove/Leave
  only, its options behind a small embossed pad (OptionsPad), no + (New conversation is in the options); a
  conversation's swipe lost its duplicate More; deleting the conversation last opened leaves you where you are.
  **Picked 2026-12-15: 11 One list**, Guy: "I think we have it with 11. Except I think I like the dismiss button and I
  would like a little hand wave except I want it to be an icon in our filled, bold, monochrome, embossed style of
  pearkit. NOT an emoji ... click on the agent to get their main page and details, but have a visible dismiss button as
  well so I can quick tap remove or add them to rooms. I also really like the teams design." 1 Swipe, 12 Huddle, 13
  Tree, 14 Call in, 15 Homes left the code (their why is above). Built for agents (not yet a test build): in project
  settings every agent shows Dismiss in sight (DismissPad: the bold hand-wave, a new staged piece) and the options pad
  (OptionsMenu) for the rest; a visitor wears a gold "visiting" tag with its home's mark (home: the project whose
  folder its seat works in, none for workspace/agents/<name>, else the project named after it); a tap opens its page,
  which now starts with its projects ("In": home marked, visitors tagged, Dismiss each with Undo, + Add to a project,
  GET /api/agents/where), its older settings folded under "Settings in <project>".
  Still to build:
  1. **Teams for real.** Today only on the dev page (`?proposal=agents`, option 11). Needs a place all of the
     account's devices read (a team: name, members, prompt, home), "bring the team" = each member signed in with the
     team marked as why, "dismiss" = those members out unless they were there on their own. Where the team record
     lives is a design question to settle with Guy before code (the account has no shared record space of its own
     yet; the rooms carry everything today).
  2. **An agent's home chosen when it is made, or left blank** (Add agent's flow), and the setting "a new project gets
     an agent" (on by default).
  3. **The agent's page, the rest: how it answers, its rules, its place in a conversation** (Guy, 2026-12-15: "we
     will want to go back to having the simple rules of how they respond, their hierarchy in the convo, etc. but I
     want to spend real time and a real proposal getting it right"). A proposal of its own, after mentions.

- **Project settings, one line each; agents first** (2026-12-13, phone note 2026-12-13T20-30-48, 18 min, from
  MovieRoom's settings). Guy: "the project should just always have an agent", "crazy minimal ... after the prompt ...
  two lines worth of stuff", "it literally might not even need to scroll at all". What he asked for, top to bottom:
  1. **Prompt** at the top (as now). When a project has none and starts "to feel like something real", its agent
     proposes one, or asks a couple of questions to make it.
  2. **Organization**: one line.
  3. **Access** (instead of "Folders this project can see", and no folder line: "that's about where the agent is"):
     "anybody in this conversation can access these spaces". One line "Add space" (a wiki, references, a PearDrive
     database, "connect it to things, that it doesn't matter where it is on any computer ... because it's in a space");
     each one a line with a label, a detail and an options button (rename, remove).
  4. **Agents** (instead of "Seats"): two lines per agent (name, online, where it comes from), then Add agent. No
     "No agent in this project" box and no "People here can read and answer you. Nothing else will." ("1,000%
     useless"): an empty list, perhaps a greyed "no agents", and the button. Add agent: invite an agent from another
     room ("if I want to connect two projects together"), or a new one: where it lives (a device of the account with
     an ACP harness online, PPQ, OpenRouter, the Claude subscription where it can run), in a grid like the
     new-project flow, the project's own choice first; then its name ("the first little bit of the device and then
     the dash of the project", maybe a number; or the organization; not too long). Two steps, three at most. Per-agent
     settings (rounds and so on) there, much of it in general settings later.
  5. **Members**: me, and Invite on the same line ("Invite", not "Invite someone"; no "a link good once ..."). The
     button shows a QR code "single-use invite"; a knock shows up right there with Let in. Archived: a small button at
     the far right of the Members header, not a line.
  6. **Tasks**: removed for now ("I don't know what this is").
  7. **Danger zone**: "Remove from this device" (are you sure; "only this device ... the space is available for
     everyone else"; asked what to do with the folder) and "Delete space for everyone" (two bullets of what it does,
     the name typed). Delete for everyone only from the account's devices; from a device that is not a warm signer it
     goes "sent to admin devices for approval", approved on one of them. Warm signers may delete by default ("I don't
     want there to be a ton of friction in creating and removing spaces"), a setting can keep it to the root alone.
     Less space between the buttons.
  Also from the note: default settings for a new project; the PPQ choice in Add agent ("Pearkit Studio has ... the
  best, no obligation ... set up, which is a PPQ API key ... and then bam, it's connected to an agent").
  Today: Add agent from the phone onto the MacBook was refused outright ("add this agent from that device for now");
  fixed in 6260010 ('agent-ask', the computer starts it in the project's folder). The MacBook was deaf from 20:28 to
  the restart: a signed-in draft had every agent of the computer pending in it (6260010). PPQ needs a key on the
  device that runs the agent (the MacBook has none) or the provider-direct engine on the phone (below).
  **2026-12-14, built on the live dev page** (Guy: "make sure to get it to feel and be as simple as the project
  creation flow"): 2, 4 (both kinds of Add agent; PPQ and OpenRouter offered with no key yet, the key typed in place;
  the name `macbook-movieroom`; an agent of yours from another project is brought in under its own key, never a
  second one: `agent-ask` naming it as its `agent`, proven in `scripts/proof-drafts.mjs`), 5, 6, 7 (the delete
  for everyone has two points and the name typed; on a device without the key it is the same button, "sent to X for
  approval"); 3 as one line per folder with Add. Rounds and Auto went behind the sliders at the right of Agents; who
  left and the archived conversations behind the clock at the right of Members; the folder in the name's menu.
  Still open: 1 (the agent proposing a prompt), the space link in Access (a wiki, a PearDrive database: needs
  joining the space for everyone in the project), PPQ when the agent lives on another device (the key would have to
  reach it; the phone's own needs the provider-direct engine), the root-only setting for delete, default settings
  for a new project.

- **A project is a space any device makes; only agents wait on a computer** (2026-12-13; Guy: "why on earth is my
  phone having to ask the MacBook to create a project? It should just be created and then synced to the MacBook as
  soon as it comes online, which WILL create a project folder and download the files etc if the device is set to do
  and host those things ... no device ever waits for another except for if they want agents from one another", and
  "move the focus around having my MacBook automatically spin up an agent for every project and add it to the chat").
  Today: a phone cannot make a project (`createProject`: "this device cannot hold a project"); it signs a `project`
  request and waits for a computer (docs/projects-home-and-sync.md §1). Found the same day: since the account key moved
  to the phone, a computer that makes a room has no account key, and `root()` (src/daemon.js) makes a NEW one without a
  word; "The Flea Problem" and "Library" (2026-12-13, asked from the phone) were made on the MacBook under that stray
  key, so no other device was let in and the phone never saw them. Also wanted: a project as one space that several
  apps open (rKeyChat, PearCast Studio, Leaf Note), each reading only what it works with, the same agents and files.
  Options written to Guy the same day. His answers (2026-12-13): the rule "makes no sense ... all we're trying to
  do is create a space. And any account on the device should be able to create a space"; the agent is "B. It just
  should be automatic chosen at creation. That's the point of account devices" (shown in New project, changeable
  before Go); rKeyChat does not own the space, it "has a directory in the space. Like it owns the chat itself", so
  another chat app could plug into the same chat; any app on any device starts and joins a project; no separate
  space per app for sync ("you don't have to sync anything ... access images without caring about the video").
- **Partial access: what each device or app joined to a project can reach** (2026-12-13; Guy: "I want to be able to
  add my smart TV and know the stupid thing can't steal my keys if the manufacturer is being naughty ... kind of like
  the Start9 router ... I can log in accounts to have access to something, but it has very obvious and limited access
  to certain things. And I kind of have a map of everything that has access and what it has access to"; "We're not
  going there yet. I don't want piecemeal permissions for each device yet"). Question: an encryption tree from one key
  (each folder its own key) or spaces inside an account space, each shared only with the devices given it.
  Brainstorm written to Guy the same day. His answer (2026-12-13): "private spaces inside an account space is the
  answer. And you can only get those private spaces inside the account space. They don't exist globally. Almost like
  the account devices are another little private DHT that only the account devices can access, and then the same
  public/private style dynamic exists WITHIN that little private DHT". Not now; nothing built today may stand in its
  way: keys never in a space, rKeyChat a directory in the space, room for a project to hold more than one space.
- **An agent on the phone, with nothing else on** (2026-12-13; Guy: "I really just want to be able to have a PPQ
  agent running when I'm on my phone and nothing else is connected so I can keep context and continue working, then
  other agents can catch up when they return", and "Can the agent just live in the project?"). Today every agent is a
  Claude program run on a computer (a provider like PPQ only changes the service behind it), so the phone runs none.
  The agent's name, key and memory (the conversation and the project's files) can live in the project; what calls PPQ
  has to run on a device that is on. Wanted: a small engine that calls a provider directly (no program, no tools at
  first: it reads the conversation and the project's text and answers), which the phone can run; when a computer comes
  back, its own agent reads the conversation and catches up.
- **Block on this device only, and "go to X to ban it"** (2026-12-13; Guy: "I should be able to locally ban that
  device, or just block, I guess, so that my phone refuses to download or access any messages from them ... I can
  only do that on the actual device itself ... if you're clicking on that user or that bot ... one of the options is
  to just block it, and then you can immediately unblock it ... the record of it is pulled, but the actual message is
  not, and then it just shows up in the chat as blocked ... it should be able to tell you which thing to go to in
  order to actually ban the account or ban the client ... go to your MacBook or go to your phone to ban that ... you
  need to go to the root key to kick the MacBook out"). Only some devices change the account (the root, warm
  signers); any device blocks locally. Roadmap only for now.
- **One row for a project with one conversation** (2026-12-13; Guy: "I have a couple dozen projects and they all
  basically take 2 vertical slots in my list because all of them have 1 convo under them ... half of our screen space
  is totally wasted. But I CAN see how EVENTUALLY it may be useful to have multiple conversations around the same
  focus"). Options written to Guy the same day. His answer: A with C, "until you have multiple conversations, it
  looks like one. And it also means we change almost nothing": one row per project until it has a second
  conversation, groups (folders) in the list later.

- **A project asked of a computer that came back as a new device** (2026-12-12; Guy, phone memo 2026-12-13T03-10-32:
  "the home library project is supposed to start up and get its agent. But it didn't uh register or sync again", and
  after: "home Library was created but never finished. it was waiting on the macbook when we discovered the key
  problem ... i suspect it had something to do with trying to start the project on the macbook while it wasn't
  connected, and then also the macbook rejoining under a new key possibly?"). Today: New project on the phone writes a
  signed `project` request naming the host device by its key (`home.device`, src/daemon.js `requestProject`); the
  host acts on it when it comes online (`requestsFor(..., this.device.ref)`), so being offline is fine. A host that
  came back as a new device has a new key: the request names a key that no longer exists, nobody ever acts on it, and
  the phone shows it waiting for up to 30 days (`REQUEST_TTL`). Wanted: the asker sees that the device it waits on is
  gone ("MacBook was replaced by <the new MacBook's name>") and moves the request to another computer in one tap (a new request
  that replaces the old one; the owner's act, never a guess by name). Open question: whether a device that signs in
  for the same computer should take over the old one's waiting requests by itself.
- **The computer waiting on the phone says why** (2026-12-12; same memo: "there's a message that says house manager
  is coming back ... once guy phone has seen this computer. Nothing to do here ... We're clearly connected And yet that
  message is still there"). The phone's build (Dec 11) predates the sign-ask, receives it and stays silent. Wanted:
  when the account's device is online and does not answer after a few asks, the computer says "guy-phone needs the
  newer rKeyChat to let this computer sign its agents in", not "Nothing to do here".
- **Scanning a sign-in QR code shows nothing on the phone** (2026-12-12; Guy, phone memo 2026-12-12T20-23-40: "it
  apparently scan the code, but it did not actually register or make any indication that that happened on my phone
  ... there needs to be a clear response and step to any ... action that occurs with the QR code. It certainly
  shouldn't just sit there as if nothing happened"). Not looked into yet.

- **Getting an agent back, and adding one in two or three steps** (2026-12-12; Guy, after the MacBook came back to
  the account as a new device: "none of the agents came back to the conversations/projects. i tried typing in the
  house manager project and there was no response from the agent. how do we spin these back up or start them in the
  chat? We don't seem to have any UX for that. if the default one dies or craps out, there's no fix in the app ...
  Lets setup a plan for creating an agent in a project if one doesn't get spun up automatically or if we lose it
  somehow. The simple settings and agent option in the chat inside of pearkit studio is actually a really simple and
  quick-to-access user experience. that's probably the place to start. And just like there is a 'invite someone'
  button, i think the agents list and view in the settings should be cleaned up, slimmed down, and have a 'add
  agent' button that can spin one up on any device with an available ACP ... Being able to spin that up and
  connecting to multiple devices at the same time in a mere 2-3 steps and pressing a 'go' button is the unbelievable
  power of this. So whatever is standing in the way of that, or making it hard to get an agent back or start a new
  one, is our antagonist ... a fun, intuitive, safe, and visually welcoming experience". Deferred by him in the same
  message: managing tools and permissions ("a major harness structure that we haven't sorted out yet") and the joint
  context of a project or organization ("the wiki that we haven't setup quite yet").
  **Guy answered the four questions the same day (below, "Guy's answers"). Pieces 0 to 3 are built (see Done);
  4 to 7 are not.** On which key signs, the same day: "Let's do it. This all sounds pretty solid for the base case.
  And I agree the devices own key is the signer. Otherwise the chain of approvals becomes harder to easily check.
  Today, read on the MacBook the same day (names and counts only):
  - The agents are not lost. An agent's key, its own account and its place in every conversation are one file in
    the project's folder (`<folder>/.rkeychat/agent.json`), and 13 of those folders are still on the disk (4 under
    `~/rKeyChat`, 9 under `~/Anjou`). What was lost with the old config is the device's memory of them: which
    folder belongs to which project (`rooms[].folder`: none of the 24 has one now) and which agents run here
    (`GET /api/agents`: none).
  - After the move of the account, the list of each project holds the phone, the MacBook and Guy on each, and no
    agent: an agent's key came along only with a device that followed the move, and the MacBook could not follow
    (its device key was the lost one). The project still shows the seat's name, from its history.
  - A new key enters a project only by the hand of the device that holds the account key (`room.approve`: "only the
    room owner can approve"). That is the phone now. `addAgent` on the MacBook makes the agent and enrols it in
    nothing; it says so nowhere. Nothing carries the question to the phone: a device brings its agents only at the
    moment it signs in (`#letIn`).
  - The page has one way to add an agent: Peers, +, Agent (`AddPeerFlow`, four steps, `POST /api/agents/add`). It
    makes the agent in its own folder under the workspace (not in the project's folder), refuses another device
    ("add this agent from that device for now"), and on a device without the account key ends with "In 2 projects"
    (it counts what was chosen, not what was let in: nothing was). The project's page says "No agent seat in this project." with no button. A conversation with no agent says
    nothing at all, and neither does one whose agent stopped.
  - Settings › "Agents on this device" is a list to read: name, bridge, folder, a count. No button.
  - A device does not say what it can run (Claude signed in or not, the ACP adapter, Hermes, a provider), so no
    list of "devices that can hold an agent" can be drawn truthfully.
  - **A hazard, to close first:** `addParticipant` (src/config.js) writes a new key file without looking. "New
    project" on one of the old folders, or `rkeychat agent init` there, would write over the agent's kept key and its
    place in every conversation. It is a file that cannot be made again, and the rule of 2026-12-11 (read first,
    beside and rename, keep the one before) is not kept for it yet.
  Pieces, each one could ship alone:
  0. **An agent's key file is never written over.** A folder that holds one is taken as that agent (its key, its
     conversations), or refused with the reason; never replaced. A test.
     **Built 2026-12-12** (see Done): not in the test build that is running, which is older source.
  1. **What the device found, for agents.** **Built 2026-12-12** (see Done): it comes back by itself, no button. The "found on this disk" step (`#found`) also looks for the folders:
     the workspace, the organizations' places, and a folder Guy points at. A folder is matched to its project by the
     key inside it against the project's list from before the move, so it is certain, not a guess by name. One
     button, "Bring them back": the folder is bound to its project again and the agent is on this device again,
     under its own key.
  2. **A signed-in device signs its own agents in; the account key is told, and can undo.** (Rewritten after
     Guy's answers (b) and (c); before them it read "an owner's device asks, the account key answers".) A device
     that is in a project signs the agents that live on it into that project with its own key. Nothing waits for
     the phone. The device with the account key shows a notice, "@house-manager is back in House Manager, signed in
     by MacBook Pro 6", with **Undo**, and the root can ban an agent or take the right from a device.
     How it sits on rKey (read 2026-12-12, nothing built): a statement signed by a key that may sign others in
     (`delegate`) is already honoured by every device the moment it arrives, before the account key writes it into
     the list (`pending`, `chain.view`); that is how an agent's account signs its own session key in today. A
     device's key holds no such right yet (`bind`, `host`), and a right cannot be added to a key that is in a list:
     the account key takes the device out and lets it in again with the wider right, once per project. So:
     (2a) devices signed in from now on get the right at sign-in; (2b) a device that is in already (the MacBook, in
     24 projects) gets it from the phone once, by itself, when the phone next sees it; (2c) the device signs its
     agents in; (2d) the notice with Undo on the account-key device; (2e) ban and override by the root (rKey has
     both: a banned key cannot be signed in again by anyone but the root lifting the ban; a removed device takes
     every agent under it out with it, at once). The phone needs a new build for 2b, 2d and 2e. Practice profile
     first. Which key signs: the device's own (`device:<name>`), Guy's word of 2026-12-12.
     **Built 2026-12-12** (see Done), with these limits, said to Guy: the switch does not take the right from the
     computer's key in the record (what it signs while off is banned on sight; Remove device is the hard stop; other
     devices honour its sign-in until the account's ban arrives); a device on an older build shows the computer as a
     row of its own until it updates; only agents whose file shows a conversation come back by themselves.
  3. **The conversation says what is wrong and offers the one fix.** **Built 2026-12-12** (the daemon's half; the
     strip was drawn the same day). A strip above the composer, from one shared
     piece: no agent in this project (Add agent) · its computer is off (which one) · waiting for the account key ·
     Claude is signed out on that computer (Sign in) · it stopped with an error (what it said; Start again).
  4. **The agent card under the conversation's menu,** as in Pearkit Studio's chat: who answers here, on which
     computer, how it runs, one press to change it, "Add an agent".
  5. **Add agent, three steps and Go,** from that card, from the project's page, from Settings and from Peers, one
     flow (`StepFlow`): where (a carousel of the account's computers, each saying what it can run, the project's
     home first) · which (Claude on that computer's login, Hermes, a provider) · Go. The name is the project's name
     and the folder is the project's folder unless changed under "More". On another device: asked of it by a signed
     control, as "New project on another device" already does.
     **New project** (Guy's answer (d)): the default agent comes with the project without being asked for, and the
     flow shows it before the last button (who it is, on which computer, how it runs) with "Change" beside it.
  6. **A computer says what it can run,** signed, to the account's other devices: Claude (signed in), the ACP
     adapter, Hermes, providers by name. No token, no address.
  7. **Settings › Agents, slim:** one row per agent (the dot, the name, the project, the computer), a touch opens
     its profile, and "Add agent" beside "Invite someone".
  Not in this plan, by Guy's word: tools and permissions as a system; the wiki. Also later: one agent in several
  projects by choice (today `agents/add` can), an agent that moves to another computer with its folder.
  Guy's answers (2026-12-12, in his words; the questions as asked are in the commit e95284c):
  (a) Old key still in the folder, or a fresh key with the context? **"a, bring old key back"**
  (b) A tap on the phone, or let in by itself and told? **"b, yes agents come back automatically, but notifies
      with an undo button"**
  (c) May a signed-in computer let in agents of its own, and when? **"c, lets let the warm keys sign them in if
      they are part of the project (which they should be by default), with root able to ban or override"**
  (d) Does a new project get its agent without being asked? **"d, new projects should get the default agent
      automatically, but i think it should show during the process with the option to change it before hitting
      accept"**
  First step when he says go: piece 0, then pieces 1 to 3 drawn as practice scenes on the live dev page
  (`?scene=`), walked on the phone, then built on the practice profile.
  **Drawn 2026-12-12, on the fake daemon only (nothing of it is in the daemon yet):** three practice scenes,
  Account › Practice scenes, for Guy to walk on the phone and answer with a debug note.
  - **5, "The agents come back"** (`?scene=agents`, this page is the MacBook): Account shows "Agents found on this
    computer", each with its project and the folder its key is in, waiting for the phone; after twelve seconds the
    phone has seen the computer and each agent is signed in, in turn, with a toast and an **Undo**; a key no project
    knows is listed and left alone. Its conversations say "@peardrive is coming back" above the field meanwhile.
  - **6, "The phone is told"** (`?scene=told`, this page is the phone): Home says "3 agents are back in their
    projects", with Review; Account › "Agents your computers signed in" has an Undo per agent (then "Allow again")
    and a switch per computer, "may sign its agents in".
  - **7, "Nobody answers"** (`?scene=silent`): five projects, each silent for another reason, each saying why above
    the field and under Seats in the project's settings, with the one thing to do: no agent (Add agent: the flow
    opens at its last step, named after the project, in the project's folder, and the button says **Go**) ·
    stopped, with what it said (Start again) · Claude signed out on this computer (Sign in) · forgotten by this
    computer (Bring it back) · its computer is off (which one, since when; nothing to press).
  - New project (answer (d)): the review line names the agent the project starts with and where it runs, before
    the people; the step under it says it is the account's default and how to change it or start with none.
  The pieces: `NoticeStrip` (staged for PearKit; the "closed" line of a conversation is drawn with it too),
  `SilenceStrip`, `AccountAgents`, the words in `app/src/store/silence.ts`. What the daemon will have to say for
  them is typed in `app/src/types.ts` (`Silence`, `FoundAgent`, `AgentNotice`, `AgentSigner`) and routed in
  `app/src/api.ts` (`agentBack`, `agentNotice`, `agentSigner`, `agentStart`); a daemon that says nothing of them
  shows none of it. Found on the way, for PearKit: `Toggle` says on or off by colour only on the web (no
  `aria-checked`). Next: Guy's walk and note; then pieces 1 to 3 on the practice profile; the picture of (c) is
  given to him before any code for it.
- **Moving an account to a new key, and seeing the account as a tree** (2026-12-11, Guy's spoken memo after the
  MacBook's config was lost: "we have all the data. The keys don't really matter in this scenario. What does matter
  is the setup of the agents and the connection to the projects and the recovery of the conversations. However, on
  my phone, I have all of those things ... figure out what the process is for migrating an account ... kicking out
  the MacBook key as a part of this account, having my phone become the new root key for the account, and then
  signing back in with my MacBook, having my MacBook sync to my phone ... and reconnect to those folders. So just
  like if I reconnect to a space, like a movie space, and I have 20 of the 50 movies already on disk, then it should
  just immediately recognize those hashes and point straight to the ones on disk, because we didn't lose our index
  or the space information. We just lost the keys."). Today: an account key that is lost is lost; the projects it
  owns go on among whoever is in them and nobody can be added or removed again; rKey v0 has no succession. The
  plan, the cases and the attacks: `docs/moving-the-account-key.md`. Drawn on the live dev page first (Guy: "mock
  first, go through the whole process, and let me walk through it"): Account, "Practice scenes". His order after
  the walk-through: the test build on this Mac, then a real run, "and whatever we do, just be really certain about
  the guards so that I don't lose all of my keys and rooms and spaces and everything on the phone itself, because
  that's our record to restore from".
  1. **The account as a tree** (drawn on the dev page; Guy: "when I look at the keys on my phone, there's no
     indentation and there's no indication of which one the root is ... it is a hierarchy. It is a clear root and
     then sub keys that are signed ... The authority is only downward ... my MacBook Pro is actually the root key.
     It's the one at the top, and that's my account. And then my Guy phone is indented just a little bit because
     it's underneath it"). Wanted in the daemon: which device holds the account key is not written anywhere the
     other devices can read, so the real page cannot draw the top of the tree on a device that is not the holder.
     A signed "the account key is held on this device" note, said among the account's devices.
  2. **"The account key is lost"** (drawn; Guy: "in settings or ... the danger zone ... a whole modal comes up and it
     says, so you've lost this key. You sure you don't have your 12 words or your 24 words? ... do you want to
     migrate your key? ... which one do you want your root key to be, or do you wish to create a new root? ... do you
     want to keep all of your spaces and projects?"; the key received by another device is "basically just a
     backwards ask", the side without a camera shows the code). Shown in the real app only when the daemon says it
     can do it (`account.canMove`).
  3. **The member list that takes over in a project the lost key owned.** Not drawn, not built: the design question
     of the whole thing. Every device accepts a list signed by the account key it was told at the invitation and no
     other, so a new list reaches a device only by that device's own yes. Open: whether the same pearcore space can
     carry it when the space was made by the lost device. (Answered and built 2026-12-11, see "Built and proven on
     practice devices" below: it cannot. Only the device that made a space can change who reads it, so each project
     gets a new space beside the old one, and a signed statement joins the two lists.)
  4. **Your other devices: "was this you?"** (drawn; Guy: "making sure that their own devices can't trick their other
     devices to push them to a new root key, and then soak up all of their conversations and agents into some
     malicious device").
  5. **The other person: alert, held back, verification** (drawn; Guy: "my brother ... will see my new root as an
     imposter ... he would need some sort of security alert that a root key has been changed, and I would go into
     quarantine on his side ... 3 or 4 blocks of like, I verified this way, and you can check the boxes ... it says
     you have very strong verification, allow migration"; a weak yes allowed "like when you punch in a password
     that says 123 ... big red alert, but it might let you"; "you have to manually verify with the other people,
     even if that means you're in 20 different rooms").
  6. **The MacBook back: its folders and files found, nothing downloaded twice** (drawn). The folder each project
     is bound to was in the lost file; each project folder still holds its agent's key file, whose public half the
     project's list names, so the code can find the pairs again. The old database is moved aside by the app and
     kept.
  7. **The agents** (Guy: "maybe each of our agents need a new key. And that's a potential pain point ... maybe it
     should just be a fresh key with context. So the ACP ... agent is just brand new. But it can simply see the
     history and see the files"). Proposed: an agent on a device that confirms keeps its key; a project's agent
     keeps the key in its folder; only an agent whose key was in the lost file gets a new one.
  8. **The words** (12 or 24; decided 2026-12-09, not built) are the first question of the flow and the only answer
     to "the key is lost and one of my devices is hostile".
  **Built and proven on practice devices** (2026-12-11, Guy: "build 3 virtual devices, do a normal account creation
  with one as root, create a bunch of rooms and projects. then "lose" the root key, and do the migration to get all
  of the rooms, spaces, agents, and the rest updated and synced to a new set of devices with one of the old keys as
  the new root. Without losing any data. Then when/if that test passes, lets commit and push a new version and I'll
  go ahead and do the scary and reckless thing of trying to migrate my own to a new root with my phone"). Pieces 1
  to 6 are in the daemon and the page (Done, below); 7 is built for agents on a device that follows, by hand for
  an agent whose key was in the lost file; 8 (the words) is not built. Never run on a real device: that run is
  his. What the proof shows and does not, and where the built thing differs from the drawing:
  `docs/moving-the-account-key.md`, "What is built, and what the practice proof showed". Still wanted, each a piece
  that could ship alone:
  1. **The guest case**: the owner of a project the moved account is a guest in is asked, as a friend is.
  2. **The mover hears "it was not me"** from a sibling, and the alarm for the old key signing after the takeover
     gets its screen (both are in the daemon, neither is shown).
  3. **The full quarantine, if Guy wants it**: as built, a friend's device that has not approved takes nothing only
     the new key vouches for and goes on hearing the devices it already knew. The drawing said nothing from the
     mover at all. Open: which of the two.
  4. **Removing a member who never followed**, taking back an approval after the switch, a second move, a
     host-only device as the mover, the key made on another device.
  5. **A returned computer binds its projects to their folders by itself** (by hand today), and an agent whose key
     was in the lost file comes back by name without `rkeychat add`.
  6. **The old spaces closed** once every device and person has followed, so a key that was stolen and not lost
     reads nothing more.
  Open, for Guy (the five questions at the end of the document; not answered before the build, each taken as
  drawn: no wait, any device, a friend may approve with nothing ticked, per person, shown for good): a waiting time
  before a move counts; whether any
  device may start one; whether a friend may allow with nothing verified; once per person or per project; how long
  the retired key is shown. Guy's steer on tone: "explicitly putting in friction and adding a little anxiety to the
  user is not actually a bad thing ... We don't want the user to have to read 15 paragraphs ... We want them to be
  able to see the relationship."

- **The first walk through the move: every window inside the screen, and a process built from shared pieces**
  (2026-12-11, Guy's debug note from the phone, `~/.anjou/dev-notes/rkeychat/2026-12-11T19-57-43`, and his message
  after it: "where those problems arose ought to be pearkit style modals and processes and thus fixing them once
  ought to fix them everywhere they are applied. So worth considering how we are building these scenarios as well.
  that's a super clever way to do this though and i like that as a build for walkthrough of when we are trying to do
  something or when things go wrong"). What existed: the four practice scenes, each dialog written out by hand in
  `AccountKey.tsx` on PearKit's Dialog. What is there now, on the live dev page only (nothing in a test build, a
  ship or a release yet); each piece is staged in `app/src/pending-pearkit/` for PearKit:
  1. **A window never leaves the screen** (drawn and tested by emulation; "this is way up underneath the header. I
     can't actually see the X and the title ... there's actually a bunch of different parts where there are things up
     underneath this kind of, like, high zone in the mobile where I can't access it"; "the keyboard is covering up
     where I'm typing ... this should just squeeze up above the keyboard. It should never go over top of the content
     ... nothing is in my way, especially during this situation, because this is a high anxiety situation"). The
     rule is `screenFit`; the staged Dialog (title, X and buttons pinned, the body scrolls, the field in view) takes
     PearKit's place for every dialog in the app, and the sheets (New project, Invite a peer, Add files) take the
     same rule, their last row now above the home bar. Not proven: his Safari tab itself, where the page cannot measure
     the browser's bars; every debug note now records the screen's numbers, and Account › Practice scenes shows
     them. The native phone app waits for a phone install. Lesson:
     `a-dialog-stood-under-the-phones-top-and-its-keyboard`.
  2. **A process is `StepsDialog`**: one question to a screen, "Step 2 of 4" under the title, Back and Next pinned,
     each step starting at its top. The move is built on it; the next process (and the next failure drawn as a
     practice scene) starts from it.
  3. **Both keys at the yes** (`KeyChangeCard`, `KeyText`; "this is at least one of the scenarios where I should
     actually see part of the key ... it should say this device, and then just have the little bit to verify ...
     four or eight items at the start of the key, and then a dot, dot, dot, and four or eight items at the end, or
     maybe six characters"). Six and six. The same card is the yes, the block after the move, "was this you?", the
     friend's side and "prove it to @x". For that, the new key is made when the yes step is shown and kept in memory;
     it is written and announced only at the yes. Offered, not done: the same start…end form on the sign-in
     screens, which show the first twelve characters today.
  4. **A name typed to confirm** (`TypeToConfirm`; "I get this, like, weird autofill example ... I think book was
     capitalized"): the name above an empty field, no example text, no autocorrect, capitals and spaces ignored,
     and a line that says so.
  5. **Waiting for verification, and a line that can be touched** (`StatusRow`, `NumberedLines`; "it says hold you
     back. Eh ... I think it's just as waiting for approval or waiting for verification ... I should be able to tap
     on that notice ... a little set of instructions of what Jeffrey needs to do ... And those same instructions
     should be given in the context of them on their side. Oh, Guy is proposing a change in his root key. You need
     to approve this. Are you certain this is still Guy Swan? And then ... those check boxes ... to make sure that
     they've done their due diligence"). The mover's line opens "Prove to @x that this is you" with the steps and
     the words the other screen shows; it turns to "verified · strong" with a tick and then says what they checked.
     The friend's dialog is "@x is changing their account key. You need to approve this. Are you certain this is
     still x?", the steps, the four boxes, the meter, and its three answers pinned under the body.
  6. **Three dots on a row of the tree** ("maybe there should be a three dots and a drop down ... what you can do
     with this is, you know, remove or deal with an account key change ... it's fine that it's here for now"). The
     key's row: "This key is lost…". A device's row, on the holder: "Remove from the account…" (it was a button on
     every line). The Emergency block stays until he says otherwise.
  7. **The numbers are counted** ("This says all six come under the new key, but there are way, way more than six
     ... So, we'll just worry about that later"). The six were the fake daemon's six projects, written as a number.
     The plan now counts what it holds: projects owned, projects of others, conversations, files. The real plan
     will count his.
  Open: "It feels a little wordy" (steps one to three say less than they did; the yes is still the longest);
  whether the Emergency block goes once the menu is known; when the staged pieces move into PearKit (the Dialog
  replaces PearKit's own, so that one is a change to PearKit, not an addition).

- **The MacBook's config was overwritten by a test, and the account key with it** (2026-12-11; Guy, on opening the
  test build: "TypeError: Cannot destructure property 'username' of 'cfg.pearcore' as it is undefined ... i couldn't
  open the latest beta version"). What happened: at 10:03 an agent ran one test file by itself
  (`node --test test/invitation-yes.test.js`), so without `test/setup.mjs`, which only `npm test` loads and which
  gives every test a data folder of its own. That test signs a guest in with the real `Login`, and its guest's
  config (157 bytes, device "guest") was saved over `~/.rkeychat/config.json`. The test build that was open then
  still had the real config in memory and never wrote it again before it was closed. In that file and nowhere else
  on this Mac: the account key, the password of this device's pearcore account, this device's own keys, the list of
  projects and organizations, the devices of the account. No snapshot, no Time Machine, no other copy was found.
  What is still there: the 23 project folders with their records and conversations, the shared files, and every
  other device with what it holds. The same run also replaced `invitations.json` and added test knocks to
  `knocks.json`.
  1. **A test cannot use the real data folder, however it is started** (built 1bc0779): the rule is where the folder
     is chosen (`dataDir` in `src/config.js`): under node's test runner, or in a `*.test.js` file, with no folder
     named, it throws.
  2. **The config is never lost in one write** (built e15cd4a, the same day; Guy: "before writing anything anywhere,
     there needs to be a small gate that says, is a file here? Does this file contain information? Do we have a
     config.json at this location? If we do, dear God, do not overwrite it"). `saveConfig` reads what is there,
     refuses another device's config, writes beside and renames, and keeps what it replaces in `config-kept/` (the
     one before, the first of each day, seven days). Tried on the practice profile and under the phone's runtime.
     Not in any shipped build yet. The lesson: `a-test-run-by-itself-overwrote-the-real-config`; the table of which
     way of running opens which data is in `AGENTS.md`.
  3. **The account key kept outside the device** (Guy, 2026-12-09: 12 or 24 words). Decided, not built; today is
     what it is for.
  4. **Bringing the MacBook back.** Guy chose, 2026-12-11: the phone takes the account, the MacBook signs in again
     as a new device. It is the entry above, "Moving an account to a new key".

- **Links in a conversation: a tap opens them, and a space's link is a block that says what it is** (2026-12-11,
  phone memo `2026-12-11T14-37-46`, recorded in a conversation of "Pearkit & Design Standards"; Guy: "if there's a
  link ... like this x.com link right at the top, I want to be able to click on it, tap on it, and open it in a
  browser. And then also, if somebody sends me a link to a space or an Archie chat room ... it should show up as a
  blob, like a block, where you actually pull the information from it to show like what it is in the chat ... It's
  like, oh, what's this? And then you can tap on it. And if it's a room invite link, it will ask you, do you want to
  join this room or a space? If it's compatible with the app, of course ... But honestly, I think it would be really
  cool to join a space and like any generic space, technically, you should be able to join from Archie chat. And if
  there's no conversation, then you just start a conversation and you can add an agent. But what you do is you now
  have the ability to connect to files and work with files with an agent inside of a chat just from a Paracore
  link."). Before: an address pasted into a message was dead text for two reasons. The Markdown reader knew only
  `[words](address)`, so a pasted address was never a link; and on the phone even a real link opened nothing,
  because the app's web view lets nothing replace the chat page and the page had no way to ask the app for a
  browser. A pearcore link showed as its whole line of letters. The pieces:
  1. A pasted address is a link: built, see Done.
  2. A tap opens the browser, on the desktop and the phone: built, see Done (the phone half shows after a phone
     install).
  3. A pearcore link is a block under its message, and a press asks before it joins: built, see Done.
  4. **The block names the project for the one who receives it.** Today it cannot: an invitation holds a throwaway
     space's name, a key and a number, never the project (the name shows only on the device that made it, and on
     the receiving one after its knock was heard). Two ways, for Guy to choose (2026-12-11, asked): (a) a press
     looks it up: this device goes to the invitation's space and the owner's device says what it is for (project,
     organization, owner) before the question "Join <project>?", with nothing used and nobody asked yet; it is the
     truth from the owner, costs a connection only when somebody presses, and needs the owner's device on; (b) the
     sender's app writes the project's name beside the link in the message: there at once and with nobody online,
     and only the sender's word, like the sentence around it. They do not exclude each other.
  5. **A new device's code in a conversation.** The block says what it is and a press asks before answering it. To
     decide: whether a sign-in code posted in a conversation should be answerable from there at all, or only said
     ("answer it from Home"), since a code is meant for the eyes of one's own devices.
  6. **Join any pearcore space from rKeyChat, start a conversation there, add an agent on its files.** Not built:
     the picture first, Guy's ideas awaited. What is known: today the block names such a space and says rKeyChat
     cannot open it. A project here is already "a room bound to a folder", so the short road is: rKeyChat joins the
     space with its own pearcore, the files arrive in a folder, and a project of this account is bound to that
     folder, where a conversation and an agent work as in any project. Open, each for Guy: where the conversation
     lives (this account's own room beside the space, seen by nobody else, or written into the space for its other
     members); what "compatible" means and how it is told (rKeyChat tells its own links by the space's name; what
     PearDrive puts in a space, its catalogue, its own knocks and owner's approvals, is PearDrive's format, and
     whether rKeyChat should read that or PearDrive should hand over a plain folder is not decided); whether an
     agent may write into a space somebody else owns; and the same Mac running PearDrive and rKeyChat on one
     space (two devices, the files twice).

- **A test build that says when it hears nobody** (2026-12-10; Guy: "This will be a test build but I want it on my
  phone too for testing"). Today: the first test build opened on the real network had no connection to any device
  after ten minutes, while the phone beside it, on the same code, reached the Mac Mini and the Linux machine in six
  seconds. On the MacBook the program a test build runs in gets no answer over UDP and node does: a network filter on
  the Mac (Little Snitch runs there, the firewall is on) knows node and the installed rKeyChat and had no allow for
  "rKeyChat Beta". Nothing in the app said so; it looked as if every other device were off, and with the installed
  app quit the MacBook was off for the others. Lesson `a-test-build-on-the-real-data-heard-no-device`. Wanted: a test
  build never leaves that to be found by reading a log.
  1. The start says it (`scripts/network-answers.cjs`, `scripts/start.sh`): on the real data, before the installed
     app is quit and in `--check`, one ping to hyperdht's first nodes in the window's program, then in node; a
     warning that names the program when only node is answered. Built 2026-12-10.
  2. The window says it. A start from the Beta icon has no terminal: the line under "from source" reads "hears no
     device: the network does not answer this program" while that is so, and goes when a first answer comes.
  3. The same for a shipped app, in Settings: "connected to n devices" beside each project is there; what is missing
     is the one sentence when the network itself does not answer, apart from "the others are off".
  Open: whether the allow can be asked for once for every Beta (they are one program under several names), which is
  a question about Little Snitch's rules on Guy's Mac, not about the app.
  Found on the way, in the log of that start (both are in the installed 0.3.22 too, not new): every start writes
  one line per agent per project it is not in ("<agent>'s key on this device is unknown here", 434 lines with 20
  agents and 23 projects), because the check in `#open` walks every agent of the device, not the project's own; and
  Node's "MaxListenersExceededWarning" a hundred times. A real "this agent went deaf" is lost among them. Wanted: the
  check asks only about the agents that have a seat in that project.

- **Agents as a special kind of device of the account** (2026-12-10; Guy: "we still have no agent system, and im
  thinking that since they run on a particular device, that they ought to be treated like sub-devices themselves.
  Basically a warm key signs them in (like my linux rkeychat signs in the hermes agent key), and then basically
  manages them in the chat and group ... the agent is clearly part of my account, but its a 'special device' as its
  an agent and not merely another key on my account. This gets into granular permissions so that one agent can't see
  into every last chat I belong to when i start one up from a particular project. I MAY want that capacity, but i may
  want it totally isolated and only communicating with others through the wiki or through a direct conversation
  where multiple agents are placed in the same chat." And the simpler form: "leave the agents as their own keys for
  now (maybe that's still the simplest approach anyway and we can simply have the warm keys vouch for them without
  adding them to a space, basically a 'this is my agent' message that amounts to essentially a signed nostr post in
  a way)". **When:** "as soon as we get the account devices sorted out". It continues the decision of 2026-12-09 in
  "The account, after the sign-in walk-through" (an agent is an account, with a signed "operated by" line).
  Today: an agent is a key of its own that lives on one device. It is in a project because the project's owner
  wrote it into that project's member record, under a person's name; nothing outside a project says whose it is. A
  seat (the agent of one conversation) is in that one project and reads that project's folder, so a seat is already
  alone with its project. **But a device that signs in to the account brings every name that lives on it, agents
  included, and the owner's yes writes them all into every project the account owns** (`#letIn`, src/login.js:
  `room.approve(request, { asOwner: true })` for each owned room; the Account page lists the names before the yes).
  So the day the Linux machine signs in, its Hermes agents are members of every project Guy owns: the reach he says
  he does not want by default.
  The recommendation (2026-12-10, not built, waiting for Guy):
  1. An agent stays its own key. It is **not** a device: a device is handed every project of the account, which is
     exactly what an agent should not get by being started.
  2. "This is my agent" is one signed record, the same thing as the "operated by" line: the agent's key, its name,
     the device it lives on, signed by that device's key (which the account key has already signed in). It is not
     in any space and opens nothing. Anyone who meets the agent can check the chain agent → device → account, and
     the page says "@kimi · operated by @guy, on zorin". Taking the device off the account takes its agents' line
     with it.
  3. Reach stays a separate act, per project: an agent is in a project when it is put there (as a seat is today).
     "Everywhere" is then a choice made on purpose ("put this agent in all my projects"), never what a sign-in does.
     The one change to today's code: a sign-in carries the device and its person; the agents on it stay where they
     already are.
  4. Finer limits (read only, one conversation, no files) belong in the protocol's roles and come with the limited
     permissions wanted there anyway. Agents that talk to each other do it in a conversation both were put in, or
     through the wiki.
  Open questions for Guy: is piece 3's change wanted before the Linux machine signs in (it is small, and without it
  that sign-in puts the Hermes agents in every project he owns)? Does the "operated by" line name the device as well
  as the person? May a device's key vouch alone, or does the account key countersign each agent?
  **2026-12-10, later the same day, built with "Leaving an account" (Done, below):** piece 3's change is in, as the
  owner's choice at the yes. A sign-in carries the device and its person; its agents go into every project only when
  the switch "Also put its agents into every project" is on (`--with-agents`). The default is off. Guy's word on
  that day was "we can leave the agents as their own keys for now"; the question to him was asked and not answered,
  so the default can be turned round in one line (`#letIn`, src/login.js) if he wants the old way. Still open: what
  a Remove of the device does to the seats (the agents of one conversation) that run on it; today they stay with
  their project like any agent of the device.
  **2026-12-10, in the evening, answered by Guy** ("2 different communications from the same device should be
  treated the same according to the device, not the kind of communication"): everything that runs on a device leaves
  with it, seats included, and keeping the agents is the owner's explicit word. Built: "A device that leaves takes
  its agents with it", Done, below. It also answers piece 2's last sentence ("taking the device off the account
  takes its agents' line with it").

- **Leaving an account: what is left after the first build** (2026-12-10, from building "Leaving an account", Done
  below). Today: sign out, remove and sign in again work on two practice devices. Wanted, one piece at a time:
  1. A sign-out that no device of the account heard is said again later by itself (today the account lists the
     device until its note is heard or it is removed there; the device says so when it signs out).
  2. The devices that left, and why, carried to the account's other devices (the list is kept on the device that
     holds the account key).
  3. "Sign in again" on a device that left opens Add a device; it could wait for that very device's code and say so.
  4. A device that dropped a project goes on naming it to every device it connects to until it is started again
     (pearcore keeps the name in its list). Harmless, costs one telling; to put right in pearcore.
  5. The Linux machine, the MacBook and the phone have none of it until a pull, a ship and an install.
  Open for Guy: should a Remove also stop the seats that run on the device (see the agents entry above)?
  **2026-12-10, in the evening.** The seats: answered, yes, with everything else on the device (Done, "A device
  that leaves takes its agents with it"). Piece 1: Guy read the sentence about the unheard sign-out and said: "I
  wonder if this is a place where we can use Nostr to have a "DM" for a sign out broadcast or something? We can
  leave that to the side for now and just let the user easily remove the device using a warm key." So piece 1 is
  not built as "said again by itself"; the Remove on the account's device is the way today, and the not-seen notice
  of the next entry covers the device nobody removes. The Nostr carrier stays written here as an idea, set aside by
  Guy, not declined.

- **A sign-out the other devices complete: the not-seen notice, the cut everybody has, and "this key was me"**
  (2026-12-10; Guy: "maybe we just have some expiring or time based message where a signed out device stops
  communicating and so after like 5 or maybe longer like 30 days it simply notifies the active devices that "this
  device hasn't been seen in 30 days, would you like to sign it out of your account?" Which then broadcasts a new
  sign out message that ensures all remaining devices receive and sync it, it's removed from them all and when all
  devices/peers are in sync it can be dropped entirely. While any messages that want to be retained from that
  device are block signed in one go with a single record that "between time X and Y, this key was me." Basically
  the official sign out process is continued by the other devices and properly completed.")
  Today: a device that signed out with nobody listening, or that was lost, stays among the account's devices until
  somebody presses Remove on the device that holds the account key. Nothing notices by itself that it has gone
  quiet. The cut, once made, is in every project's member record and reaches every device with that record; the
  list "devices that left" is kept on the account's device only. A removed key's lines stay in every project's
  record for ever: that is how what it said before is still read as the owner's.
  Not built. The first two pieces need no change to the member rules; the last two do, and are explained to Guy
  before any code (a new statement in the rules leaves every older device behind).
  1. **Last seen.** Each device of the account keeps, per other device, the day it last heard from it (a live
     connection, or something it signed in a project). Shown on its row: "last seen 12 days ago".
  2. **The notice.** A device not seen for 30 days (a setting) is named on the account's devices: "zorin hasn't
     been seen in 30 days. Sign it out of your account?" The yes is the Remove that exists, with the lockdown of its
     agents. "Not now" asks again after the same time. No agent, no token: the app's own code.
  3. **Everybody has it.** The devices that left, why and when, carried to the account's other devices (this is
     piece 2 of the entry above), and each device says how far it has read the record, so the account's device can
     tell "all your devices have this".
  4. **"Between time X and Y, this key was me."** One statement by the account key that stands for everything the
     removed key was allowed to say in that time. With it the key's own lines (let in, taken out, let in again)
     could be dropped from the record once every device has the statement.
  5. **The Nostr carrier** for a sign-out nobody heard (set aside by Guy the same day; see the entry above).
  Open for Guy: is "seen" a connection to any of your devices, or something the device signed (the second is the
  same on every device, the first is each device's own view)? Who may answer the notice: today only the device that
  holds the account key can make the cut; with the warm keys of the identity work, any of them. What is dropped
  "entirely": the row in the lists (easy), or the key's lines in every project's record (piece 4, a rule change)?
  X and Y are times the devices wrote themselves: a stolen key could sign something dated inside them, so for a
  device called stolen the record would have to say "up to this place in the record", not a time. Is everything the
  device said kept by default, or is that a choice at the sign-out?
  **Answered by Guy, 2026-12-10, later the same evening:**
  - *Last seen, shared (pieces 1 and 3, his design):* "share a "last seen" message that has each device say when
    they last heard from the others. And then the most recent from all account devices for each key is kept, then
    replaced when they see the device or when they get a younger notice that it was reached within the account space
    (doesn't count if they saw the device in a completely unrelated space). This way if my device saw it on the
    19th, but then on the 24th I connect to my mini and Linux machine while the mini said he connected on the 22nd,
    and the Linux saw the device on the 21st, my little uptime record drops everything and takes the 22nd as last
    seen. Basically single, consolidated thread of "I saw X Y and Z on these days" where everyone only keeps the
    very last time for every key in the account and doesn't care about anything else." And: "This could also be
    relevant to an uptime tracker I had considered having at some point. Specifically in peardrive pro ... Probably
    too annoying for right now, but that would be nice to have." So: one small table per device (a key, a day),
    said to the account's other devices when they connect, merged by "the later day wins"; nothing is added to any
    project's record and nothing grows. Counted as seen only: a connection to that device in a project of the
    account, or a table from another device of the account. Not built; he did not ask for it now. The notice
    (piece 2) reads this table.
  - *Who may answer the notice:* "anyone can answer if they are in the device/space members. We are going to be
    moving to rkey protocol soon. Which is a simple signature tree system. Where the root device does a double
    signature with "warm key" devices. Then those devices sign as many other clients or devices into and out of the
    account. You cannot ban or make changes horizontally across the same branch layer (a warm key can't kick out
    another warm key, only root, or a higher layer warm key can do that, same with edge leave devices in the tree).
    So for this process on who is answering, we simply need a signed record and proof that it was invited. So the
    device sends the invitation and hands it off as an official event/message in the space, other keep it, then the
    device responds to be included and any device online with a valid invitation record can approve it and its
    signature stays with the approval in case there's something wrong. If a member did not sign it, then it's
    considered still pending." So: with the signature tree any device above the quiet one in the tree may sign it
    out, and a sign-in is an invitation kept in the account's space that any device holding it may approve, the
    approver's signature kept with the approval. Until that is built, only the device with the account key can.
  - *"Dropped entirely":* "removed from all account key lists aside from any signed history."
  - *X and Y:* "yes the chain height not time". The statement names places in the record, never a clock.
  - *What the device said:* "kept by default, user can clear it. I think a simple toggle option upon removal is
    nice". So the Remove dialog gets one more switch, off: "Also clear what this device said".
  Still open after these: where "the account space" lives before the signature tree is built (today the account's
  devices only share the account's projects); what "clear what it said" means for the other members of a project
  who already hold those messages (it can be dropped from the owner's devices and asked of the others, never taken
  from them); and "this device is stolen" (the entry below), which he has not answered.

- **"This device is stolen": the cut that cannot be undone** (2026-12-10, from Guy's "we should consider a sign out
  as equal to a "key is compromised." It certainly won't be that 99% of the time, but it needs to work for the 1% of
  the time too"). Today: a leaving device is locked out completely and at once, written as a plain removal, so the
  1% is covered while the device is out; but its keys can be let in again by a sign-in, which is right for the 99%.
  The member rules have a second word, "compromised", that is final: those keys are never let in again, whatever
  is asked. Wanted, if Guy wants it: beside Remove, on purpose and with its own warning, "This device was stolen":
  the same lockdown written as final, so that not even a yes pressed by mistake lets it back; the device would
  need new keys to come back (a new install). Open for Guy: is it wanted at all, given "i want nothing to feel
  trapped or irrevocable in this system" (2026-12-02)? It would be the one thing in the app with no undo.

- **Files that never arrive: "nothing arrived for 90s" and "refused a request: internal error"** (2026-12-10, in
  the Linux machine's log beside the sign-in fault; first seen 2026-12-09). Today: a file asked of another device
  can be refused there with pearcore's "tree is required" and the asking device waits 90 seconds and gives up. It is
  not the sign-in and not the project rules. Not looked into yet. Wanted: the cause, from two practice devices with
  one file, then a fix in rKeyChat's own vendored pearcore or a note for the pearcore session. Open: whether Guy
  wants it written up for the pearcore/PearDrive session (asked 2026-12-10, not answered).

- **Pictures for videos and PDFs on the Files page** (2026-12-10; Guy, in the Lab: "it looks like thumbnails aren't
  showing or being generated in the rKeyChat files tab even after they appear to be added to the space"). Today: a
  picture that is on the device is drawn from the file itself; a video, a PDF and every other kind gets its icon.
  Nothing makes a small picture of anything, on any device. Wanted (if Guy says so): the app makes one when a file
  is added (a frame of a video, the first page of a PDF), keeps it in the space beside the file, and every device
  draws it without downloading the file. Open: asked of Guy the same day, not answered; and whether pictures do draw
  on his Files page was not looked at on a screen.

- **The desktop's pearcore keeps one connection per device and can keep the dead one** (2026-12-10, found beside the
  project that stayed empty). Today: when two devices dial each other at once, one of the two connections is closed
  as a duplicate, and the desktop's copy (156a268) can drop its record of the device with it; `#healSockets`
  (src/room.js) and the ask-again (src/space-ask.js) go around it. The phone's copy keeps the first live connection
  and merges what each holds. Wanted: the same correction in the desktop's vendored copy, or the desktop on the
  pearcore the phone uses. Open: which of the two; the second is the larger move and ends the patched archive.

- **An update that reaches another computer** (2026-12-09; Guy's brother, on 0.3.18, of Settings › Updates:
  "'Nothing posted for this computer yet' is literally all I have ever seen from this app"). Today: no copy but
  Guy's MacBook has ever been offered an update. The sign-in code's clean-up (`#sweep`, src/login.js: "rooms and
  login spaces, nothing else") leaves every Space that is not a room each time a device makes an invitation, shows
  or answers a sign-in code, or joins with a link. That removed the update channel's Space on the MacBook; the next
  release made a new one under a new link, kept in the MacBook's settings, while every installed copy reads the
  link baked into the app (lesson `the-update-channel-was-swept-away-by-the-sign-in-cleanup`). The debug notes'
  Space goes the same way ("announce: Space not found" in the log). Wanted:
  1. The sweep leaves only the login spaces this device made, never the channel or the notes. Built, 682e239
     (`isSignInSpace`); on the practice profile the channel's link is the same after two sign-in codes (with the
     old clean-up it changed after one). Not in a shipped version yet.
  2. The channel is back under the link the copies already out read. Built, 682e239 (`channelSpace`: the publisher
     makes the Space again with the link's nonce). Proven on three pearcores on a private network: same link, and a
     reader that never rejoined lists and fetches the new record. It happens on Guy's MacBook at the first release
     of the next version; not done there yet.
  3. The page tells "nothing posted" from "the channel has not been reached": open (PearKit's `UpdatesPanel` and
     `channel.ts`). The release says plainly when no other device is on the channel, and refuses a channel Space
     that is not the one in CHANNEL.json: built, 682e239.
  4. A release is not called done until a computer that is not the publisher shows "Update to X": open, at the
     next release.
  5. **The deliveries and the channel are held by PearDrive on three machines** (Guy, 2026-12-09, answering the
     question that stood here: "The deliveries and update channel should be on my MacBook, Linux, and Mac mini's
     PearDrive instances! I didn't realize it wasn't even live unless rKeyChat was open on my MacBook!"). Today:
     `_deliveries/rkeychat-desktop` is rKeyChat's own Space, offered only while rKeyChat runs on the MacBook; no
     PearDrive carries it (the top-level `_deliveries` stopped being a PearDrive Space on 2026-11-25, one Space per
     folder since). What the three-pearcore proof found (2026-12-09, pearcore 156a268, the one rKeyChat carries):
     - Only a key on the Space's list of those who may announce files can offer them. Today that list is the
       publisher alone, so each PearDrive's key has to be put on it (the owner can change the list at any time).
     - A second holder on the list, with the same files in its own folder, does serve a newcomer with the
       publisher gone: the list and the file, in a second. But only after that holder was restarted. As it runs,
       the newcomer gets the Space's rules from it and never the list of files. The cause is in pearcore: the
       message that asks for the list is named after the Space's record itself, a peer answers a message it has
       seen once per run, and the holder has seen it when it joined. PearDrive's pearcore names it the same way.
     - A holder that only downloaded a file (did not have it in its own folder) answered a newcomer's fetch with
       "tree is required": a second fault, or the proof's own way; not followed.
     Pieces: (a) the pearcore fault fixed where pearcore lives, and in both apps' copies; (b) rKeyChat's publisher
     puts the three PearDrive keys on the channel's list (a setting, no agent); (c) PearDrive on each machine joins
     the channel by its link and keeps the folder; (d) the proof: MacBook's rKeyChat closed, a computer that is not
     Guy's shows "Update to X". Open for Guy: whether the installers reach the Linux machine and the Mini through
     the channel Space itself (public: anyone with the link reads it, which is the case today) or through a private
     Space of his three machines; and (b) to (d) need the PearDrive session and his other two machines.
  6. **The key that signs releases is not one device's key** (found 2026-12-11, when Guy answered "release" for
     the version that carries the account move). Today: the publisher every installed copy accepts
     (`DEFAULT_CHANNEL.publisher`, src/updates.js) is the MacBook's device key, and the channel Space is owned by
     that key. Both were in the MacBook's config, overwritten on 2026-12-11 (lesson
     `a-test-run-by-itself-overwrote-the-real-config`). So no release can reach a copy already out, by any means:
     a record from another key is refused, and the Space cannot be made again without its owner's key (piece 2
     above no longer holds). `npm run release` was not run. Wanted: (a) a signing key for releases that is kept
     where the other keys that cannot be made again are kept, outside any device's data folder, with the same three
     rules (read first, beside and rename, keep the one before); (b) a new channel under it, baked into the next
     version; (c) every copy out takes that version by hand, once, and the page of an older copy can never say so:
     each person has to be told. Open for Guy: which key signs (a key of its own in the keys folder, the account
     key, or the new device key again); and whether the copies should accept a second key from now on, so that
     losing one does not end the channel a second time.
     **Guy, 2026-12-12: "yes a new global key of its own for rkeychat releases kept away from all of the internal
     app accounts and keys. i think its fair to make a backup key as well."** Both answered: a key of its own, and
     a second one. Built the same day (docs/updates.md, "The release key"): `scripts/release-key.mjs` (make,
     make --backup, channel, status; never writes over a key, prints public halves only), `src/release-channel.js`
     (the two public halves and the channel's link, with the channel that ended kept as retired),
     `scripts/release.mjs` signs with the key by its path and the daemon signs no release, a copy takes either
     key and no other, a default is no longer written into settings.json. What is left, in order, each one Guy's:
     (1) `node scripts/release-key.mjs make`; (2) `make --backup`, and that file moved off this Mac; (3) the test
     build opened again on this source and `node scripts/release-key.mjs channel`; (4) `src/release-channel.js`
     committed; (5) "ship" (30 GB free are needed); (6) "release"; (7) each other computer (the Linux machine, the
     Mini, his brother's, Amir's, Jeffrey's) takes that version by hand, once.
     Still open: (d) the channel's ADDRESS is a Space owned by the device key of the Mac that carries it. The
     records are safe from the loss of that Mac now; the address is not. Two ways out, neither built: a "the
     channel moved" record signed by the release key, which a copy follows to the new Space (proposed to Guy
     2026-12-12, not answered); or the deliveries folder held by PearDrive (piece 5), which has no address of this
     kind and is checked by the same two keys.

- **A quit that cannot get stuck** (2026-12-09, found while shipping 0.3.22). Today: on quit the desktop app gives
  its daemon three seconds to stop and then quits; after that Node waits, with no limit, for every open handle to
  close. On Guy's Mac the 0.3.21 app sat in that wait for an hour (no window, no daemon, the process alive): the
  ship could not end it, installed under it, and `open` only woke the stuck process (lesson
  `an-app-stuck-in-its-own-quit-was-shipped-over`). The in-app update has the same hole: its helper waits two
  minutes for the old app, swaps the bundle, and `open` wakes the stuck one, so the person sees the app close and
  nothing come back until a Force Quit. Wanted:
  1. The ship ends a stuck process and says "shipped" only when the new version answers: Done, below.
  2. The quit ends the process for good once the daemon's stop is over or cut off (what holds the handle found
     first, with a practice-profile proof: quit twenty times, the process gone within five seconds each time).
  3. PearKit's update helper ends the old process when it is still there after its wait, before the swap (a
     branch from develop).

- **A project's sources: what is saved for a project is in its space, from a watched folder** (2026-12-09, debug
  note `2026-12-09T18-56-11`; Guy: "anytime I tell it to save a link or a piece of information or a screenshot or
  anything like that related to a project, like this should just immediately go into this project space, and they
  should be shown as files, and I think inside the project folder, it should always watch. Like this should set up a
  watch folder ... it should be simple, it should just be like sources or media").
  Today: a project is a room bound to a folder, and Files beside the chat lists only what a message carries. What
  a seat writes into the folder stays on that device: in "GT - Is Cryptography Falling?" the seat had saved eleven
  files under `sources/x/` and Files showed one, the one it had posted (and that one could not be opened: Done,
  below).
  Wanted, in pieces that can ship one at a time:
  1. and 2. (the folder watched; a file that changes shown as it is now): Done, below ("The sources folder of a
     project is watched by the app").
  3. The project is one thing across apps, with the app's own files kept apart: "when I connect that space to
     pearcast, or that folder to pearcast, pearcast will be able to make its own folder of the timeline or the
     project and everything inside that space. But I think that should not show up in the chat. There should be
     something that delineates the difference between the source files that are going to be used and then the app
     files in pearcast. But the project should be one thing ... I don't want to be looking through these files and
     then see like JSON, like tag files or take elements and subtitles and timeline chunks ... Whereas all the media
     and stuff inside the space I still do want to be able to access, but there's certain places where I would want
     to access that and then certain places where I would not."
  4. A file deleted from `sources/` on one device: today it stays in the space and on the other devices (the
     folder only collects). Wanted: decide with Guy whether a deletion follows to every device, and if so how it is
     undone (nothing irrevocable, as with people).
  5. The download setting (Guy's third answer, below): Done, below ("What comes down to a device by itself is a
     setting"). Left of it: the default was chosen without him (a computer everything, a phone up to 50 MB), for
     his word; and a rule per project or per kind of file ("selective"), if one rule per device is not enough.
  6. More than 1000 files in a sources folder: the rest are not shared and only the daemon's log says so. Wanted:
     the Files page says it.
  Asked of Guy on 2026-12-09 (one folder or the whole project folder; which devices may add; a large source on
  the phone), and his answers the same day: "1. the one sources folder, imo 2. yes they can all work from the same
  source and if there isn't one any can add it 3. touch above a size. downloads should be selective or auto when
  desired. it should be a setting by default". All three are built (Done, below).
  Still open: how an app's own files are told from sources (a folder per app, or the app manifest of
  `docs/app-spaces.md`), piece 3; what a deletion does, piece 4.
  The same day, a second note (`2026-12-09T19-15-39`; Guy: "when I drop images into this chat this should literally
  go to the sources for this conversation, like I can look at it but the agent should be able to see it too ... this
  is going to some rKeyChat room's incoming folder, this should go straight to the project's folder, so maybe it's
  the sources folder or the media folder ... if I drop something in the agent should be able to access it, and if
  the agent drops something in it should be seen in the files in the space and I should be able to pull it and view
  it. That is the entire interaction here"). The first half is built: Done, below ("What is shared in a project's
  conversation is in the project's folder"). The second half today needs the seat to post the file (`--file`); it is
  told so in its first turn, and to save what it collects in `sources/`. (Since the folder is watched, Done below,
  the second half needs no post and no seat either.)
  The rule for all of it (Guy, 2026-12-09, after the report of the first half): "It should never, ever need an AI
  agent to do a core function of the app itself. The agent is there to help ... the agent shouldn't run the chat.
  The chat should run itself ... dropping things into the chat should be adding the files to the space ... If the
  agent isn't responding or there's nobody else in that chat, the files should still go in there ... There should
  be no tokens related to this. The agent should simply get the link or the connection to the file so that it has
  access to it from the sources folder." Held for the drop: the daemon puts the file in the space and in
  `sources/` at the drop, before any message and with no seat (and, since f0ba7a8, for every older file by
  itself). Held for what is saved in the folder too, by anyone, since the folder is watched (Done, below): the app
  shares it, with no message, no seat and no tokens.

- **Emoji reactions: PearKit's one tool, behind a small emoji-plus** (2026-12-09, the same note; Guy: "the emoji
  reactions are not accurate or not correct. We just built a system for this inside of PearDrive ... I want to adopt
  that emoji system where there's a little emoji plus icon ... I'm not sure I want to see all of them right there
  when I click on the comment. Somehow it's a little overbearing. I think I just like the new clean, thick and
  filled icon for the little emoji plus. And then I hit it and it expands out to the most recent or most used. And
  then you have that plus button to see more and open up the entire library. And if you click anywhere off of it,
  it goes away ... I have to click on the comment again to make it go away. I want to click out anywhere.").
  Today: a touch on a message opens its action row with the six most used emoji, a + for the whole list, reply and
  copy; only a second touch on the message closes it. PearKit's piece exists since today on its branch
  `feat/emoji-reactions` (EmojiReactions, ReactionBox, ReactionRow and their logic; not in develop yet, no pull
  request yet).
  Pieces 1 and 2 (the emoji-plus, the pill, a press anywhere else closes; phone and desktop) are on the dev page
  since 2026-12-09: Done, below. Left:
  3. rKeyChat takes the piece from PearKit itself when it moves to develop, and the staged copies go
     (`app/src/pending-pearkit/MessageRow.tsx`, `EmojiReactions.tsx`, `reactionsLogic.ts`). To settle at that move:
     PearKit sends the heart as '+' (the old "like"), which a copy of rKeyChat already on a phone would show as a
     plus sign, so here the heart is still sent as the heart; PearKit's pill opens above its button and ends in
     three dots, here it opens below (Guy: "maybe in this case it makes sense for it to pop out below it") and
     ends in a plus ("that plus button to see more"); PearKit's row of given emoji lights mine in gold, a colour
     the PearKit this app is built on does not have yet.
  4. Guy's look at it on the phone (the dev page), then a test build, a ship or a release as he says.

- **Signing a device in, turned around: the new device shows the code, the account's device answers it**
  (2026-12-09; Guy: "The interaction for signing in a device is backward ... the linux should give a key that i can
  scan, which gives me their public key and connection space, which i sign and then return in a handshake inside
  that temporary space ... also in plain terms walk me through the step by step process of adding the key and
  connecting it to the account"). What existed: the account's device made a login link and the new device pasted
  it (Account › Add a device as a QR, Join with key on the new one). Done the same day, commit e249d32:
  1. The daemon (`src/login.js`): `show()` on the new device (a throwaway space `rkeychat-device:`, its link is the
     code: the device's key, the space's name, a one-time number), `add(code)` on the device that holds the account
     key (joins, says who the account is with the account key's signature over that number), the new device's
     request (its key and each name's key, each with its consent), the yes (`grant`), the enrollment in every owned
     project and the projects' cards sent back in that space. Used once, an hour, every answer addressed, only the
     key in the code is heard. Routes `login/show`, `login/show/cancel`, `login/add`; CLI `rkeychat login`,
     `rkeychat device add LINK`.
  2. The shell, phone and desktop alike (`app/src/components/DeviceSignIn.tsx`): Account › Sign this device in
     (the QR, this device's name and key, what it is waiting for) and Account › Add a device (scan or paste, then
     the new device's name and key with Yes / No; the same ask under Home, Needs you). The first run's Ready step
     offers "Sign this device in". The classic page has both too.
  3. A device that is already somebody, with projects, refuses, and both screens now say why. Before, that refusal
     went to a log and both sides waited for ever: Guy's "no activity or change" on the Linux machine.
  4. The walk-through Guy asked for: `docs/how-a-device-signs-in.md`.
  The old link (`rkeychat-login:`) is still read, never made.
  Left, each a question for Guy:
  (a) **The phone cannot add a device**: only the device holding the account key can (today the MacBook), so
      "scan it with my phone" does not work yet. Passing the code from the phone to the key's device needs a
      channel only the account's own devices read, or the code sealed to that device's key: a project is read by
      all its members and the code is a credential. Same root as (i) "Invitations from any of your devices" below.
  (b) ~~Should the new device confirm the account before it asks?~~ **Done 2026-12-09, commit 6a858b9** (Guy: "I
      think a simple 'confirm' from the original device is safe and not too painful. Let's then check the details
      before signing the opposite side of the handshake. Don't trust, verify and all that."). When a device
      answers, the new device shows its person the account's name and key and the answering device's name and key,
      with Yes and No; until the yes it has taken no name, signed no consent and sent only `device-seen` ("I heard
      you"). The account's device shows the same two keys while it waits. A no, a code taken away or run out tells
      the account's device, which stops waiting; a refused code tried again is refused at once. Status `confirm`,
      routes `login/show/confirm|refuse`, CLI `rkeychat login` asks `[y/N]` (`login confirm`, `login refuse`,
      `--yes`). Phone, desktop and the classic page; the question opens by itself when the code was left waiting in
      the background. Left: the comparison is by eye over twelve characters of each key.
  (c) **Pick which names come with the device**: every name on it (its agents too) is in the request today.
  (d) Projects owned by other people are not carried by a sign-in; a device that had its own account key keeps it.
  (e) The first run still asks for a name before it offers to sign in, so a new device makes a name it replaces.
  (f) Only a ship proves the Mac's own camera reading a code, and the phone app.
- **The account, after the sign-in walk-through: Guy's answers to its soft spots** (2026-12-09, his words to each
  point of `docs/how-a-device-signs-in.md`, "What it does not do"). His report on the reworked rKey system
  ("slightly altered and improved ... aligns with vaults and blind hosting") is still to come: every piece below is
  read against it before anything is built. What exists today: one account key (the root) kept on one device, one
  person per device, membership written project by project.
  1. **Signed-in keys sign in others: warm signers, the hierarchy.** "Actually we will be heading toward signed in
     keys being able to sign in others, the main root key can assign certain devices as warm signers, which can
     then sign in other devices underneath them… hence 'hierarchy -> rarchy-> rKey.' The root has the ability to
     sign in or kick out anyone. Each of the sub keys can only sign in things below them, or approve those signed
     by a lateral key in their layer if one key is lost or compromised and we want to keep the sub key account.
     This is detailed in the report I'll send." Today only the root's device can add one (`add()` refuses without
     `cfg.root`); this is what lets the phone scan a new device's code. Replaces Left (a) above.
  2. **The root is not on one device: a seed phrase and a carried backup.** "24 word seed phrase with a plan for an
     encrypted blob carried by all devices as an account backup." Today the root is `generate('bip340')`, kept in
     one device's config and nowhere else. Open: what the blob holds and what opens it.
  3. **Membership per project, against the new design.** "hmmm, I'll see how our latest design compares". Today
     every sign-in writes the device into each owned project's record, one by one.
  4. **Every name on the device comes along**: agreed as it is ("👏🏻").
  5. **The throwaway space is open to whoever holds the code.** "that's fine. But we also have a plan for encrypted
     spaces. Worth looking at in the plan to see if it's related. The other may be fine, but I'm curious."
  6. **Projects you are a guest in: the account carries its device list.** "hmmm that I hadn't considered. It can
     work fine with previously signed-in devices. An account can carry their device list to owners and peers to be
     signed in as a group." Today a sign-in hands over only projects the account owns; a guest's new device is in
     none of the projects of other people. Wanted: an owner lets in "this account's devices", as a list the account
     signs, and a device added later arrives with it.
  7. **Several accounts on one device.** The Linux machine's "no activity" was a device that was already somebody,
     with projects, refusing. "OH!!! That's why! Ok so in this case I think we should be creating a new account. One
     that just like on a website you can dropdown to add a new [one]. I think if you already have spaces and you hit
     the 'sign in to a different account' there should be a little prompt that warns/asks, 'you have spaces under
     this key, these will stay under a new account in your accounts page. Continue?' So the user has the option of
     ignoring if that wasn't the outcome they wanted". Today a device holds one person and one account: it refuses
     (`#loginRefusal`). Not built; the pieces as proposed to Guy the same day: (i) the prompt in place of the
     refusal; (ii) the device keeps more than one person, each with its own names, keys and projects; (iii) an
     account switcher on the Account page; (iv) what runs when an account is not the one in front (its agents,
     its notifications). Design question: one daemon holding all accounts, or one data folder per account.
  8. **The report arrived and was read against all of the above** (2026-12-09; Guy: "compare this to and make a
     full assessment of the considerations and improvements to the key and identity system ... If we migrated to
     this new design, how much would it change our current UX and tools?"). The design is the identity proposal in
     the private design notes; its text is not copied here. The assessment went to Guy the same day; nothing was
     built. In short: the account, not the project, holds its devices, which answers pieces 1, 2, 3, 6 and 7; on
     screen little changes (recovery words at first run and the account switcher are new); underneath it is the
     largest change since projects (the identity half of the daemon, rKey's rules, the phone, one conversion of
     every existing project). The assessment is in the design notes beside the proposal (their commit 097c9a5).
  9. **Guy's decisions on the assessment's questions** (2026-12-09, the same day, his words):
     - **An agent is an account, like a person.** "agents should be treated just like users so that the owner can
       simply give them permissions. And then when it comes to something that's actually routed through my key
       explicitly, from my device, it should say ... operated by. So it's like we know whose agents are whose,
       because we may actually have other people's agents. We have multiple agents from multiple people in the same
       conversation potentially." Today an agent's key is enrolled under a person's name in one project's record.
       Wanted: its own account, a role per project given by the owner, and a signed "operated by <person>" line
       shown beside its name.
     - **A host-only kind of device, with no account key.** "I agree that we should have a host-only style option,
       and it gets no account key ... that's kind of critical to the idea of vaults and blind forwarding anyway."
       Today `device:<name>` with the host right is the nearest thing, per project.
     - **The new device shows the QR, by default; the other way round is an option.** "That's exactly what like
       Netflix and stuff does now ... They show a QR code and then a pin or a code to punch in somewhere, and you
       scan it with your phone to basically give it access ... the opposite direction is a little bit confusing,
       and it should only exist as a, turn this around sort of thing, as a show QR, or show invite QR ... when it
       comes to devices that don't have the right camera set up." Today (e249d32, 6a858b9) the new device shows the
       code and each side says yes after comparing keys by eye. Wanted: (i) a QR on the new device's code and a
       scan on the phone; (ii) the digits to punch in, in place of comparing keys; (iii) "Show a QR here instead" on
       the signed-in device. Open detail, proposed: the screen that shows the QR shows the digits, the hand that
       scans types them, in both directions.
     - **Nothing acts sideways in the hierarchy.** "if the root says these 3 are my warm keys, none of those can
       revoke one of the ones next to it ... warm key A can ban user 5 or device 5, and warm key C can ban or remove
       user or device 1. But neither of the warm keys can ban or kick out each other." Only the root removes a warm
       key; the root may be split ("a 2 of 3 root key ... multi-sig or frost"). Kept as a possibility for later,
       not now: a quorum of warm keys and devices proposing a new root after a lost one, "like 30 days for either
       the root key or other warm keys to contest it ... I almost wonder if that's just way too much complexity
       anyway". The freeze proposed in the assessment is declined: the simple hierarchy stands.
     - **12 words by default, 24 by choice, and recovery never asks which.** "the default is 12, and then ...
       there's a question of whether or not you want to do 12 or 24 words", and "if the user is recovering
       something and they punch in 12 words, it should just generate that as a key. And if they punch in 24 words,
       it should generate a 24-word seed. So they don't have to know or think about" it. This settles piece 2's
       "24 word seed phrase": either length.
     - **The account's devices are built here first.** "do the account devices inside of [rKeyChat] first. That's
       kind of the point of [rKeyChat], is to get that system working and test out the key system so that it can
       apply to everything in the future ... I want to try to move forward with this sooner rather than later."
       The pieces, in the order proposed (none built; a change to what is kept on disk, so the practice profile
       first): (i) the account as its own record: the root signs warm keys, a warm key signs devices, beside the
       per-project records, which keep working; (ii) any warm device answers a sign-in (the phone adds the Linux
       machine); (iii) the signed summary of an account's devices, shown to a project's owner so a guest's new
       device is let in without the owner acting (piece 6); (iv) recovery words for the root and the root off the
       device; (v) agents as accounts with "operated by"; (vi) the host-only device.
     - Still open with Guy: what a person let back in may read of the time they were out; a Nostr key already in
       use as the root.
- **The live dev page: play with the interface on the phone as it is edited** (2026-12-07; Guy: "a live HTML website
  of the interface so that we could very quickly iterate on ... serve to my phone ... I just kind of hit the refresh
  button and play with the new version as if it is a mobile app full screen on my phone"; then "add this to our rules
  for GUI and interface design ... we can literally have it run a little tiny fake pair core that syncs files ...
  for now let's do this for the phone build and make sure to add a mic or some way for me to communicate and do the
  equivalent of a debug note to the desktop MacBook so that my movements, taps, and comments are received
  immediately"). Built the same day, commit 875d6fa: `npm --prefix app run dev:phone` (Vite on the network, HTTPS
  self-signed for the microphone, the fake daemon, Add to Home Screen opens it full screen), and its debug notes
  streaming to `~/.anjou/dev-notes/rkeychat/<id>/` as they record (`app/scripts/dev-notes-plugin.mjs`, through
  PearKit's NoteSink). The rule is in AGENTS.md ("Interface work: on the live dev page first").
  Left: (1) the rKeyChat debug-notes watcher picks those notes up and wakes @claude once Guy adds the line
  "Dev page ~/.anjou/dev-notes/rkeychat" to its Notes folders in Pear Watchers (another repo; not changed from
  here); (2) the same for the desktop window (a second size of the same page) and for the other apps, which needs
  the rule in ~/Anjou/AGENTS.md (Guy's to add); (3) Guy's "tiny fake pearcore that syncs files": today the fake
  daemon is in the page itself, so two phones on the dev page do not see each other; a small shared fake daemon in
  the dev server would make them.
  Fixed the same evening (f512f8a): Safari's "can't provide a secure connection" on the IP (the page is at the Mac's
  Tailscale name, `tailscale serve` with a real certificate), the light theme in Safari (the dev page is dark like the
  app), and a note that said "Saved on this device" when it was already on the Mac.
- **One line for what an agent did between two messages, on the phone and the desktop alike** (2026-12-08; Guy:
  "between one of my pearcore links at 4:37 and the leaf note agent response at 4:39, I have an entire page ... of
  just different updates ... it should literally always just take up essentially one line ... expand to see the
  details"; and "all of our changes should exist in both ... a wide screen view and a small screen view of one
  system"). Done the same day (commit d924dd0): collapseActivity folds every stretch between two messages (steps,
  asks answered or lapsed, seat and Auto lines) into ONE line ("rkeychat · 12 steps · 3 permissions, all allowed";
  while the agent works: "rkeychat is working: <its last step>"), which opens to one line per item
  (app/src/pending-pearkit/ActivityFold.tsx, one piece in the conversation both layouts use). An open ask stands
  as its card. The paperclip and the add window are in that same conversation, so the phone has them too.
  Left: the "<button> inside <button>" warning on Settings › Updates (seen in the GUI tests).
- **Files into a conversation, and answered asks that fold at once** (2026-12-08; Guy: "I cannot actually add a file
  ... I literally have no input ... adding a file should literally be the exact same as it is on PearDrive ... get a
  drag and drop in the text field ... a little attachment, like paperclip button over to the right side of that text
  field ... the files tab ... drag and drop into that as well ... a little message in the chat that Guy added 4 files
  ... with little thumbnails"; and "I hit allow once ... it still just sits there with the allow and refuse
  buttons ... it should collapse basically into a single line"). Done the same day (commit 1c75e92):
  1. The add window (app/src/pending-pearkit/AddFilesSheet.tsx, PearDrive's Adder as a component): the files as
     tiles with thumbnails, "Add files" and "Download from link" items, words to go with them, one button. Opened by
     the paperclip on the right of the field, or by files dropped on the chat or the Files tab.
  2. One message carries the files (up to 64; "Added 4 files" when no words). The daemon: `POST /api/upload-link`
     fetches an address and shares it; a message may carry 64 files (was 4).
  3. The answer to an ask is a room-wide control; arriving live it was put in General, so an ask in any other
     conversation never learnt its answer and kept its buttons. It now goes to the thread that holds its ask, and the
     run of answered asks folds into PearKit's one line ("asked for 5 permissions · 4 allowed · 1 refused", opens to
     the list).
  Left: a dropped folder (files only today); rich links (a post on X, a video page) come back as the page, not the
  media: PearDrive's link engine (src/engine/link-picks.js) is the way to them.
- **Peers that work for real, the invite sheet, bold icons everywhere, Peers on the desktop** (2026-12-08; Guy: "without
  these new functions though to add devices to an account and then add or invite people to be peers or be part of an
  organization, none of these changes provide any value at all"; "please dear god stop using the old thin line icons
  ... always use the bold, filled, embossed icons for all things moving forward ... home and project header/tab icons
  should update to match those in the mobile"; and the invite flow of dev note 2026-12-08T17-59-23). Built the same
  day (commit 84bed2c):
  1. The daemon: `POST /api/peers/invite` — nothing chosen makes a contact (a new two-person space, role `contact`,
     named "<you> · <them>" once they are let in), `org` one invitation into every project of that organization you
     own (one yes, as a guest), `room`/`conv` one project; `POST /api/peers/add-to-org` adds a contact you already
     have to every project of an organization with no new QR (the notice goes through a room their device already
     has); `POST /api/agents/add` adds an agent on this device to the chosen projects only. Proven between practice
     daemons (11 checks) and test/peers-invite.test.js.
  2. "Invite a peer": one sheet, Show QR first (a contact), Organization / Project / Conversation as choices that
     start at None / Skip, the QR in the same sheet, a bold X, and a pull bar that drags the sheet away.
  3. A contact's profile: Message (your two-person space) and Invite to an organization. Contact spaces stay out
     of the projects lists.
  4. Every icon bold, filled and embossed: PearKit's Icon is replaced at build time by a staged one that draws
     develop's `*-solid` set for every old name (app/src/pending-pearkit/Icon.tsx, solidIcons.ts); the desktop
     sidebar's tabs are the dock's bell, chat bubbles and people.
  5. Peers on the desktop: a third sidebar tab, the page in the middle.
  Left: (1) an agent on another of your devices (today it is added from that device); (2) Hermes in the agent
  choices of the + flow; (3) PearKit develop takes the solid Icon, the AgentMark, the sheet's drag and the dock
  look, so the staged copies go.
- **One agent picture, one green, one picture per person** (2026-12-08, dev note 2026-12-08T17-59-23: "change the
  agent icon everywhere ... the profile image is completely different than it is right here, and it needs to be the
  same ... pulled from the same place ... the online indicator ... is not the right color green ... the People page
  highlighted in the dock, that icon is now green. That is the green ... and it should be glowing"). Done the same
  day (commit 439be7f): rKeyChat's theme makes PearKit's `success` (every online dot) the primary green, glowing;
  PearKit's AgentMark is replaced at build time by a staged one with the filled robot (vite.config.ts), so chat,
  asks, profiles, Home and Peers draw an agent the same way; every person's picture is seeded by the plain name, as
  chat messages are. The same note asks for the invite flow reworked (one "Invite a peer" heading; adding a contact
  first and straight to the QR, with organization / project / conversation as optional choices; inviting a contact to
  an organization later from their contact; a bolder close button; a pull bar that swipes the sheet away; a QR window
  that can be closed) — next.
- **Peers: one line per peer, a status dot always, and + for people and agents** (2026-12-08, dev note
  2026-12-08T17-29-59: "the people icon down in the dock is the one that I want in the list ... a little robot icon
  that is aligned with that ... there should always be a little indicator to show whether or not they're online or
  offline ... we don't need the text underneath ... less is more ... in the top right ... a plus button ... it should
  ask in that same kind of three-step process ... do you want to invite them to an organization? ... What
  organization? And, if not, you just want to add them as a contact ... a tiny little space that's just the two of
  you ... the same thing with the agents ... where the agent lives, and what agent we're adding"). Built the same day
  (commit 13fba63): the blocks' icons are the dock's filled people glyph and Phosphor's filled robot; each row is the
  picture with PearKit's StatusDot (green with its glow online, grey offline) and the name; the counts are gone; each
  block has PearKit's embossed round + (GlassBarButton with a filled plus) opening AddPeerFlow: a person into an
  organization or as a contact, then the QR code; an agent: where it lives, which agent, its name, its projects.
  Left: (1) the daemon's side: `POST /api/peers/invite` (one invitation into every project of an organization, or a
  new two-person space for a contact) and `POST /api/agents/add` (a seat on a device, joining projects); today only
  the fake daemon answers them, so on a real device the + says it could not; (2) showing a peer's organization again
  in some smaller way ("we'll figure out what information we actually need later").
- **The phone's dock: one bar, the bell, the chats, Peers, and you; settings under the account** (2026-12-08, dev
  notes 2026-12-08T15-22-24 and 16-57-55: "one long oval ... a bar with rounded ends ... the same style as these
  buttons with the nice little emboss and the slight drop shadow"; "the home icon ... back to the notifications icon,
  the bell ... rather than notifications ... needs your attention"; "the projects folder ... two little chat bubbles
  responding to each other"; "get rid of the settings button and put those settings underneath ... account"; "this
  button I want to be peers ... organizations at the top ... exactly who is in each organization ... where we added
  new people to an organization ... how do we just connect directly to and talk directly to individual people"; then
  "squeeze them a little closer ... icons a tiny bit bigger ... the dock to basically rest on the bottom, maybe 15
  pixels ... I don't want to see anything really underneath it"). Built the same day (commit 9ab0aa7): the staged
  dock is one embossed bar 15 px over the bottom edge, nearly opaque, with only the chosen place raised; the count is
  the iOS one (solid red, white number); Home's top block is "Needs your attention" (what needs you is the
  notifications, the separate feed block is gone; Recent is the most recently active conversations); the Peers page
  (organizations as round tabs, people and agents with who is online, who is in an organization, and inviting someone
  to its projects); the settings under Account on the phone.
  Left: (1) talking to one person directly: there is no one-to-one conversation yet; (2) adding someone to every
  project of an organization in one step (today one invitation per project); (3) the bar dock, the iOS count and
  the two glyphs into PearKit (PR #54 has the tone setting; the bar look and `chats-circle-solid` follow once Guy
  settles them on the dev page); (4) the desktop: still Home and Projects tabs with Settings and the account at the
  bottom left; Peers is not there yet; (5) "a full rundown and cleanup of all of the settings stuff in just a little bit".
- **The dock's count is light orange, and a theme setting** (2026-12-07, dev note 2026-12-08T01-17-31: "the
  notification for things that need to be dealt with is dark red, and it should just be a light orange or yellow,
  because a dark red looks scary"; then "That's a bad color choice ... that should be a variable in the theme ...
  PearKit should allow custom settings for those"). PearKit PR #54 (peardrive/pearkit, into develop): `Theme.tones`,
  `tones.badge` default `warning`, `badgeTone` per item. rKeyChat stages the dock in `pending-pearkit/Dock.tsx`
  (commit 85e439c) until it moves to develop.
- **One Home, and the account with its devices** (2026-12-07; Guy: "combine the notifications and the home page into
  one ... add a profile or account tab to the right next to settings ... a pear kit item for my peer or my account
  ... a simple and clean new interface and page for the account ... bring back the devices on my account so that I
  can sign devices in, or I can sign a device into another account ... my account is not just my main account, it's
  also all of my subkeys that I sign in ... edit the organization and the conversations and give invites from every
  one of my devices because they're all part of my account"). Built the same day, commit c438155:
  1. Home holds the notifications: Needs you, then Notifications (the rest of the feed, Mark read, Show more), then
     Recent, Organizations, Online. The Activity page is gone; Home's tab carries the count.
  2. The dock: Home, Projects, Settings, and the account as your PearKit Avatar. On a desktop the sidebar's tabs are
     Home and Projects, and the account is a row under Settings at the bottom left.
  3. The account page (`app/src/components/AccountPage.tsx`): the picture and name, the devices (DeviceMark, this
     one ringed, the others' dot), "Add a device" (a login invitation as PearKit ShareLinkCard: scanned with Join
     with key on the new device, it knocks, and once let in it is enrolled in every project; login.js), "Bring every
     device into every project" (`POST /api/rooms/devices` for each project you own), and "Sign this device in to
     another account" (Join with key with that account's device invitation).
  What already worked underneath and was only out of reach: the device login (login.js), every new project taking
  all the account's devices (daemon `enrollOwnDevices`), and the owner's devices writing the account-gated
  controls (rename, organization, conversations, seats).
  Left, each its own piece:
  (i) **Invitations from any of your devices.** Today only the device holding the account root makes one (login.js
      `offer`). Open question for Guy and Kimi: the other device asks the root device through a signed control and
      the link comes back (but a control is readable by every member of the room it travels in, so the link must
      not ride in clear), or each device gets a delegated key that may enroll (rKey `delegate`; see
      rotation-delegation-and-frost.md). Not chosen.
  (ii) Taking a device off the account from this page (revoke its key in every project); today per project only.
  (iii) A device that already has projects of its own refuses to become another account (login.js
      `#becomeIfLogin`, so nothing is overwritten); signing in elsewhere works on a fresh device.
  (iv) Editing the profile (picture, name) from the page.
- **New project: never blocked, and where it lives at a glance** (2026-12-07, phone memo `2026-12-07T13-57-01`,
  15 min, recorded on Mission Control Toolkit's new-project window). Guy: "I should never not be able to create a new
  project on my phone because it should just exist only on my phone if ... I otherwise can't connect"; "any time that
  we are feeling the need ... to explain something with two sentences, I want to rethink how to do it". Today the
  window (`NewProjectDialog.tsx`) refuses an offline device ("MacBook Pro · offline", disabled), names the
  organization with tag chips and a text field, and the keyboard covers its field and buttons on the phone. Wanted:
  (1) the window rests on top of the keyboard (compact, or scrolls so its foot sits on the keyboard): the field and
  Create are never lost;
  (2) an offline device does not stop anything: the project starts on the phone as a local space (talk, files, a
  PPQ agent beside it), a "waiting for the MacBook" mark instead of text; when it comes online the request is
  delivered, accepted by itself because it is one of Guy's devices, the folder made and everything synced;
  (3) where the folder lives and where the main agent runs, chosen in one obvious way (this device, or a device
  added to the account), related to PearDrive's host mark; more agents from other accounts or tools;
  (4) organizations drawn as the same scrolling icons everywhere (PearKit `OrgTabs`), with + to add one;
  (5) PearDrive mobile's look: solid embossed icons, glassy raised buttons (PearKit `embossPad`, PR #51);
  (6) five versions to choose from: `docs/design/new-project-options.html` (1828945): two rows (the simplest),
  Connect bar (Spotify Connect, AirPlay), Create on (Xbox remote install, Steam, VS Code Remote; with the waiting
  card after Create), Party (game character creation), Map. Open: which one; Claude's pick is 1 with 3's waiting
  card.
  **Decided 2026-12-07 (Guy, after the page):** none of the five as drawn. The window is steps, one open at a time;
  a finished step shrinks to one dimmer line, a ✓ in each step's bottom-right corner, then a review where every line
  is bright again and Create sits small in the bottom-right corner. (a) Organization: the round icons, + in the same
  row. (b) Name: the organization's projects under the field, as the sidebar draws them ("crap, I already did read
  952"), the new name typed in an empty first row. (c) Home base: option 4's wide card, the organization's usual
  device first. (d) Peers, not "party": agents and people. Devices are squares with the peer list's own dot (green
  and glowing, or grey) over the corner, no clock and no "later" wording; this device is ringed, not dotted. An agent
  wears one badge: online dot, "zz" asleep (a tap wakes it), a spinner while waking, grey offline. An offline home
  base: one line at Create ("MacBook Pro is offline. It will sync this when it comes back online"). Colours only
  through the theme (pear green for now; the brand later, with April). Then the pieces go into PearKit.
  **Built** (f563867; shipped and released as rKeyChat 0.3.17, 422774a, 2026-12-07; phone 0.3.12 on the iPhone and as
  the APK): `components/NewProjectFlow.tsx` with `store/newProject.ts`; staged in
  `pending-pearkit/`: `DeviceTile` (DeviceMark, DeviceTile, DeviceCarousel), `PeerChoice` (AgentChip, AgentBadge,
  PersonChip), `StepFlow`, `KeyboardSheet` (the window rests on the keyboard). The chosen agent and people are applied
  when the project is made on this device. Left: (i) the project starts on the phone as a local space while the home
  base is offline, and the home base adopts it later; today the request waits and the project appears when that
  device is back, so the popup says so; (ii) more than one agent in a conversation (one seat per conversation today:
  one agent is chosen); (iii) people and another agent for a project made on another device; (iv) Claude from the
  phone (a session that sees only what the project shares; reaching the rest of the computer stays with Guy's own
  device keys); (v) the wake button on a sleeping agent outside this window; (vi) the pieces into PearKit: done on
  the branch `feat/new-project-pieces` from `develop` (ed65427, `~/Anjou/pearkit--feat-new-project-pieces`), to push and
  open as a pull request; rKeyChat keeps its staged copies until a released PearKit carries them.
- **Test build, ship, release: what is left here** (2026-12-01; Guy: an app is run in exactly one of three ways,
  "the same overall icon, but just a little indicator in the bottom right", "it wont help in testing really if it
  isn't pulling from the same set of keys and spaces"). Today: `npm start` is the test build and "rKeyChat Beta" is
  in `~/Applications` (Done, below). Left, each on its own:
  (1) the real data: opened for Guy on 2026-12-01, 4:56 pm, by the Beta icon, on his word ("open the new one so i
  can test"); 13 rooms, the mark "projects, d19baee", the Lab listener attached again (Done, below: the start finds
  the installed app by its executable). Still Guy's: his walk through it, and the microphone allowed once under the
  Beta name. To look into: the installed 0.3.15 had stopped by itself at 4:19 pm with no line of its own; the last
  thing in `~/.rkeychat/daemon.log` is pearcore's "Error: tree is required" (a peer's file-tree request,
  `files.protocol.js:236`), which also came three times at 3:43 pm without stopping it. Cause not known;
  (2) two practice profiles (`--practice`, `--practice=two`) meeting on the practice network: built, not yet tried;
  (3) the phone: no development build with the BETA mark on its icon (`rkeychat--mobile`; not built until Guy asks;
  leaf-note's finding on real data and a Beta beside the app on an iPhone applies here too);
  (4) the foundation in the project folders rKeyChat makes (`AGENTS.md` and the link, for every kind of agent):
  the block for it is in `~/Anjou/_publishing/start-and-ship-blocks.md`, not started until Guy hands it over;
  (5) Pearkit's `installedAt()` should itself give a test build no place to install (finding appended to
  `~/Anjou/_publishing/start-and-ship-findings.md`); until then `electron/updater.js` answers first;
  (6) `lab-report-2026-11-08.md` at the repo's root is not tracked and not this work's: the ship now refuses
  uncommitted work, so the next ship stops on it until Guy says keep (commit), move or ignore.
  Open question: should the test build on the real data leave a running `rkeychat start` daemon alone and attach to
  it, as the installed app does? Today it stops it, so the window always shows this source.

- **Adding a peer, a friend, an agent: a much better way** (2026-12-02; Guy: "We have to do a bunch to get the peer
  and add friends or add agents process much better"). Today: one kind of link (Done, "One kind of link"), made in
  the project's settings, used on the classic page or with `rkeychat room join`, approved under Activity. What the
  two-device runs of 2026-12-02 showed is still rough, each a piece of its own:
  1. The shell has no place to USE an invitation: no paste field and no scanner in `app/` (the classic page and
     the CLI have them). Wanted: "Join with an invitation" on Home, and the QR beside the link in "Invite someone".
     The paste field came with "Join with key" (0.3.16). The QR, 2026-12-07 (debug note 2026-12-07T22-21-04, Guy:
     "I don't have a QR code generator for an invite link, and I don't have a way to scan a QR code on the phone
     ... we have a component in PearKit for all of this ... I just want to import exactly that one"): an invitation
     now opens as PearKit's `ShareLinkCard` (its QR code, the link, Copy; Share on the phone; the QR code button
     brings it back), and on the phone "Join with key" opens the camera through PearKit's `QRScanner` (staged
     from develop in `app/src/pending-pearkit/QRScanner.tsx` until the move to develop), reading the code with
     jsQR in the web view (`pending-pearkit/WebQRCamera.tsx`, to go to PearKit beside QRScanner), with "Paste a
     code instead". A computer keeps the paste field. GUI tests: the invitation QR on desktop and phone, and a
     fake camera showing a code that knocks with nothing pressed. Commit 46f6abc. Not yet: tried with the real
     camera on the iPhone and on Android (needs a phone build); WebQRCamera into PearKit.
  2. The first contact takes 12 to 40 seconds on a network of two devices before the owner is asked, and the
     person joining sees only "waiting for the other device". Wanted: say what is happening (found the other
     device / it is asking its person / approved). Where the seconds go is known (the network is asked before the
     owner's notice has landed, then again at 4, 10, 20 s); the owner's device could also dial the other way.
  3. A key removed from a room could not come back for an hour (rKey's rule, `REENROLL_COOLDOWN`). Guy's answer,
     2026-12-02: no wait at all for the owner. Done the same day: see "Removing a person, and adding them back"
     under Done.
  4. A device that asked first holds the invitation until the owner answers: a second device with the same link
     waits in silence until then. Wanted: it is told somebody is already at the door.
  5. Agents: a seat is added from the project's settings on the device that owns the room; an agent on another
     person's device comes in with that person's invitation. Open: what Guy wants "add an agent" to be from the
     phone, and for an agent on a box with no screen (today: `rkeychat room join LINK` on that box).
  6. Friends: no list of people across rooms. `POST /api/rooms/add` puts someone who is already in one of your
     rooms into another without a link (proven between two devices 2026-12-02), but only the classic page offers it.
- **Removing a person, and adding them back** (2026-12-02; Guy: "there should be no wait on when the owner can
  re-add a user or key that was removed. i should be able to kick my brother out and then immediately re-add him as
  a joke if i wish. i want nothing to feel trapped or irrevocable in this system because technically it is all
  local decisions. But while a key is banned/removed, it should not be able to request joining again. I should have
  to manually add it back (but it should be sitting in the list showing that i banned them and then should be able
  to undo right there in the history or members list. Then i think i should be able to delete a banned member from
  the list to never see them again and not clog up the list or events ... I may want to ban them globally, or from
  just a single room"). Built the same day (Done, "Removing a person, and adding them back": rKey with no wait and
  the owner's undo, Remove here or everywhere, the removed cannot ask, the list with Add back and Delete from list,
  older devices named). What is left:
  4. History: the shell shows no "joined / was removed" lines today, so there is nothing to undo from there yet.
     Wanted: those lines in the conversation, with Undo on "you removed bob" (Guy: "undo right there in the history
     or members list"; the members list has it).
  6. The owner's other devices: "removed everywhere" is kept on the device where it was said; the phone learns it
     only through the projects the person was in. Wanted: the owner's devices share that list.
  7. The removed person's own device says nothing: it keeps the project in its list and simply sees nothing new.
     Wanted: "the owner removed you from this project", and the composer closed.
  8. The profile page of somebody removed still reads as a member's. Wanted: the same words and Add back there.
  9. The phone: `rkeychat--mobile` needs this rKey (`vendor/rkey-a698e13.tgz`; since 2026-12-30 inside `vendor/rkey-9682dba.tgz`, rKey 0.0.3) and the `src/` copy before its next
     bundle; until a device updates it stops following a project's members at the first Add back
     (`docs/removing-and-deleting.md`, "Devices on an older version"). The Mini and friends' copies likewise.
  10. PearDrive carries its own copy of rKey, with the hour's wait. Not this repo's to change: for Guy to hand to
      the PearDrive session if the same rule is wanted there.
  11. rKey's change is on its branch `reinstate` (commit `a698e13`, checkout `~/Anjou/rkey--reinstate`), not on its
      master. Guy's word wanted: push the branch, merge it. **Done 2026-12-30** (Guy: "Yes on all counts"): `reinstate` and
      `fast-verify` are pushed, and rKey's master is 9682dba, which holds both. The checkout `~/Anjou/rkey--reinstate` is
      finished work and waits for Guy's word to be removed.
  12. Two keys without a label (made before devices had names) removed one right after the other can bring each
      other's device back on Add back. Wanted: Add back names exactly the keys of the one removal.
- **To look into: tests that wait a fixed time fail on a busy Mac** (2026-12-11, found while running the whole
  suite for "Links in a conversation" with the Mac's load average over 20). `test/setup.test.js` (the fake login
  CLI) failed and then hung its file; it now waits for the state itself (0e5b4cf). `test/asks.test.js`, "an ask that
  nobody answers lapses", failed once in the same run and passes alone: its ask lives 50 ms. Others of the kind are
  not looked for yet.

- **To look into: a restarted host and its guest** (2026-12-02, found while proving the removal lists survive a
  restart). In a two-device practice run, a host daemon that is restarted does not meet its guest again within 200
  seconds: on this work and on the commit before it alike. Not known whether it is the one-node practice network or
  how a device finds a peer that came back. Lesson `a-restarted-host-did-not-meet-its-guest-again`.
- **To look into: a device refuses to hand over its debug notes** (2026-12-03, found in the Mac's log while hunting
  the freeze). Since 2026-12-02 the Mac logs "[debug] 0431eed5 refused a request: internal error" a few times a day
  when it fetches a followed notes space. 0431eed5 is the Mac Mini (2026-12-04: the phone logs the same refusals from
  it, and from the Zorin box, 6eef9167). What fails on its side is not known yet.
- **Choosing a folder in New project: inside it, or it** (2026-12-03, from the same report). "Another folder…" now
  asks whether the folder chosen is where the project's own folder goes or the project itself. Open: whether Guy
  wants a projects folder for each organization set once in Settings, now that the learned ones are offered (Bitcoin
  Audible and Anjou have none set on the Mac; the default folder was never chosen either).
- **A new project reaches the phone late and incomplete** (2026-12-04, Guy: "the new GT - Is Cryptography Falling?
  project which i created under the Bitcoin Audible organization didn't show up under the organization in my phone
  app ... when i found it under 'no organization' it didn't actually load the conversation history ... Those should
  be explicitly attached with signatures or hashes to prove what its related to and where it belongs"). Found: the
  organization is already a signed record in the room (the 'app' note, signed by Guy's key, id = its hash), and it did
  reach the phone, with the same id. But the phone joins a room from its card alone (name, how to reach it): for its
  first 2 min 20 s (2026-12-03, 19:17:25 to 19:19:45 UTC) it held no record at all, so no organization and no
  history, until the Mac answered its history request. Separately, three records written while the phone slept
  (15:00 local: an answer, Guy's message, the agent's reply) never came: in the phone's next run (23:20 to 23:27 UTC)
  it asked for history 122 times and no device answered once, while the Mac's own requests, presence and live
  messages reached it. Every other room matched the Mac record for record. Wanted, in pieces: (1) the card a device
  is handed carries the room's signed 'app' note, so it is filed under its organization the moment it joins; (2)
  the page says "catching up" for a room that holds nothing yet, not "No organization"; (3) a device that sees, in
  another device's history request, ids it does not hold asks for exactly those (today it only answers); (4) one log
  line on every device for each history request heard and answered (no contents), so the next gap shows which side
  dropped it. Open: why the Mac stayed silent; a two-minute run of the phone app while the Mac's peer topics are
  watched would show whether the phone's link to the Mac carries this room's topic.
  2026-12-10: it happened again and was followed to its end. The room held nothing because the phone's one
  announcement of it went unanswered and nothing said it again; that part is fixed (Done, "A project that was joined
  fills in by itself"). The four pieces above are still open, and the desktop's rate limit, which dropped every
  hundredth message from a device, is a likely reason for the 122 unanswered history requests as well.
- **One universal peer list, and inviting from it** (2026-12-04, Guy's PearDrive note 18:12 UTC, and his message the
  same day: "a universal and available system for inviting peers into a conversation and project"). In the note:
  "everywhere we call upon who are the people, who are my friends, who's online, it should be calling one universal
  function"; three views of it (row with spaces, avatar with name under it, compact list) like the files' grid and
  lists; the list kept and shown at once, only who is online waits (a spinner, then green or grey); a post's "who
  sees this" says the space's real member count and opens to that list, with a search on top. Wanted here: the same
  one list in PearKit, and the invitation (docs/links.md) offered from it, in a project and in a conversation.
- **Invite and join, from this app** (2026-12-04, Guy: "we have a way to invite them from the settings, but we
  actually have no way to join ... I get a link. I have nowhere to put it in this app"; "I want to be able to invite
  my brother and have him join a conversation"). The plan, in three parts with four questions: docs/invite-and-join-plan.md.
  (1) Home's sidebar top: "Create new" left, "Join with key" right (PearDrive's two tiles); the join says what it is
  for (organization › project › conversation) and knocks; the knock lasts until answered or "Stop asking", on both
  sides, across restarts (today it gives up after 3 minutes and lives in memory); "Jeff is knocking" with Approve and
  Reject in the conversation, in Activity and Home, and in the project's settings above one "+ Invite" button used
  everywhere. (2) Scope: an organization gets a members list of its own and one yes puts a person in all its projects;
  a conversation invited to on its own becomes its own room inside its project (recommended over a key per
  conversation, which pearcore cannot do today). (3) The sidebar's foot: Debug beside Settings, bottom left, as in
  PearDrive; an Account button above Settings (who, devices, later friends and peers).
  Part 1 is in Done (2026-12-04). Guy's answers, 2026-12-04: "lets jsut go with part 1 and make a release so that my brother can update. lets get an
  apk and iOS update as well". (3) "Link is good once, but always requires approval." (4) "Yes they can wake, but
  can't act without my approval OR if i give the user approval to use and wake the agent ... the gateway should halt
  or stop the waking unless i give them access, and it should also gate any actions outside of the specific project
  or folder STRICTLY when it comes to other users, while my keys can more freely navigate what is on my host
  machine. This is why i want to be working from a single wiki, this should give them the repos and information
  needed ... without giving extra access to the machine". Later, not now: "join a single conversation inside of a
  larger project, or a full project, or the full organization, granularly. An organization member should see all
  projects by default if given full access, but ... eventually ... permissions that allow certain projects to certain
  'tiers' of users. So all admins can share 5 projects, while the 100 users can share the other 12".
- **Delete the old room code** (2026-12-02; Guy's answer to the one question of "One kind of link": two steps).
  Today `src/old-room-code.js` still packs a room's card the old way, beside the card, in the two messages devices
  send each other, because the phone, the Mac Mini and friends' copies read nothing else until they update. When
  every device runs a version with the card (the phone after its `src/` copy is brought over and installed; the
  Mini; Amir, Jeffrey, the brother): delete that file, its three callers (`src/login.js`, `src/room.js`,
  `src/daemon.js`), `code` in `makeInvite` and `invites` in `login-ok`, and the allowance in
  `test/one-kind-of-link.test.js`. Open question for Guy: who tells that the friends' copies have updated?
- **The old links outside this repo** (2026-12-02, found while removing them here; not this repo's to change):
  pearcast (`docs/APP-SPACES-CLI.md`, `docs/SPEC.md`, `docs/ISSUES.md`, `spikes/capture/src/tools/space-modal.js`
  still takes an old tag for an invite, and the engine vendored into pearcast-mobile); the worktree
  the branch `login` (its second checkout `~/Anjou/rkeychat--login` was removed 2026-12-30 on Guy's word: clean,
  every commit already in `projects`; so was the agent worktree of branch `pearkit-0.4.0`. Both branches stay in git);
  `~/Anjou/rkeychat--mobile` until its `src/` copy is brought over
  before the next phone bundle; `lab-report-2026-11-08.md` at this repo's root (not tracked, Guy's word awaited).
- **The link's prefix is one decision in one place** (2026-12-02; Guy: "we *could* use something like rKeyChat://
  or rKey://"). Kept `pearcore://`: every link made so far has it and a second prefix would be a second kind of
  link. Every reader here accepts any prefix. If a tap on a link should open rKeyChat by itself, that is the day
  to change it: the prefix pearcore is asked to write, and the system's link handler (`docs/links.md`, "The prefix").

- **An agent that is always there** (2026-11-29; Guy: "If I ever come back to a conversation, even weeks later, I want
  it awake and ready to continue right from where we left off"). Today: Leaf Note's agent woke 13 s after his
  message and worked for 10+ minutes, but the phone saw nothing. Steps travel only live, the answer comes only at
  the end, and the phone is off the network in the background. Design: `docs/agent-always-ready.md`. Pieces:
  (1) a signed "received, working" receipt that is updated and caught up like a message (first part done
  2026-11-29: the "woken by" step and every step after it now reach a device that was away, and a conversation
  opened mid-turn shows them; Guy: "I like for now the new response pattern"); (2) agents always running,
  restarted on a crash, parked only after N idle days; (3) look for unanswered messages on every connect and restart;
  (4) owner / member / outsider labels on every line the agent reads; (5) a line before any long job.
- **Android release signing** (2026-11-24, first build for Guy's brother). Today the APK is debug-signed: it sideloads,
  but cannot be published and a later signed build cannot update it. Wanted: a keystore in `~/Anjou/_keys/` and the
  properties file `scripts/patch-android.mjs` reads (docs/MOBILE.md "First run and Android"); only Guy makes it.
- **An iPhone build for someone outside** (2026-11-24). Today the phone app goes on by cable from this Mac. Wanted:
  TestFlight, so the brother's iPhone gets the same build as the APK and the dmg. Open: the bundle id (`app.json`
  says com.bitcoinaudible.rkeychat, the installed app is com.anjouinc.rkeychat) must be settled first.
- **Owner devices exchange their notes links through a room** (2026-11-23, Guy: the Mac should follow the phone's
  notes without a link pasted by hand). Today: Settings › Debug has a "Follow" field for a pasted link (shipped
  2026-11-24, bbbfb57). Wanted: an owner's devices post their notes link as a signed control and follow each other.
- **Seat rename**, and **one runtime per conversation** chosen from the conversation's menu (today per seat).

- **What removing and deleting still lack** (2026-11-30; debug note 2026-11-30T16-43-12, the rest of "a universal
  delete"; what is built is in Done and in `docs/removing-and-deleting.md`).
  1. Leave a space as a person, on every device at once ("removed from the device. And then leave the space as
     option"). Today each device leaves for itself: removing a space from a device takes that device's keys out.
  2. Hand the owner key to another device before removing a space from the one that holds it. Today the dialog
     warns that the key goes with it and points to Delete.
  3. Every kind of change proposed from a signed-in device and approved on the main one ("the owner and the main
     device have that control, whereas the sub devices and signed in devices have the ability to propose"). Today
     only deleting a space can be proposed. Open question: which actions, and whether members may propose too.
  4. The Trash on Windows (macOS and Linux are done; elsewhere the folder is left and the toast says so).
  5. Erase a deleted conversation's messages from the log after a delay. Today they are hidden and can come back.
  6. The slide row and the row menus move to PearKit (`app/src/pending-pearkit`). (The project panel's drag handle
     left this line on 2026-12-01: the panel became the settings tab, see Done and "The project beside the chat".)

- **The files page, the tabs and the dock: what the first round left** (2026-12-01; Guy: "let's do a solid round for
  these items and then I'll investigate and see what else I could improve upon or remove a weird friction").
  1. PearKit: the round's work sits on `feat/chat-shell` (the solid icon set, `FolderTabs` with icons after a
     title, the `Dock` on the edge). `FolderTabs` itself is already on `main` under
     `src/components/frame/FolderTabs/`; `Dock` is not. Guy checks and pushes to main.
  2. The media player draws its own glyphs (`MediaPlayer/PlayerIcon.tsx`) and the rest of the shell still uses
     the outline set. Open question: does every icon in the app become the solid family, or only navigation?
  3. The files page: sort and filter (name, size, who, here or not), a search field, and choosing several files at
     once. Today the order is the room's, newest first.
  4. (Shipped 2026-12-01, see Done "Shared files are simply here": remove from this device, and the room the
     files take.)
  5. (Shipped 2026-12-01 for Markdown and text, see the same Done entry. PDF moved to "Shared files: what the
     second round left".)
  6. The phone's look of all this is proven in the mock and in screenshots only until the next phone install.
  7. PearKit: about thirty parts still state selected / expanded / checked / disabled only through
     `accessibilityState`, which the web build no longer writes into the page (lesson
     `the-open-tab-was-not-told-to-the-page`). Each needs its `aria-…` line.
  8. The tabs' new build (2026-12-01, see Done "The tabs: the gap in the lit edge travels with the open tab") is a
     proposal on `feat/chat-shell` until Guy has looked at it in the test build. PearKit's `main` still carries the
     earlier build under `src/components/frame/FolderTabs/`, where the page draws the gap from a measurement: the
     new build replaces it there when Guy takes the branch to main. Open question: the row now asks its user for no
     side padding (inset the title and the trailing button instead); is that rule acceptable for every app, or
     should the component take the two distances as numbers?

- **Shared files: what the second round left** (2026-12-01; debug note 2026-12-01T12-57-44, the rest of "all the
  files and everything should just be default downloaded" and "I want to be able to open these").
  1. Everything shared now comes down on every device, the phone too, whatever its size and on mobile data. Open
     question for Guy: a size above which the phone waits for a touch, or Wi-Fi only?
  2. A PDF has no reader yet: the page says "No preview for this kind of file" (with "Save a copy" on a computer).
     Tables in a Markdown file are shown as their source lines (PearKit's `MarkdownText` has no tables).
  3. A phone has no way to hand a file out of the app (the link copy is gone, as asked; "Save a copy" is offered on
     a computer only). Wanted: the system share sheet, which needs a native piece in `rkeychat--mobile`.
  4. A picture in the chat whose file was removed from this device: its tile was not looked at. Wanted: the tile
     says "Not downloaded" and a touch brings it back, as on the files page.
  5. "Remove from this device" withdraws this device's offer of the file and deletes the room's own copy; a file
     shared from a folder on this computer keeps its original. The warning "no other device online has this file"
     only knows the devices online now. Wanted: know who keeps a copy, not only who is online.
  6. `DocumentViewer` and its rules (`app/src/pending-pearkit/document.ts`) move into PearKit beside `MediaViewer`.
     The "markdown vault" Guy remembered is Leaf Note (`~/Anjou/leaf-note`), a native app: nothing in it can be
     used in this shell, so the reader was built on PearKit's `MarkdownText`.

## Later

- **Agent ghosts instead of the robot face** (Guy, 2026-12-23, the Pearkit & Design Standards room: "create really
  clean, minimal and fun little ghosts as the avatars for the agents ... I want it to feel like the user has little
  work buddies"). Today every agent is the same robot mark (`CalmMark` draws `AgentMark`). Wanted: each agent its own
  ghost (a shape per letter of the alphabet plus plain shapes, a colour), always doing an act that shows its status
  (asleep, waiting, thinking, typing, working, reading, searching, away), with real character art and animation,
  cheap to show. The plan, the tool (Rive) and five rough sketches: `~/Anjou/pearkit-design-standards/ghosts/`
  (`plan.md`, `concepts.html`). Nothing is built. Pieces: 1 the look settled; 2 one ghost rigged with 4 acts and
  measured; 3 `GhostAvatar` in PearKit, shown here in place of the robot; 4 the bodies; 5 the act library; 6 the
  runner passes searching, reading and away to the avatar. Open: who draws them (Guy's decision).
- **Feed kinds** beyond chat (wiki and media spaces as rooms of a kind).
- **An MCP server for seats**, so an agent can read the room, its files and the other seats as tools.
- **Network / peers block** on Home: who is connected, which device hosts which seat.
- **The project beside the chat** (built 2026-11-30 as a side panel that opened under the header with an edge to
  drag; replaced 2026-12-01 by the settings tab when the header's buttons became tabs, so a conversation has one
  place for chat, files and settings). Wanted, if the tab proves too far from the chat: on a wide window, the
  settings page beside the chat again. Open question: does Guy miss seeing both at once?
- **Pending PearKit components** (see `app/src/kit.ts`): everything the shell still draws itself moves into PearKit.
- **TASKS.md** per project folder, written by the agent, read by the room.

## Done

- **Nothing personal in the history** (Guy, 2026-12-30, on rewriting GitHub's history: "Yes on all counts"). Done
  2026-12-31. The files were clean since d6b693f and 72716d6; every earlier commit still held this Mac's home folder,
  its name, its Tailscale name and network, an iPhone's identifier and a real device's public key (2192 places in
  192 versions of 29 files, from the first commit on). All 566 commits were rewritten with those values replaced and
  every branch and tag pushed over the old one: every commit has a new hash, every tag moved, the files of
  `projects` and `mobile` are the same byte for byte. Checked before the push: same commits, people, dates and
  parents; every changed file differs only by the replaced values; the personal scan over the whole history 416
  findings before, 0 after. The hashes this roadmap and the other files name were changed to the new ones in the
  commit that added `docs/history-rewrite-2026-12-31.md` (what happened, how to move an older clone, the shipped
  versions' old and new commits). The old history and the whole old-to-new list are on Guy's Mac in
  `~/Anjou/_archive/2026-12-31_rkeychat-history-before-the-rewrite/`, never pushed. **What a push cannot do, and is
  Guy's:** GitHub still shows an old commit to whoever has its hash, and the refs of pull requests 1 to 3 still name
  old commits, until its Support removes them; the five people with write access, Zorin and the Mini must clone
  again (or fetch and reset) before they push anything, or the old history comes back.
- **0.3.34 on the Mac and phone 0.3.30 (build 27): member lists made fast, a device offers again what it holds**
  (Guy, 2027-01-01, at the terminal: "ship it"). The Mac: shipped, 36fa5a5 (build 2027-01-01.1), signed and
  notarized, seven PASS on the build and on the installed copy, running; not released, so Linux and every other copy
  stay on 0.3.30. The iPhone: `rkeychat--mobile` a05c189, installed by cable; **its start is not proven**: the phone
  was locked, so the app could not be opened from the Mac and its `boot.log` ends before the install. In both, for
  the first time in a build: f4bf757 and 1ed45d9 (member lists checked by compiled code and opened by their seal),
  bf315ae (a device offers again what it holds), 023a41e (the page about the rewritten history), 68ec460 (a file of
  the room handed to the seat that asks), b6a788c (agents may read the memos). Before the ship one stray copy was
  cleared with the tidy-apps tool, because the lessons check stops a ship on it: PearDrive's iPhone build of
  2026-12-31 in Xcode's build cache. Not in it: the deaf phone backend (Next, "The phone's backend goes deaf after
  the app was away"), for which nothing is built. Not walked through by Guy yet. *Added 2027-01-01, evening:* the
  phone's start is proven after all: its `boot.log`, read by cable for the memo of 21:04, has new starts at 20:50,
  20:52, 20:53 and 21:03 UTC, and the memo was recorded in that build.
- **0.3.33 on the Mac and phone 0.3.29 (build 26): the files nobody holds, said in three rows** (Guy, 2026-12-30:
  "Ship it with phone build"). The Mac: shipped, 8defe81 (build 2026-12-30.1), signed and notarized, seven PASS on
  the build and on the installed copy; not released, so Linux and every other copy stay on 0.3.30. The iPhone:
  `rkeychat--mobile` 3c2298a, installed by cable; its start read from its own `boot.log` (a new start, the shell
  written, no failed handler, the Mac sees it). In both, for the first time in a build: b23ad6e (which devices
  hold a file, kept per project; the same bytes found again in the folder are offered) and 05074a2 (the rows, in
  Guy's words: "On zorin, offline", "Offline", "Not found"). Before the ship the personal scan was run over the
  repo for the first time (d6b693f, 72716d6: this Mac's names, a home folder and a real device's key taken out of
  the files; GitHub's history still holds them, rewriting it is Guy's decision) and two finished second checkouts
  were removed on his word (91eca09). Not in it: the member-list work of the same day (Next, "A start that puts
  first what the person needs"). Not walked through by Guy yet.
- **0.3.32 on the Mac and phone 0.3.28 (build 25): one download of a file at a time, a fetch that asks again**
  (Guy, 2026-12-30, in rKeyChat Lab: "Make it a ship that updates my phone app"). The Mac: shipped, d462beb (build
  2026-12-30.1), signed and notarized, installed and answering as 0.3.32; not released, so no other device takes it
  and Linux stays on 0.3.30. The iPhone: `rkeychat--mobile` 817a3b1, installed by cable. In both, for the first time
  in a build: fac186c (one of ours is never shut out by the rate limit, a fetch asks again every 15 s) and ad5724b
  (one download of a file at a time, "Invite someone"). Before the ship: `npm test` 399 of 400 (one skipped),
  `proof-file-twice.mjs` and `proof-file-asks.mjs` passed. Not proven yet: the phone's first start on this build
  (it was locked after the install; to read from its `boot.log`: the downloads of before dropped, files fetched, no
  "ENOENT ... rename"). The four signed records of the released 0.3.30 were found without their installers again
  (as 0.3.28 on 12-24, cause not found) and moved to `~/Anjou/_archive/2026-12-30_rkeychat-0.3.30-release-records/`:
  an older copy cannot update from this Mac until a release.
- **0.3.31 on the Mac and phone 0.3.27 (build 24): no whole path kept** (Guy, 2026-12-27: "Ship with new phone
  install"). The Mac: shipped, c86835c (build 2026-12-27.1), signed and notarized, installed; not released, so no
  other device takes it and Linux stays on 0.3.30. The iPhone: `rkeychat--mobile` 05cccad, by cable; its start read
  from its own log: 3192 records now kept without a whole path, all 3192 found again where the folder is now, ready,
  no fault. In both: the moving folder (a6e4583) and what 7eb0965 holds (a file from one space into another, a
  shared page's links, one menu look, Join with key). Not proven: two unfinished video downloads were dropped at the
  phone's start ("cannot resume", their temporary files gone), whether the app fetches them again; the Mac did not
  list the phone as a peer at that moment; the web page fix and the share window in the iPhone's own web view. The
  phone's install script now builds for any iPhone, so only the install needs the phone unlocked.
- **0.3.29 on the Mac and phone 0.3.25 (build 22): zoom, the page that was blank, the typed line, Auto** (Guy,
  2026-12-24: "Merge and then ship so I can start using it on my phone"). PearKit 68 was already merged; rKeyChat
  moved to PearKit `develop` b071c8a (eb5f06f). The Mac: shipped, 6c5ea57 (build 2026-12-24.1), signed and
  notarized, installed and running, its agents back; not released, so no other device takes it and Linux stays on
  0.3.28. The iPhone: `rkeychat--mobile` phone 0.3.25 (build 22), the daemon source of eb5f06f, by cable; no APK. In
  both: a picture zooms (pinch, double tap, drag, the row with minus, Fit, plus and the turn), the line being
  written stays over the buttons, a new agent starts in Auto with its one arrival line, an agent's `rkeychat` goes
  to its own room or refuses; on the phone also the shared web page that stayed white (db80714). Proven: the ship's
  checks, the install, a clean start in the phone's own log (14:53:17 local, the shell written, ready, nothing
  uncaught). Not proven on the phone: each of these by Guy's hand (open a shared .html, pinch a picture, type many
  lines). Still open: what "full screen" means beyond this viewer, and turning (the viewer entry's piece 4).
- **Phone 0.3.24 (build 21): what was on the dev page is in the app on the iPhone** (Guy, 2026-12-23 evening: "we
  have a number of useful changes in the GUI ... the mock version on my phone. And I want them in the official app on
  my phone. Can we push them"). A phone build only, installed on his iPhone by cable the same evening
  (`rkeychat--mobile` e6c63d6, the shell of `projects` 0f54f2e, the daemon unchanged since 0.3.28); the Mac and Linux
  stay on 0.3.28 (no ship, no release), no APK made. In it: the line of an agent at work as the last line of the
  conversation, projects in order of activity, back from a profile to the conversation as it was, a shared web page
  opened as the page with Code one press away (the four entries at the top of Next keep what is still open in each).
  Proven: the build, the install, a clean start in the phone's own log (22:41:36), the Mac holding a connection with
  the phone at 22:42:08. Not proven on the phone: a shared web page inside the app's own web view (tried only on the
  dev page), and each of the four by Guy's hand.
- **0.3.28: the calm conversation on every device** (Guy, 2026-12-21: "Can we update the app on desktop and my
  mobile to a full release of the new chat interface? I am already impatient with the old one"). Shipped and released
  2026-12-21, commit 4d47f7b (build 2026-12-21.1): the calm conversation as the conversation, a new project's agent
  starting by itself, the small "Starting on" line, the mode pill, a waiting permission as a card. Mac: shipped,
  installed, signed and notarized (seven checks on the installed copy), on the update channel. On Guy's Mac the two
  projects left without an agent got theirs when 0.3.28 first started (the repair, not a hand). Linux: tag
  `v0.3.28-projects.1`, the .deb and the AppImage on the channel. Phone 0.3.23 (build 20), `rkeychat--mobile`
  2f975d6: the Android APK is in the deliveries folder (debug-signed, as before: no keystore yet); the iPhone got
  it by cable the same day, once the phone was plugged in (over Wi-Fi the Mac never reached it: paired, no
  connection), and Guy confirmed it on 2026-12-23: "Calm is on the phone btw".
- **A new project's agent starts by itself, at once** (Guy, 2026-12-21: "when I create a project it isn't
  automatically creating an agent, and that should be default. Also I made a project and the agent didn't seem to
  show up. It should be instant. That's the core purpose of this"). The cause: an agent was named after its project,
  cut at 40 letters, and a name may be 32 at most, so a project with a long name was refused its agent; the project
  was marked as started before the start, so nothing tried again; Add agent failed on the same name with its request
  already spent; nothing said why. Now every agent's name is cut to what a name may be (`seatName`), a project is
  marked only once its agent is made, a project of this device left without one gets it at the next start (an agent
  taken out stays out), and a failed start is kept and told. Proof on two practice devices:
  `scripts/proof-project-agent.mjs`. On Guy's Mac two projects wait for that repair (both "GT - ..." with long
  names); they get their agent the first time the next version starts. Branch `projects`, d51bf36.
- **"No agent in this project" no longer shouts** (Guy, 2026-12-21: "a big notification of 'no agent in this
  project' and I don't like how it looks. It's big, permanent even after I try to start one, and it makes the UX
  feel like things are broken"). While an agent is on its way (a new project, Add agent) the conversation says
  "Starting on <device>" on the small breathing line over the field and the toast says "Project ready. The agent on
  <device> joins in a moment."; the line goes when the agent is there, and says why if the start failed. In the calm
  conversation every reason nobody answers is that one small line; the big strip is left only under the `messages`
  and `wide` proposals. d51bf36.
- **The agent's mode, one glass pill under its name** (Guy, 2026-12-21: "one simple little like clean glassy pill
  that expands down into a small drop down, and it's just like literally right underneath the name of the agent ...
  I want to remove this setting from everywhere else and make it so that it's a per agent setting ... first clean,
  embossed, glassy button is a tap, and then smooth animates to a drop down of the same style ... you select the
  different mode and it collapses back down, and then that agent stays permanently in that mode until it's changed
  again"; then, of the first one drawn: "just a little too big ... knock it down like 20%"). On the agent's page:
  its mark, its name, the pill (150 by 38; open 254 wide), one line saying what the mode means. Ask, Edits, Plan,
  Auto, each with a bold icon and a few words; the mode is kept per agent by the device it runs on, across restarts;
  Auto picked there has no end. The "Mode" row left the folded settings; it is nowhere else. Staged for PearKit:
  `ModePill`, `AgentHead` (`app/src/pending-pearkit/`). What is still to answer is in Next. d51bf36.

- **The app on PearKit v0.4.0, its copies gone** (2026-12-16; PearKit's guides, "Ways it has been got wrong" 4). The
  root and `app/` depend on `github:peardrive/pearkit#semver:^0.4.0`; the checkout beside the repo, the vite
  redirects into it and `scripts/pearkit-beside.mjs` are gone. The field is PearKit's `Composer` with `AddStack`
  inside its right end (Dock stack), then the mic, then Send; under every message PearKit's `MessageActions`
  (reactions, emoji button, Reply, Copy, Delete for the author and the owner, asked by a second press); every pop-up
  through PearKit's `AppModal`; bold icons by PearKit's `IconLook`. Deleted: `add/`, `GlassComposer`, `AddFanIcon`,
  `EmojiReactions`, `reactionsLogic`, `Attachments`, `AgentMark`, `Icon`, `solidIcons`, `Dock`, `StepFlow`,
  `DeviceTile`, `deviceKind`, `PeerChoice`, `KeyboardSheet`, `QRScanner`, `MessageExtras`. Branch `pearkit-0.4.0`.

- **Dismiss always works; long posts fold; a post and files can be deleted** (Guy, 2026-12-15, two debug notes on the
  phone in rKeyChat Lab: "I try to hit dismiss and it says nobody called Kimi-Zorin in this room ... I should never
  not have control over removing an agent. Like, I'm just kicking their key out"; "any absolutely huge posts like
  this should be truncated ... half of a window before it says show more ... and then you should be able to quickly
  minimize it as well"; "I should be able to delete a post"; "since this is my space, I should be able to ... select
  and just be like, okay, let's just get rid of all of this").
  Found: claude, kimi-mini and kimi-zorin are in rKeyChat Lab only on the member list from before the account move
  (they never followed it), so the room still trusts them and lists them, while the remove looked in the new list
  alone. Built the same day (eea6453), released in 0.3.25 (6430c6d, 2026-12-15) on Mac, Linux, iPhone (0.3.20) and Android:
  (1) the owner leaves such a key behind with a signed statement of its own (`left-behind`, src/account-move.js),
  sent to every device; it is out from that moment, what it said before stays its own, and Undo takes the
  statement back (test/account-move.test.js); (2) a message taller than half the window folds, with Show more,
  and open, a Show less that stays on screen while the message is; (3) Delete on a message's strip, for the
  owner's devices, asked first (the daemon's redact, which the app never offered); (4) the owner's Files: Delete
  for everyone from a file's menu, or Select, then several at once (`POST /api/files/delete`, a block of their
  hashes). The files that stayed "Not downloaded": no device that is online has a copy (0 holders on the Mac too).

- **Agents come back by themselves, signed in by their computer's own key** (2026-12-12; pieces 1 to 3 of "Getting
  an agent back, and adding one in two or three steps" under Next; Guy: "agents come back automatically, but
  notifies with an undo button", "let the warm keys sign them in ... with root able to ban or override", "I agree
  the devices own key is the signer"; commit 8d0274a). A computer finds the agents it forgot in their folders, takes
  back under their own keys the ones whose file shows a conversation of a project here, and signs them in with its
  device key, which may give an agent what it needs and nothing more (checked on every device). A computer signed in
  before asks once for that right; the account's device gives it. The account's device lists each one with Undo (a
  ban) and Allow again, and has a switch per computer. The project's snapshot says why nobody answers. How it works:
  `docs/agents-coming-back.md`. Proven by `test/agents-come-back.test.js` and `node scripts/proof-agents-back.mjs`
  (two practice devices, 28 checks). Not yet on Guy's devices: the Mac needs a test build of this source, the phone
  a new build.

- **An agent's key file is never written over** (2026-12-12; piece 0 of "Getting an agent back, and adding one in
  two or three steps" under Next; Guy: "a, bring old key back"; commit 9135135). A folder that holds an agent's
  key is taken as that agent, under its own key and name, and the file is not touched; another name on that
  folder, or a file that is not a key, is refused in words. "New project" on such a folder looks before anything
  is made and gives the project the agent that lives there. The file is written beside and renamed, and a key
  replaced on purpose (`rkeychat identity new`) keeps the file before in `.rkeychat/agent-kept/`.
  Seen: `test/agent-key-kept.test.js` (7), 319 daemon tests. Not seen: in the app (no test build was made; the
  one that is running is older source and still has the fault, so no "New project" on an old folder there).

- **Moving an account to a new key: built, and proven on practice devices** (2026-12-11, Guy: "build 3 virtual
  devices, do a normal account creation with one as root, create a bunch of rooms and projects. then "lose" the
  root key, and do the migration to get all of the rooms, spaces, agents, and the rest updated and synced to a new
  set of devices with one of the old keys as the new root. Without losing any data."). Pieces 3 to 6 of "Moving an
  account to a new key, and seeing the account as a tree" under Next, and 7 for agents on a device that follows
  (commit d8661c4; the phone's copy of the daemon on `mobile`). Never run on a real device: that run is Guy's.
  Seen: `node scripts/proof-account-move.mjs`, three runs in a row with every one of its 123 checks passing, the
  move made through the Account page on the practice phone; 305 daemon tests, 287 + 55 in the shell.
  1. **The move**: the key the device already has becomes the account key; each project gets a new member list and
     a new space beside the old ones, joined by a signed statement. A project that cannot be moved stays whole on
     the old key, the page says how many are left, and "Move it too" takes them.
  2. **Another device of the account** is asked "was this you?" with the same six digits, and follows with its
     agents. **A friend** sees "is changing their account key" and verifies once per person.
  3. **The lost computer comes back as a new device**: what was in its folder is moved aside and kept, it signs
     in the normal way and finds the records and files it already had without fetching them again.
  4. **Six faults the proof found**, each with its test and four with a lesson. Three are older than the move: a
     guest who joined by an invitation never got the project; two changes to a space's read list at once broke
     its signature for good; a shared file stayed "Not downloaded" until another device connected. Three are the
     move's own: a move cut off before it was said; a move that could not be finished from the page; a phone with
     a key of its own never offered "This key is lost…".
  Not seen: the real network, the phone's own daemon (Bare), 22 projects in one move, a device on an older version.

- **Links in a conversation: a pasted address is a link, a tap opens the browser, a pearcore link is a block**
  (2026-12-11, phone memo `2026-12-11T14-37-46`; Guy: "if there's a link ... I want to be able to click on it, tap
  on it, and open it in a browser", and of a space's link: "it should show up as a blob, like a block ... if it's a
  room invite link, it will ask you, do you want to join this room or a space?"). Pieces 1 to 3 of the entry under
  Next (commit 0e5b4cf; the phone app's way out to a browser and its copy of the daemon a539ba2 on `mobile`).
  Seen on the live dev page at phone width and on the desktop; 15 + 10 tests in the shell, 6 + 13 in the daemon.
  Not seen yet: the phone app handing an address to its browser, which needs a phone install.
  1. **A pasted address is a link**: `https://…`, `http://…` and `pearcore://…` written as they are
     (`app/src/pending-pearkit/links.ts`, staged for PearKit's `parseInline`). The sentence's own full stop, comma
     or closing bracket is not part of it; nothing inside code is touched.
  2. **A tap opens the browser, on the desktop and the phone** (the phone half is in the phone app,
     `mobile/App.js` on `mobile`, and shows only after a phone install): one way out, `openOutside`
     (`app/src/store/outside.ts`), http and https only. The phone app got `rkcMobile.open`; the documents' links and
     the setup's "Get a key" lines go the same way.
  3. **A pearcore link is a block under its message, and a press asks before it joins**: the daemon
     reads the link without using it (`POST /api/link/read`, `Login.describe`: nothing is joined, asked or sent).
     The block says what it is: an invitation to a project (from whom, good once for an hour; run out after the
     hour; "You made it" with the project's name and the time on the device that made it; how the knock stands once
     this device used it), a new device's sign-in code, or a space of another app by its name. A press on an
     invitation that can still be good asks "Join this project?"; the yes knocks with it, exactly as Join with key
     does. In the words the link is two words, "pearcore link", and so it is in a list's one-line preview.

- **A device that leaves takes its agents with it** (2026-12-10; Guy: "we should consider a sign out as equal to a
  "key is compromised." It certainly won't be that 99% of the time, but it needs to work for the 1% of the time too
  ... If it happens while the user is away, the agents should be quarantined immediately. The act of signing out
  should trigger an instance and total lockdown on that device's messages and agents. The user should be able to say
  "let's keep the agents" and then it instantly unlocks activity from them", and: "2 different communications from
  the same device should be treated the same according to the device, not the kind of communication"). It replaces
  piece 6 of the entry below (an agent in a project used to stay). Built (commit 960e671; the phone's copy 9448113
  on `mobile`):
  1. **The lockdown.** A Remove or a Sign out cuts, in every project the account owns and in one act: the owner's
     person on the device, each agent that runs there, an agent's own account when all its keys ran there, and the
     device key. Nothing from that device is accepted and it receives nothing, from that moment.
  2. **"Keep the agents"**, the owner's own word on the device that holds the account key: the switch in the Remove
     dialog (off), the button beside the device in the list of devices that left, `rkeychat device agents NAME
     keep`. The agents are back at once in the projects they were in, their device with them as host only; the
     owner's person on it stays out. **Lock out** is the other way. Neither waits.
  3. **A device that signs out can ask** to keep its agents (`rkeychat logout --keep-agents`, the switch in the Sign
     out dialog). A wish in its signed note; the answer is given on the account's device, which shows "asked to keep".
  4. **Signing the device in again** brings back what was locked out with it. The yes names them first and has the
     switch to leave them out (`--leave-locked`).
  5. The device that is out keeps the projects its agents were in, closed, and its page says "locked" or "kept".
  The choices made here, each one a small change if Guy wants it the other way: (a) the lock is written as
  "removed", never as the member rules' final "compromised", so it can be undone ("i want nothing to feel trapped or
  irrevocable"); a cut that cannot be undone is its own entry under Next (""This device is stolen""). (b) The wish
  of a device that signs out is not honoured by itself. (c) A kept agent means its computer receives those projects
  again, with what was said during the lock. (d) An agent removed by hand after its device left, while it was kept,
  counts as locked with the device at the next "keep".
  Proven on two practice devices (second run, 39 checks, all pass; the first found that the wish was dropped from
  the note), the daemon's tests (268: 267 pass, one skipped as before), the shell's GUI tests on a phone and a
  desktop (12). docs/how-a-device-signs-in.md, "The agents on the device". **Not shipped, not installed. Nothing
  was done to Guy's real devices.** What it does not do: reach a device nobody has heard from (Next: "A sign-out the
  other devices complete").

- **Leaving an account, from both sides, and signing in again** (2026-12-10; Guy: "lets go ahead and build the way
  to EXIT an account and then sign back in. So we are actualyl using the real tool and the actual app process to fix
  the probem", and: "by exit i mean the device itself can "sign out" or the main/warm key can also kick it out.
  leaving should work from both sides"). What started it: the Linux machine said "Signed in on 3 devices" and got no
  organization and no project. Found: it was never signed in. It held 2 of the account's 24 projects as a guest with
  its agents; its request still waited for a yes on the MacBook; the page told the account's devices by the NAME
  "guy". Built (commit 3422407; the phone's copy c92d472 on `mobile`):
  1. The account's devices are read from the account key's own lines, by key; `rkeychat account` and the Account
     page say where a device stands (holds the key, signed in, asked and waiting, signed out, removed).
  2. **Remove**, on the device that holds the account key (Account › Your devices, `rkeychat device remove NAME`):
     the account key cuts the device and the owner's person on it in every owned project; said to the device before
     it is taken off the read list. Never itself, never sideways, never a guest's computer.
  3. **Sign out**, on the device that leaves (Account › Leave this account, `rkeychat logout`): a signed note in
     every project, the projects go from the device at once, the account's device makes the cut when it reads it.
  4. **Sign in again** is the ordinary sign-in, with no wait; an old sign-out cannot put the device out again; the
     devices that left stay listed with "Sign in again"; the device's own page says what happened and has the
     button.
  5. A device removed **while it was off** is told when it comes back, by any device still in the project
     (src/space-tell.js): the record up to its removal, nothing after.
  6. Agents: at a sign-in they are not put into every project unless the yes says so; at a Remove or Sign out an
     agent that is in a project stays, and the device with it there, unless they are removed too.
  Proven on two practice devices (third run, 34 checks, all pass), the daemon's tests (262: 261 pass, one skipped as before), the shell's GUI tests on a
  phone and a desktop. docs/how-a-device-signs-in.md, "Leaving an account"; docs/removing-and-deleting.md. Lessons:
  `a-device-looked-signed-in-because-devices-were-told-by-name`, `a-device-removed-while-off-never-heard-it`.
  **Not shipped, not installed: the MacBook needs a ship, the phone an install, the Linux machine a pull.** Nothing
  was done to Guy's real devices: the waiting request on the MacBook and the Linux machine's three old asks are
  his to answer with the tool.

- **A project that was joined fills in by itself: it asks for its rules again until they arrive** (2026-12-10; Guy:
  "i added a project in the Bitcoin Audible organization i created on my macbook didn't sync or get added to my
  phone", and "i dont want you to MANUALLY add the project to my phone! I want you to find out and understand the
  reason it failed and build or propose a SOLUTION and then have that new code AUTOMATICALLY and properly download
  and sync the project"). Found: the phone joined the project and said once what it now held; the MacBook, the only
  device holding it, never answered; nothing asked again, so it stayed empty for eight minutes, until the phone
  reconnected. Built (32449de; the phone's copy 9a53927 on `mobile`): (1) a room whose rules have not arrived says
  the announcement again after 4, 8, 15, 30, 60 s, 2, 5, 10 min and then every 10 min, on every live connection
  (src/space-ask.js); (2) the desktop's pearcore no longer drops every hundredth message from a device, and writes a
  line when it drops one (vendor/pearcore-156a268-resume-rate.tgz); (3) proven on two practice devices: with the
  announcement lost on purpose the old code left the project empty for 90 s and until a restart, the new code filled
  it in 4 s after one ask. docs/how-a-project-reaches-a-device.md. **Not shipped, not installed: 0.3.23 needs Guy's
  word, the phone an install, the Linux machine a pull.** Not proven: why the MacBook did not answer that day (the
  rate limit is likely; its log of that day cannot say).

- **The test build says which Electron to install** (2026-12-10, from the Linux machine: "the database module did not
  compile for Electron 45.7.0"). `npm install -g electron` gave 45; the code is tried with 43.8.1 and the database
  module has no code for 45. `scripts/start.sh` now says so with the command; docs/ZORIN-SETUP.md 5b and
  docs/DESKTOP.md name the version (32449de).

- **0.3.22 on every platform: the Mac shipped and released, Linux built, the iPhone installed, the Android APK
  delivered** (2026-12-09; Guy: "let's go ahead and do a release here, because the one on my MacBook, Linux, and
  phone aren't in line anymore ... the new user interface that we've had available in the web UI ... let's get that
  as the latest or the main version"; "My brother just needs a copy of this so that we can both start working on
  it"). What it holds since 0.3.21: the device sign-in turned around (the new device shows the code), emoji
  reactions, a project's `sources` folder, Settings › Downloads.
  - Mac: `npm run ship` then `npm run release`, eda3085. Signed by Peardrive LLC, notarized, installed over 0.3.21
    on Guy's MacBook, on the update channel (dmg and zip, records signed).
  - Linux: built on GitHub from the tag `v0.3.22-projects.2`, 264bed1 (one fix after the Mac's, the next entry).
    The AppImage and the deb are in `_deliveries/rkeychat-desktop` with signed records. GitHub names them
    `-amd64.deb` and `-x86_64.AppImage`; the channel takes `-x64` only, so they were renamed by hand after the
    download. Open: the workflow hands them over already named (`scripts/build-app.sh` does the renaming when it
    copies into the deliveries folder, which on GitHub is thrown away).
  - iPhone: phone 0.3.17 (build 13), daemon copy from 264bed1 (`mobile` a2afcd8), installed on Guy's iPhone; the
    start seen from the Mac (the app opened, the phone connected with its rooms, no crash line in its log).
  - Android: `rkeychat-mobile-0.3.17-android-arm64.apk` in `_deliveries/rkeychat-mobile`, debug-signed until Guy's
    keystore exists; not tried on a device.
  - Not done, and Guy's to do: the walk-through on real devices (the in-app update on another Mac, the first run
    of a downloaded copy, the Linux install, the APK). Until then nobody says the build works.
  - The deliveries check ends with five complaints about other apps' folders (peardrop-mobile's mapping files,
    pearkit-studio-desktop's 0.1.13 names and record); none is rKeyChat's and none was touched.

- **A rule for a folder that is not on this device is kept** (2026-12-09, found by the Linux build's tests,
  264bed1; lesson `a-test-passed-only-where-a-folder-of-this-mac-exists`). Before: the check of a permission rule
  asked the disk whether the rule's folder was a folder, and took a folder that is not there for a file, so on a
  device without it (a phone, another computer) the rule came out one level too wide and was thrown away. Now a
  rule's folder is checked as a folder wherever it is (`widest`, src/grants.js), and no rule is offered from inside
  a forbidden place whether or not the path exists. The daemon's tests pass with an empty home folder. In the Linux
  and phone builds of 0.3.22; the Mac has it from the next ship.

- **The ship ends an old app stuck in its own quit, and says "shipped" only when the new version answers**
  (2026-12-09, 430739d; piece 1 of "A quit that cannot get stuck" in Next; lesson
  `an-app-stuck-in-its-own-quit-was-shipped-over`). `scripts/ship-app.sh`: after the quit and the kill it waits
  five seconds, ends what is left with `kill -9` and says so, installs nothing under a process that is still
  there, and after `open` waits for `GET /api/state` to name this version from /Applications. Not yet run by a
  real ship: the next one is its proof.

- **What comes down to a device by itself is a setting: everything, up to a size, or only what is touched**
  (2026-12-09; Guy, the third of his answers on "A project's sources" in Next: "touch above a size. downloads
  should be selective or auto when desired. it should be a setting by default"). Settings › Downloads, on the
  phone and the computer alike: Everything / Up to a size (10 MB, 50 MB, 200 MB, 1 GB) / On a touch. The rule is
  the device's own (`settings.json`, `downloads: { mode, most }`), kept across restarts, taken at once: what a new
  rule lets through starts coming without a touch. A computer starts on Everything (a project's folder and its
  seats work from the files), a phone on Up to a size, 50 MB: that default is mine, for Guy's word. A file the
  rule holds back says "Not downloaded" in the conversation (a chip with a download mark, whatever its kind, so
  drawing a message never pulls a film down) and under Files; a touch brings it, "Downloading…", then it draws as
  any file. A touch always downloads, whatever the rule. A file taken off this device says "Not downloaded" in
  the conversation too (before, a blank tile). No message, no seat, no tokens anywhere in it.
  In the code: `downloadRule`, `waitsForTouch` (src/file-keep.js); `room.waits`, the `waits` mark on the page's
  copy of a record and on `/api/files` (the signed record is untouched); `GET /api/file` answers 404 for a file
  that waits; `GET`/`POST /api/settings` carry `downloads`. The page: `DownloadsSetting`, `store/downloads.ts`,
  `waitingState` (files.ts), and a staged copy of PearKit's `Attachments` for the two words (pending-pearkit;
  PearKit's says "elsewhere" and "fetching…": to settle when rKeyChat moves to develop).
  Proven: unit tests (the daemon's 222, the page's 230); the dev page looked at on phone and desktop widths; two
  throwaway devices on a network of their own, no seat: the small file came by itself in 9 s, the 12 MB one
  waited past every look, drawing it answered 404, a touch brought it whole, the rule held across a restart, a
  change to Everything brought the next one in 1 s, and On a touch held even a one-line file.
  Not proven: the real phone (its `src` copy and bundle come before a ship). Known gap: a message already on
  screen when its file is taken off this device learns it only when the thread is loaded again. Commit bdd9df2.

- **The sources folder of a project is watched by the app: what is saved there is in the space, with no message
  and no agent** (2026-12-09; Guy's words, his rule and his three answers are on "A project's sources" in Next).
  A file saved in `<the project's folder>/sources/` (or a folder inside it) by anyone, a person in Finder or a seat
  at work, is shared by the app itself: put in the project's space at the same path, listed under Files on every
  device ("in sources/threads"), brought down there and put at the same path in that device's own sources folder.
  No message is written, nobody is woken, nothing costs a token, and no seat needs to exist. Any device that has
  the project's folder may add a file (Guy's second answer). A file that changes is shared again and Files shows
  the newest for that path; the one before is dropped from each device. A file dropped in the conversation (which
  the app already put in `sources/`) is not shared a second time. How: the daemon looks at the folder when the
  folder says something changed, with every keep pass and every 30 s (`room.scanSources`, `src/room.js`), and
  says what it found with a signed `source` record that carries the file and is not a message (`src/proto.js`;
  anyone who may write in the room may sign one, and it is taken only for one file inside `sources/`). Left out
  by itself: hidden files, keys and certificates (`.key`, `.pem`, `.p8`, `.p12`), logs, half-written downloads,
  `node_modules`, links that lead out of the folder, empty files; a file is taken once it has been still for 2 s,
  and at most every 30 s. A file a person changed here is never written over by one from another device: theirs
  is shared and is the newest. A file an admin removed from the room does not come back this way. Twelve tests
  (`test/file-keep.test.js`), two for the page; proven on two throwaway devices run from this source on a
  network of their own, with no seat on either: a file saved in `sources/threads/` was under Files on both after
  9 s and in the other device's folder after 11 s, a change to it reached the other folder in 4 s with one file
  listed, a file saved on the second device reached the first, a `.env` was not shared, and a picture dropped in
  the conversation was listed once. The page: looked at on the live dev page, phone and desktop. Commit be44938.
  In the source only: the installed 0.3.21 gets it with a test build or a ship, on Guy's word; the phone has no
  project folder, so there it lists and opens these files and adds none (its copy of `src/` is due before a phone
  bundle). Left (pieces 4 to 6 in Next): a deletion in the folder stays local; two devices changing the same file at
  once, the last one shared is the file; over 1000 files the rest wait; a device on the version before (tried beside
  one on this source) lists these files too, every version of one and not only the newest, shows a folded "source"
  line for each in the conversation, and goes on talking and taking dropped files as before; a project's folder that
  is a git repository has a `sources/` folder to commit or ignore.

- **What is shared in a project's conversation is in the project's folder, where its seat can read it**
  (2026-12-09, debug note `2026-12-09T19-15-39`; Guy's words are on "A project's sources" in Next). The fault: a
  picture dropped into a conversation was kept only among the room's own files, in the daemon's data folder
  (`~/.rkeychat/rooms/<room>/files/incoming/`), and that folder holds this device's keys, so no seat may read
  anything in it, whatever it is allowed: the seat answered that it could not open the picture, with no card to
  allow it. The same was true of every file that came from another device. Now, in a project (a room with a
  folder on this device): a file dropped in, shared by a command, or come down from another device is also put in
  `<the project's folder>/sources/` (`room.placeInFolder`; a clone where the disk makes one, so no second set of
  bytes; a name already taken by other bytes gets "name (2)", the same bytes are that file; nothing of the project's
  is ever written over; a name from another device cannot leave the folder or make a hidden file). The seat's turn
  names that path instead of a command that led to the forbidden folder, `rkeychat get` hands a seat the same path,
  and an older file is put there the first time a seat is told of it. A file shared from inside the project's
  folder is where it is, no copy. The room's own copy is still the one that is shared, so the copy in `sources/`
  is the person's and the seat's to change. A chat with no folder, and the phone, are as before. Where each copy
  is, is kept in the room's `files/placed.json`. Eight tests (`test/file-keep.test.js`); proven on a throwaway
  device run from this source: a picture dropped into a new project landed in `sources/`, its seat woke, read it
  from there and said what was in it, and a file the seat posted from `sources/x/` was listed with no second copy.
  Commit a712a0a. In the source only: the installed 0.3.21 and the phone get it with a test build or a ship, on
  Guy's word; the phone's copy of `src/` is due before a phone bundle. Added the same day (f0ba7a8), on Guy's
  rule that no core function waits for an agent: the room's own pass (`placeShared`, with the keep pass: at the
  start, after a new file, when a device connects) puts every file already shared in the project in `sources/`,
  so nothing waits for a seat to be told of it; a copy the person deleted from the folder is not put back by it. Left: taking a file off this device leaves
  its copy in `sources/` (it is in the person's folder); a second device that has the project's folder puts a
  seat's `sources/x/a.jpg` at `sources/a.jpg` (the watched folder, with paths, is the answer); a project's folder
  that is a git repository now has a `sources/` folder to commit or ignore.

- **Emoji reactions behind one emoji-plus, closed by a press anywhere else** (2026-12-09, debug note
  `2026-12-09T18-56-11`; Guy's words are on the entry in Next). A press on a message now opens three icons under
  it, the bold filled emoji-plus, Reply and Copy, and no emoji. The emoji-plus opens a pill below it: the six most
  used, the standard set filling it to eight, and a plus at its end for the whole list. A pick gives the emoji and
  closes everything; so does a press anywhere outside the message, and Escape. It is PearKit's tool from its
  branch `feat/emoji-reactions` (the button, the box, the rules for the pill and its place), staged in
  `app/src/pending-pearkit/` with the message row that uses it; `vite.config.ts` puts that row in place of
  PearKit's, so phone and desktop draw the same one. Ten tests of the pill's rules (`reactionsLogic.test.ts`);
  walked through on the dev page at a phone's size and a desktop's (open, the pill inside the window, closed from
  the pill and from the icons alone, one message taking over from another, a pick shown as given, the plus opening
  the list, Escape), pictures looked at. Commit 7d6845c. On the dev page and in `app/dist`; not in the installed
  app or on the phone until Guy asks for a test build or a ship.

- **A file a seat posted could not be opened, on the very Mac it was posted from** (2026-12-09, debug note
  `2026-12-09T18-56-11`; Guy: "it timed out and said nobody has it, while obviously somebody should have it because
  this agent is literally on this computer, the file is on this computer, the folder is on this computer ... So that
  is clearly just a bug"). Two faults, both found in the Mac's own records. (1) A seat's `rkeychat send --file`
  names no room; the file was shared into the device's first room and the message was posted where the seat was
  working, so nobody in the project could ever get it. (2) A file was shared in place, from where it lay; the seat
  wrote to tweets.md again twenty minutes later and the bytes behind the shared hash were gone from every device.
  Now: sharing takes the seat's room, as the message does; a message whose file sits in another room of this device
  moves it over first, and the other room stops offering it; the room keeps its own copy of what is shared (a clone
  on a Mac's disk, so no second set of bytes; a file over 1 GB only where the disk can clone), so the original may
  change; the same file shared again unchanged is the same copy. The message that said "undefined peer(s)
  connected" counts them. `src/room.js` (`shareFile`, `takeFileFrom`), `src/store.js` (`sharedDir`),
  `src/server.js`, `bin/rkeychat.js`; four tests in `test/file-keep.test.js`; proved on a real daemon with two
  rooms on a network of its own (the original changed, the page still got the file as shared; a file shared into
  the wrong room moved, one record withdrawn there). Commit 6045024. Test level: not in the installed app until a
  ship, and the phone's copy of `src/` follows then.
  Left: the tweets.md already posted cannot be brought back (ask the seat to post it again once this runs); its
  listing in the first room's space (no message shows it) is still there on the installed app; old files of the Lab
  that one listed device never delivers are asked for again every half hour (a listed device is not an online one:
  `providersOf` counts both).

- **Invite and join, part 1: Join with key, a knock that lasts, guests and the agents** (2026-12-04; Guy: "we have a
  way to invite them from the settings, but we actually have no way to join"; "lets jsut go with part 1 and make a
  release"; "Link is good once, but always requires approval"; a guest "can't act without my approval OR if i give
  the user approval to use and wake the agent"). Home starts with "Create new" and "Join with key" side by side
  (PearDrive's two tiles, staged as `pending-pearkit/StartTiles`). A pasted invitation knocks and is answered at
  once; the knock then waits, on both devices and across restarts, with no clock (it gave up after 3 minutes and lived
  in memory), as "Waiting to join Org › Project › Conversation" under Home and in Activity until a yes, a no or "Stop
  asking". The owner sees "… is knocking" with Reject, Let in, and Let in with the agents, in the conversation the
  link was made from, in the project's settings above the one "+ Invite" button (`components/Invitations.tsx`), and
  in Activity. A guest's message wakes no agent until the owner allows them (a signed, owner-only 'allow' note;
  Members › "Let them use the agents"), and a turn a guest started gets no Auto: every permission asks the owner.
  Found and closed on the way: a guest whose device had no account of its own counted as one of the owner's keys
  (lesson `a-guest-without-an-account-looked-like-the-owner`); the tests wrote into the real data folder (lesson
  `tests-wrote-into-the-real-data-folder`). Proved on two practice devices (knock past 3 min, both restarted, yes,
  join, the agent switch both ways). Left in Next: parts 2 (scope) and 3 (the sidebar's foot). Commit 69a7cfb. Shipped and
  released on Guy's word as desktop 0.3.16 (27670cf, signed and notarized, on the update channel); the iPhone installed
  over the cable; the APK 0.3.11 (debug-signed, the Android keystore does not exist yet) in _deliveries with its record.
- **A long debug note was refused and lost** (2026-12-04; Guy: "I recorded a 5-second memo as a test, and it did
  actually save, but I recorded another 8-minute one ... it did not save, and it's not in the folder"; "why is there
  an upload limit? This should be a pearcore space and there's no upload limit. There's a MESSAGE limit"). The page
  sent the recording base64 inside JSON to a route held to 8 MB, one pearcore message's size: ~7.7 MB of voice became
  ~10 MB and was refused, and PearKit's button dropped the error, so nothing said so. Now the recording is streamed to
  the note's folder as it is, any length (`POST /api/debug/note-audio`), then the steps; a phone daemon without the
  route still gets the old JSON; a note that cannot be saved is downloaded on the device and a message says so. A
  note id made of dots could name the folder above; cleaned. Proved with 30 MB through a throwaway daemon. Lesson
  `a-long-debug-note-was-refused-and-lost`. Left for PearKit (after the develop move): the button itself should say
  when a save fails. Commit bf64171.
- **The freeze, and a new project in an organization** (2026-12-03; Guy: "I was trying to start a new project in
  Bitcoin Audible ... it was still trying to go to [~/rKeyChat] ... it said, oh, there's already one called Bitcoin
  Audible ... I woke the agent, but then the agent didn't respond ... the app has 200 notifications of hit an error ...
  Do a little hunting"; commit `b3f64b4`).
  1. The freeze: the Beta was moved into `~/Applications/Pear Betas/` while it ran, so starting an agent with the app's
     own program failed every time, and each failure woke the agent again at once (42,000 tries; the daemon at 100%
     CPU). A failed turn now rests (5 s, doubling to five minutes; a new message from a person tries once more); a
     moved app says "quit rKeyChat and open it again"; Activity keeps one unread "hit an error" per agent and
     conversation. `test/agent-rest-after-failure.test.js`, lesson `an-app-moved-while-running-could-not-start-its-agents`.
  2. New project in an organization with no folder set in Settings: offered the folders its projects already live in
     (the project named like the organization first: ~/Podcasts/Bitcoin Audible, then ~/Podcasts), before
     ~/rKeyChat. `learnedPlaces` in `src/places.js`, tests in `test/places.test.js` and `app/src/store/places.test.ts`.
  3. A folder chosen that already is a project (or a projects folder) gets the new project inside it, named after the
     name typed, instead of "already a project"; "This folder is the project" is the other choice. The button is
     "Another folder…" (the default-folder box has its own "Choose a folder…"). GUI test "new project: …".
- **Removing a person, and adding them back** (2026-12-02; Guy: "there should be no wait on when the owner can
  re-add a user or key that was removed ... i want nothing to feel trapped or irrevocable in this system ... But
  while a key is banned/removed, it should not be able to request joining again ... it should be sitting in the list
  showing that i banned them and then should be able to undo right there ... I may want to ban them globally, or
  from just a single room"; commit `a7072ad`). Before: only the classic page removed anyone; the shell listed
  removed people as members; a removed key waited an hour and needed a new invitation.
  1. rKey, member rules 2 (its branch `reinstate`, vendored as `vendor/rkey-a698e13.tgz`; that archive was replaced 2026-12-30 by
     `vendor/rkey-9682dba.tgz`, rKey 0.0.3 on its master, which holds it): no wait, and the owner's
     undo, a signed `reinstate` statement: the key and everything under it is back at once, with nothing asked of
     the removed device.
  2. The daemon: Remove from this project or from every project of mine; Add back (here, everywhere, or from the
     list with no project open); an invitation used by a removed key is refused at once and the owner is not
     asked; Delete from the list and Show again (this device only). CLI: `rkeychat remove`, `add-back`, `removed`.
  3. The shell: Remove… on a member (the dialog asks where); "No longer here" under Members with what happened, Add
     back and the ✕; "Removed from every project" in Settings. Words and rules in `app/src/store/people.ts`.
  4. Older devices (roadmap piece 5): every device says which member rules it knows; Add back names the devices
     that will not follow until they update; a device that meets a statement it does not know says so above its
     members.
  Proven: `test/removed-and-back.test.js` (12), `app/src/store/people.test.ts` (14), two GUI tests ("members: …"),
  two headless practice devices through the whole of it including a restart of the owner's daemon, and the real
  shell on the practice profile. Rule: `docs/removing-and-deleting.md`, "People". Lessons
  `a-new-member-rule-leaves-older-devices-behind`, `a-notice-sent-before-the-list-it-reads-was-saved`.
- **One kind of link: the old tagged codes are gone** (2026-12-02; Guy: "in the latest version of rKeyChat I STILL
  have [the old tagged] keys in the settings ... We need to remove ALL reference to those old link types ... so we
  never have this conflict again"; commit `e814643`). Why they were still there: the invitation was added beside
  the codes in October and never in place of them. The project's settings asked the daemon's oldest route for "the
  invite"; the classic page offered "Send a code instead"; the CLI kept `request` and `approve`; the README and
  three setup documents described pasting codes back and forth.
  1. Everything a person sees, types or reads is the invitation: a `pearcore://` link, good once, for an hour,
     approved by the owner. The project's settings have "Invite someone" (the link, how long it is good, "Cancel
     it"); the classic page and the CLI take a link and nothing else; the routes that made and read the codes are
     gone; `rkeychat request` and `approve` answer with the one way there is. The rule: `docs/links.md`.
  2. What devices tell each other became plain data, a room's card (`src/room-card.js`). For devices not yet
     updated the old code still travels beside it, from one file, `src/old-room-code.js` (Next, "Delete the old
     room code"). `test/one-kind-of-link.test.js` fails when an old tag shows up in any other file of the source,
     the shell, the documents or the tests.
  3. Found on the way, by letting two practice devices meet: **the owner's yes never arrived.** The joining
     device sent its request once and the yes waited for it to come again; the person joining waited three minutes
     and was told there was no answer. Both ends mended (`src/login.js`, `test/invitation-yes.test.js`): the yes
     lets the waiting device in at once, on the request that was shown; a waiting device repeats its request; a
     yes the room cannot carry out is told to both people with the reason.
  4. Found the same way: **an invitation used the moment it was made found nobody** in 2 of 7 runs ("0 peers" for
     three minutes, then "no answer"). The device that used it now asks the network again at 4, 10, 20, 40, 80 and
     130 s while nobody is there (the relationship PearDrive's engine was mended for on 2026-12-01).
  5. Proven: unit tests (`test/room-card.test.js`, `test/invitation-yes.test.js`); the screenshot flow
     `desktop-project-invite`; two-device meetings on a practice network: this source with itself, and with the
     last commit's code as owner and as guest (invite, yes, messages both ways, a second room opened from a card);
     the last commit with itself (the yes never arrives: older than this work); and on a network that holds every
     notice back 8 s (this source asked after 12 s; the last commit's guest never). Lessons
     `a-replaced-link-format-stayed-on-screen-for-weeks`, `an-approved-invitation-waited-for-a-request-sent-once`,
     `an-invitation-used-at-once-found-nobody`. The test build shows it at its next start. `app/dist` not made
     again, no ship, the phone not touched.

- **The tabs: the gap in the lit edge travels with the open tab** (2026-12-01; Guy: "the tab system has the blank
  areas of the green outline stuck in a specific distance rather than traveling with the tab itself as i make the
  window bigger. This is a design structure problem of the component itself. Come up with a new design to ensure the
  tab and gap and outline all travel together and then propose a new build for the tabs in pearkit"; commit
  `6ec85df`, PearKit `0489397` on `feat/chat-shell`). Measured before: at 1100 wide the open tab and the gap both
  at 845 to 895; at 1500 wide the tab at 1245 to 1295, the gap still at 845 to 895. The gap was drawn by the page
  from a measurement of where the tabs were, and a wider window only moves the tabs (the title before them takes the
  width), which the web reports to nobody.
  1. PearKit `FolderTabs`, a new build: the top edge belongs to the row of tabs. The open tab carries the edge away
     from itself to both sides, the title's cell and the debug button's cell carry it on to the corners, and the page
     draws only its corners, sides and bottom (`FolderTabPage openTop`). Nothing is measured; the gap is the tab.
     Its story "The edge travels with the open tab" tests itself at three widths.
  2. Here: the row lost its side padding (the row is now as wide as the page); the title and the debug button keep
     their own distance (`ConversationPane.tsx`). `desktop-tabs-travel` in `app/scripts/screens.mjs` widens the
     window to 1600, changes the tab, narrows to 900, and throws when a piece of the edge is not at the open tab.
  3. Lesson `a-join-drawn-from-a-measurement-stayed-behind`. Proven in the mock and in Storybook; the test build
     shows it at its next start. `app/dist` not made again, no ship, the phone not touched.

- **The start and the ship find the installed app by its executable** (2026-12-01; Guy, after the first try: "rKeyChat
  Beta did not start (code 1)"). The start looked for the installed app with `pgrep -f` on its path, which also finds
  any process that NAMES the path: it found the agent's own waiting command, told an app that was not running to
  quit, waited 30 s and gave up. Now `scripts/installed-app.sh` (sourced by `start.sh` and `ship-app.sh`) reads
  `ps -axo pid=,comm=` and keeps the executable itself; the ship ends what is left by process number instead of
  `pkill -f`. `test/installed-app.test.js`; lesson `a-process-is-found-by-its-executable`; PearDrive's and
  PearDrop's scripts have the same lines (reported in `start-and-ship-findings.md`, not changed from here).

- **`npm start` is the test build; "rKeyChat Beta" is its icon** (2026-12-01; Guy's decision for every app: test
  build, ship, release, "Is this a test build, a ship or a release?"; the standard is
  `~/Anjou/_publishing/start-and-ship.md`, PearDrive the model; commit `3978fd3`). Before: no `start`; `npm run app` ran `electron .`
  in the repo's own Electron on the real data, with no mark, fell back to a child daemon because the database module
  was compiled for plain Node, and Pearkit's updater would have named the Electron bundle as the place to install.
  1. `scripts/start.sh`: the one global Electron (`node_modules/.bin` off the PATH), the database module compiled
     outside the repo into `.start/sqlite` (`electron/from-source.cjs` hands it over; `node_modules` stays Node's),
     the shell bundled into `.start/shell` when its source changed (`app/dist` untouched), the mark, then `exec` of
     the launcher's Electron. `"app": "electron ."` removed.
  2. The mark "from source · branch, commit": the window title, a label at the top of the page, Settings › Updates
     ("a test build from source (…)"; `runningInfo().mark`).
  3. `-- --practice`: `~/.rkeychat-practice/<name>/` with its own data, keys, port, window data, projects folder and
     a network on this Mac only (`scripts/practice-network.mjs`, pearcore's `bootstrap`); runs beside the installed
     app. `-- --check` opens no window. `RKEYCHAT_SHOT=<file>` has a test build save a picture of its own window.
  4. No place to install an update in a test build: `electron/updater.js` (`installedAt`), `test/updater.test.js`.
  5. The Beta icon: `~/Applications/rKeyChat Beta.app` from the shared tool (`--if-stale --print-path`, the
     say-fault trap, one tile in the Dock).
  6. The ship refuses uncommitted work and tells the app to quit only when its process was seen; nothing else about
     it changed, and it was not run. `AGENTS.md` holds the rules (`CLAUDE.md` is a link to it); README,
     `docs/DESKTOP.md`, `docs/updates.md` say the same.
  Proven: `npm start -- --check`; the practice window twice (mark in the title, the page and `/api/state`; port 4455,
  the installed app and `~/.rkeychat` untouched; quit by process number, the network helper ended with it); 127 unit
  tests, 160 shell tests, the lessons check 40 passed, 0 failed. Not proven: the real data (Guy's first run).

- **Shared files are simply here: no "Active", a tick, a touch opens** (2026-12-01; debug note
  2026-12-01T12-57-44: "everything is basically always active … I don't even want to worry about that", "all the
  files and everything should just be default downloaded. And then … I can individually delete them", "I want to
  click to open it"; commit `df5f2b1`, PearKit `4fa658d` on `feat/chat-shell`).
  1. Words: nothing says "Active" or "Unavailable". A file on this device shows a small white tick; one that is not
     says "Not downloaded" (dimmed when nobody online has it). PearKit: `FileViewItem.here`, off by default.
  2. Default download: every file shared in a conversation comes down on every device on its own, two at a time,
     with a growing wait after a failure (`src/file-keep.js`, `Room.keepFiles`). "Download all" is gone.
  3. Remove from this device: in the file's menu, after a question. The daemon withdraws the device's offer in
     pearcore, deletes the room's copy (never an original outside the room's folder) and remembers the choice, so
     the file is not fetched again until someone asks for it (`POST /api/files/remove`, `Room.removeLocalFile`).
     The page's first line says how much the files here take.
  4. A touch opens: pictures, video and sound in PearKit's `MediaViewer` (its media player); Markdown drawn as
     Markdown and logs, code and tables of text as text in a new `DocumentViewer` (staged in
     `app/src/pending-pearkit`). PearKit: `MarkdownText softBreaks`, off by default, so a document wrapped at a
     column reads as paragraphs.
  5. No link is copied anywhere: the menu and the viewers offer "Save a copy" on a computer and nothing on a phone.

- **The files page on PearKit, real tabs, solid icons, the dock on the edge** (2026-12-01; Guy: "the file viewer
  for the rkeychat rooms. Right now is a generic list with little options or interactivity. This is the perfect
  place to lean on pearkit"; commit `07aa358`, PearKit `95bfc13` on `feat/chat-shell`).
  1. Files: PearKit's `FileViews` in its three looks (list, expanded, grid; the choice is remembered), with
     PearKit's own words and progress pie. A file shared in the space that is not on this device says "Not
     downloaded"; a touch downloads it and the bar moves with the daemon's own numbers (`file-progress`, and
     `fetching` in `GET /api/files` so a page opened mid-download shows it); "Download all" when several wait; one
     nobody online holds says so. Rules in `app/src/files.ts`, tests in `files.test.ts`.
  2. Tabs: the header's three buttons are PearKit `FolderTabs` (the pearcast design: the open tab is fused into
     its page and its lit edge runs on round the page), icons only, after the conversation's title. The project's
     settings are the third tab's page on the phone and the desktop; ⌘I goes there and back.
  3. Icons: a third PearKit set in the media player's family (Phosphor fill, names ending `-solid`), on the tabs,
     the dock and the desktop sidebar.
  4. Dock: attached to the bottom edge, full width, larger (27 px icons), no words under them.
  5. PearKit: tabs, dock buttons and the view switcher now write `aria-selected` (react-native-web 0.21 stopped
     doing it from `accessibilityState`, so a screen reader could not tell which was open).

- **The phone app starts again, and a bundle that cannot start is refused** (2026-11-30; Guy's screenshot: "Something
  went wrong starting up: … 'node:child_process' does not provide an export named 'spawnSync'"; rkeychat--mobile
  cf227c6 and 52fcf95). 0.3.15's `src/trash.js` imported a name the phone's stand-in for `child_process` did not
  have, and one missing name stops the whole daemon from loading.
  1. The stand-in has `spawnSync` (it answers "not available on this device").
  2. `npm run bundle` on the phone now loads the daemon under Bare on the Mac before it packs
     (`bare/link-check.mjs`): the same sentence the phone would show stops the build instead.
  3. Every bundle refreshes the installed copies of the stand-ins (they were copies made at install time; the pino
     fix had never reached a phone).
  4. The phone's boot log is cut back at each start, so the Mac can always pull it (it had passed the 20 MB the cable
     copy allows).

- **Delete anything, from anywhere** (2026-11-30; debug note 2026-11-30T16-43-12: "I just need a universal delete";
  commit 20602f4, 0.3.15). All in `docs/removing-and-deleting.md`.
  1. Conversations: delete from the row menu, a right click, a held finger, a slide on the phone, the Conversation
     dialog and the Archived list; a question when it has messages, Undo in the toast; gone on every device.
  2. A right click on a row opens the menu its ⋯ opens, hanging from the ⋯ ("as if I've hit these three dots").
     Conversation rows show a ⋯ on hover.
  3. Spaces by role: Remove from this device and Delete space for everyone on the device that holds the key;
     Remove and Propose deleting on the owner's other devices; Leave this space for a member.
  4. A deleted space stays with its members to read: greyed, "@owner deleted this space on …" in place of the
     composer, one way out (Remove from this device).
  5. The folder: a switch in the dialog, off by default, only on the device that holds it, and to the Trash.
  6. Proposals: the phone proposes, Activity on the Mac shows it with Review, Approve does it there.
  7. Phone: hold a row for its menu, slide it left for its actions; sliding no longer switches organization.
  8. The Debug button shows its word and sits level with the header's buttons; the project panel opens under the
     header, which stays, and its edge drags like the sidebar's (width remembered).
- **Agents may run the lessons check** (2026-11-30; Guy: "The requests for approval never came in. I would approve
  them otherwise"). Leaf Note's `_publishing/lessons/check.mjs` was refused six times as a business folder, which
  refuses without asking, so nothing reached Guy and it stopped before building. `<workspace>/_publishing/lessons` is
  now open; the rest of `_publishing` and every other `_` folder stays closed. The step no longer also says "nobody
  to ask" for a refusal that never asked. Check `agents-may-run-the-lessons-check`.
- **Code blocks copy the exact code** (2026-11-30; debug note 2026-11-30T13-50-18: "simply clicking tapping on this
  block right here should copy it ... It should never ever copy anything other than the explicit full code"). A tap on
  a code block copies the text between its fences, with a copy mark that shows for a moment on touch or hover and a
  tick once copied; it no longer opens the message's actions. Every fence form (```` ```bash title ````, `~~~`, four
  backticks) is now read as code; before, those became text and lost `*`, `_` and `\`. Every line is shown, wrapped.
  PearKit 3cd0391; check `code-blocks-copy-the-exact-code`; screenshot check `phone-code-copy`.
- **Project folders per organization** (2026-11-29; Guy: "under Anjou, I can give access to the Anjou folder, and
  then when I start the project, like Leaf Note, I can designate that that's where it originates from ... prompt the
  user to choose a place for projects to go by default"). Settings → Project folders lists the folders on this computer
  and the organizations each serves. New project offers that organization's folders first, then the default projects
  folder, and asks for the default until someone chooses it. A project requested from another device lands in its
  organization's first folder there (`src/places.js`). The four seats that had landed in `~/rKeyChat` (Leaf Note, Memo,
  Business Manager, Pearkit Studio) were moved to `~/Anjou`, with their keys and conversations.
  Open: choosing among another computer's folders from the phone (it would need that computer to publish its list).
- **Nothing missed while the phone slept** (2026-11-28; Guy's debug note 2026-11-27T22-19-20: a reply "never came in,
  but it is sitting on the desktop version"). The phone had the record; the screen did not. After a reconnect, a
  catch-up batch or a return from the background, the open conversation now loads again (`app/src/store/gap.ts`).
  Debug notes from the phone now reach Claude by themselves: the `rkeychat-debug-notes` watcher in
  `~/Anjou/pear-watchers` transcribes each new note and wakes @claude in rKeyChat Lab.
- **Permissions the owner grants from the chat** (2026-11-28; Guy, 2026-11-27: "permissions inside this app and for
  access on the macbook that is approved by me safely but within the chat session"; carries the old Next item
  "`allow_always` persistence"). Four pieces: (1) "Folders this project can see" in the project pane, signed
  owner-only grants; (2) "Allow for this project" on an ask, granting the folder or program it names; (3) an
  unanswered ask waits a day instead of being refused after ten minutes; (4) read-only shell commands are judged as
  reads, and keys and `_` folders are never opened (docs/project-agents.md "Grants").

- **Every message reaches the open chat after a reconnect** (2026-11-27, Guy: "We need to make sure that the space syncs
  every single item in the conversation the second a reconnect happens… There's a whole message in the conversation
  that is missing"). The Memo by Anjou agent's 17:11 reply was on the phone (its log held it, fetched in the catch-up
  batch when iOS restarted the backend) but never drawn: catch-up records were stored quietly and the page was never
  told, and a stream the browser reopened by itself did not count as a reconnect. Now the room says `caught-up`, the
  server pushes `resync`, the page reloads that room's threads, and any reopen reloads everything (lesson
  `caught-up-messages-never-reached-the-open-chat`). Open: the phone has no wake for a message while it is closed
  (push notifications), so it catches up only when opened.
- **Files in the conversation** (2026-11-25, Guy: "I should have a minimal small view where the images drop right into
  the conversation… a PearKit item for this with variations for multiple images or files… show up in the files list…
  and I need to be able to view it"). Shipped: PearKit `Attachments` (one picture keeps its shape, two side by side,
  three as one over two, four or more a grid with +N; other files as chips) and `MediaViewer` (the shared MediaPlayer
  full screen, next/previous, share); the shell's file URLs now reach the daemon's `/api/file` route (they pointed at
  the voice-memo route and 404ed, which is why the Leaf Note icons never showed); thumbnails and the viewer in the Files
  tab; a shared picture carries its size. Open: a native video engine on the phone (the viewer shows pictures there;
  video and sound through the web engine inside the webview), a share sheet on the phone (today the link is copied).
- **In-app updates and one rKeyChat in /Applications** (2026-11-25, Guy: "add our auto internal update module like we
  have in PearDrive, it should be available in PearKit as a main module… one main .dmg app in my Applications folder
  which we can continue to sign and update… one location with one main way to launch it"). Shipped: `pearkit/updates`
  (the release record and the UpdateChannel, from PearDrive's updater) and `pearkit/electron`'s swap with the previous
  copy kept out of Spotlight's sight and the way back; rKeyChat's channel Space over `_deliveries/rkeychat-desktop/`,
  Settings › Updates, the sidebar notice, `npm run ship` and `npm run release`. `docs/updates.md`.
- **First run and the first build for someone else, 0.3.0** (2026-11-24, Guy: "think about the flow of starting the
  app from nothing… a very clear in-your-way prompt to connect your AI… PPQ as a dedicated option, OpenRouter,
  llama.cpp… where do you want your projects to live… leave the option to skip them… a clean embossed block on the
  home page"). Shipped: name → Connect your AI (Claude login from the app, PPQ, OpenRouter, llama.cpp, another
  gateway) → Where projects live → Ready, every step skippable; the "Connect your AI" block stays on Home until an
  agent is connected; Settings › AI and › Debug "Follow". Mac dmg (signed, notarized), Linux AppImage and deb from
  the tag workflow, Android APK (debug-signed). `docs/first-run.md`; commits b6bb150 … dfdd636, PearKit
  feat/chat-shell bd1df1d (SetupStep, ChoiceCard, CalloutBlock).
