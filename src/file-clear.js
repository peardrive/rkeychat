// One download of a file at a time, and a file pearcore already brought down is taken as here.
//
// Found 2026-12-30 on Guy's iPhone ("Literally everything is green… nothing is downloading"): the Mac answered,
// the bytes came, and the fetch still ended "nothing arrived for 90s". pearcore keeps a record of every download
// it has begun and, at each start, begins all of them again by itself. The room, which knows nothing of that, then
// begins its own download of the same file. Both write the same half-made file; the first to end moves it into
// place, the second finds it gone ("ENOENT ... rename", in the phone's log), never says it ended, and the room
// waits out its 90 s. A try that is given up leaves its record too, so each failure added one more download to the
// next start. An app that starts from nothing every few minutes met this on almost every file.
//
// So before the room begins a download: every download of that file pearcore has running is stopped and its record
// dropped, with the half-made file; and if pearcore holds the whole file already (a download of its own ended, and
// nobody told the room), that copy is the answer and nothing is asked of anybody.
//
// No pearcore in here: the caller hands in its pieces.
//   manager.downloadTasks  Map key → task ({ spaceId, rootHash, stop() })
//   rows()                 pearcore's records of this file in this space ({ id, fileSourcePath })
//   pending(id)            is that record a download not ended?
//   drop(id)               forget the record
//   size(path)             the file's size, or null when it is not there
//   remove(path)           delete a half-made file

/**
 * @returns {Promise<{ held: string|null, stopped: number, dropped: number }>} `held`: the whole file, already here
 */
export async function clearDownloads ({ manager, spaceId, rootHash, wantSize = null, rows, pending, drop, size, remove }) {
  let stopped = 0
  let dropped = 0
  let held = null
  for (const [key, task] of [...(manager?.downloadTasks ?? [])]) {
    if (task?.rootHash !== rootHash || task?.spaceId !== spaceId) continue
    try { await task.stop?.() } catch {}
    manager.downloadTasks.delete(key)
    if (!task.downloadComplete) stopped++ // one that ended stays in pearcore's list; it is only taken out of it
  }
  for (const row of await rows()) {
    if (await pending(row.id)) {
      await drop(row.id)
      dropped++
      try { await remove(row.fileSourcePath) } catch {}
      continue
    }
    if (held) continue
    const n = await size(row.fileSourcePath)
    if (n == null) continue
    if (wantSize != null && n !== wantSize) continue // not the bytes that were shared (the original was changed)
    held = row.fileSourcePath
  }
  return { held, stopped, dropped }
}
