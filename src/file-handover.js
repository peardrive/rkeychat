// A file of the room, handed to a seat that asks for it: access comes from the room, not from a folder.
//
// Found 2027-01-01 (Guy, rKeyChat Lab: "You might not have access to the folder, but you do have access to the
// space ... it doesn't really matter where that file is coming from because you're not trying to read the folder").
// The PearDrive seat was refused three reads in a row of files Guy had shared into its own room. That room has no
// folder on the Mac, so nothing was put in a `sources/`, and `rkeychat get` printed the room's own copy, which is
// inside the data folder: a place no agent reads (grants.js, SECRET_DIRS). The app handed the seat a path the app
// itself forbids, and no ask was shown.
//
// So a seat of a room with no folder gets the file as a copy of its own, outside every forbidden place: in the
// system's temporary folder, one folder per seat and room, a clone where the disk makes one. The rule that closes
// the data folder is not touched: the seat never learns a path inside it. Copies older than a day leave at the next
// hand-over. The room's own copy stays the one that is shared.

import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'

export const HANDED_FOR = 24 * 60 * 60_000

const safe = (s, max = 40) => String(s ?? '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+/, '').slice(0, max) || 'x'

// the name as the seat will see it: the last part only, never hidden, never leaving its folder
export function handedName (name) {
  const n = basename(String(name ?? '').replace(/\\/g, '/')).replace(/^\.+/, '').replace(/[\0/]/g, '')
  return n || 'file'
}

export const handedDir = ({ seat, topic, root = tmpdir() }) => join(root, 'rkeychat-handed', `${safe(seat)}-${String(topic ?? '').slice(0, 8)}`)

/**
 * @returns {string|null} the seat's copy, or null when there is nothing to hand (no file here, no seat)
 */
export function handOver ({ from, att, seat, topic, root = tmpdir(), now = Date.now() }) {
  if (!from || !att?.hash || !seat) return null
  let size
  try { size = fs.statSync(from).size } catch { return null }
  const base = handedDir({ seat, topic, root })
  // what was handed more than a day ago leaves
  try {
    for (const d of fs.readdirSync(base)) {
      const p = join(base, d)
      try { if (now - fs.statSync(p).mtimeMs > HANDED_FOR) fs.rmSync(p, { recursive: true, force: true }) } catch {}
    }
  } catch {}
  const dir = join(base, att.hash.slice(0, 12))
  const dest = join(dir, handedName(att.name))
  try { if (fs.statSync(dest).size === size) return dest } catch {}
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    fs.rmSync(dest, { force: true })
    fs.copyFileSync(from, dest, fs.constants?.COPYFILE_FICLONE ?? 0)
    return dest
  } catch { return null } // a full disk: the caller says the path it has
}
