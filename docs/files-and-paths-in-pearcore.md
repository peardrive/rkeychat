# Files and paths in pearcore: one box for all of it

A proposal (Guy, 2026-12-27: "propose a full ecosystem fix inside of pearcore to solve this and other file
registration/path problems in the future. We've hit a ton of these and I want to feel like this side of things has a
nice box wrapped up on it finally"). Piece 1 is built in rKeyChat's two vendored copies of pearcore (b760a69).
Nothing else here is built. It is written for whoever works in pearcore, and for every app on it: PearDrive,
PearDrop, rKeyChat, pearcast.

## What went wrong so far

Ten faults in seven weeks, in three apps. Each was fixed where it showed. Each has its entry in
`~/Anjou/_publishing/lessons/entries/`.

| When | What the person saw | What was underneath |
|---|---|---|
| 2026-11-11, PearDrop | After an update the iPhone lost every saved file and share | whole paths kept; the iPhone moves the app's folder at every install |
| 2026-12-24, rKeyChat | The same, six weeks later, in another app: the phone's own pictures "Not downloaded" | the same |
| 2026-11-20, PearDrive | Saving a file made a folder named after another member's disk folder | a place on one device's disk used as the file's name for everyone |
| 2026-11-21, PearDrive | A file changed for one Space was published into every other Space | a record found by its place on disk, not by its Space |
| 2026-11-12, PearDrop | One file fetched twice became two files in the share | a record found by its name, not by its content |
| 2026-12-24, rKeyChat | A file shared again under the same name could never be downloaded | a request named the path, not the version |
| 2026-11-12, PearDrop | A link died when the first sender left: phones holding the file did not pass it on | a downloaded file was not a held file |
| 2026-12-24, rKeyChat | A device that downloaded a file could not hand it on | a downloaded file was kept without its hash tree |
| 2026-12-24, rKeyChat | A download taken up again ended the daemon | the temporary file opened in two places |
| 2026-12-24, rKeyChat | A fetched file was offered where nobody looked | each app decides by itself where a fetched file stands in the Space |

## The four causes

Ten faults, four causes. Fixing a cause closes its faults in every app at once.

1. **A file's place is written as a whole path on one disk.** That path stops being true when the folder moves,
   and it means nothing on another device.
2. **A record is found by where it is, not by what it is.** A place on disk, a name in the Space: two different
   files can share either, and one file can have several.
3. **There are many doors to a local file.** Every part of pearcore, and every app, reads the path from the record
   and opens it. Each finds out in its own way that the file moved, changed or is gone, and each repairs it (or does
   not) in its own way. A record holds no size and no time, so "changed since" cannot even be asked cheaply.
4. **"This device holds the file" has half-states.** Bytes without a tree. A download with rules of its own. And two
   copies of the engine, the computer's and the phone's, patched one by one: 16 source files differ between them
   today, so every fix is made twice and can be missed once.

## The proposal: eight pieces

Each can go in by itself, in this order. Each closes a cause, not a fault.

**1. A place is a named folder and the way from there. (Built in our copies.)**
A record holds `@data/rooms/x/a.png`, never `/var/mobile/.../EE17.../rooms/x/a.png`. The app says where each named
folder is when it starts (`createCore({ roots: { data: ... } })`). pearcore turns the kept form into a whole path
only for the run, at the one place where it reads and writes its records. Callers still see whole paths, so nothing
else changed. A folder nobody named in this run means "not available here", never a wrong path. One file holds the
rule (`src/utils/keptPath.utils.js`, no imports, Node and Bare), and the apps use it for their own records too.
Still to do: more names than `data`. A Space's own folder on a computer (PearDrive's, a project's in rKeyChat) should
be a name with a stable id (`@space-3f2a/sources/a.pdf`), so that moving or renaming that folder is one line changed
in one place. Today those paths stay whole: on Guy's Mac rKeyChat holds 191 of them, all in project folders.

**2. A record is one file in one Space, known by its content.**
The key of a record: the Space, and the content's hash with its size. The path in the Space is a label on it, and a
label can change or repeat. A request for bytes names the hash, not only the path. A file that changes on disk makes
a new record in the Space that asked for it, and touches no other Space. Closes: published into every Space, two
files from one, the same name twice.

**3. One door to a local file.**
`locate(record)` is the only way anything reaches a local file: to send it, to open it, to offer it, to take a
download up again. It answers one of four: here (with the path), changed, gone, folder not named. The record gains
the file's size and time, so the answer costs one look at the file, no hashing. One repair lives behind the door
(look where the folder is now; check size, then hash, before believing it), and one event tells the app. The repair
we built on 2026-12-24 and 2026-12-27 moves in here; today it believes the first file it finds at a likely place,
without checking its size.

**4. Held means whole.**
A file a device holds is bytes, its hash tree and its record, however the bytes came: shared here or downloaded.
One state, "held", and only a held file is offered. A download that finishes becomes held in one step, with its
tree. Closes: could not hand it on, did not share onward.

**5. A download is a record with one life.**
Asked, coming, held, or stopped: one small state machine, one owner of the temporary file (kept in the data folder
under the content's hash, so it survives a restart and a moved folder), one place that opens it. Where the finished
file goes is a place in the form of piece 1. Closes: the daemon ended by a resumed download, and PearDrop's
fault of November, the download that started again by itself after Cancel.

**6. A check at start, a proof on demand.**
At start: one look at each held file through the door of piece 3, with no hashing. What
moved is found, what changed or is gone is said to the app once. On demand, or in the background on a computer: the
full hash of a file against its record. Today a wrong record is found only when someone asks for the file.

**7. Every fault is a test, on both runtimes.**
One suite in pearcore, run on Node and on Bare: the data folder moved between two starts; the same name shared
twice; one file in two Spaces, changed in one; downloaded, then handed on to a third device; a download stopped and
taken up; a file changed after it was shared; a folder not named. The ten faults above become ten tests that stay.
rKeyChat's `test/kept-path.test.js`, `scripts/proof-files.mjs` and the phone's `bare/paths-check.mjs` are the start.

**8. One engine for files, not two.**
The registry, the downloads and the trees become one module that pearcore and pearcore-mobile both take, with the
runtime's differences (the file system, the database driver) behind a small seam. A fix is then made once. This is
the largest piece and the one that keeps the box closed.

**Bringing old devices along.** Every piece reads what the version before wrote, and changes it once at sign-in,
as piece 1 does now. New columns beside the old one; the old one is read for one version and then dropped. A step
back to the version before must lose nothing: piece 1 was proven that way (0.3.30 reads the new form as a path that
leads nowhere and finds the file by itself).

## What exists today

- Piece 1 for the data folder: rKeyChat b760a69, in `vendor/pearcore-156a268-resume-rate-files-paths.tgz` (the
  change alone: `vendor/pearcore-156a268-paths.patch`) and the phone's
  `bare/vendor/pearcore-mobile-0.1.0-bare.4-resume-files-paths.tgz` (`pearcore-mobile-paths.patch`). Proven on two
  practice devices with the phone's folder moved, and under Bare. In no build yet.
- Pieces 2 to 8: not built. Parts of 4 and 5 exist as patches in rKeyChat's copies since 2026-12-24 (a downloaded
  file keeps its tree; the temporary file is opened once).
- None of it is in pearcore itself: both patches are ours, in our archives.

## To decide

1. **Into pearcore itself?** The two patches can go upstream as one issue with this page and one pull request for
   piece 1. Posting is done under your GitHub name, so it waits for your word.
2. **Who builds pieces 2 to 8:** this session in a branch of pearcore for review, or pearcore's own maintainers
   from this page. Pieces 2 and 8 change how every app talks to pearcore; they need its maintainers' yes either way.
3. **The order.** Suggested: 3 and 4 next (they close what still bites daily and change no format between
   devices), then 7, then 2 and 5 (both change what devices say to each other, so every app updates together),
   then 6, then 8.
