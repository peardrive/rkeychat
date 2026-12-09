// Every file shared in a room is kept on every device in it (Guy, 2026-12-01: "all the files and everything should
// just be default downloaded. And then … I can individually delete them … whenever something is shared, it's
// specifically because it's gonna be needed or useful in the conversation"). The rules, without the room:
//  - what to bring down: every shared file that is not here, was not taken out of the room by an admin, was not
//    taken off this device by its owner, is not already on its way, has somebody online who holds it, and did not
//    just fail
//  - a download that failed waits before the next try, longer each time
//  - taking a file off this device deletes its bytes only when they are the room's own copy (inside the room's
//    files folder), never the original a person shared from a folder of theirs
import { extname, resolve, sep } from 'node:path'

export const KEEP_AT_ONCE = 2 // downloads the room runs at once on its own
export const KEEP_SOON = 3000 // how long after a sign (a new file, a peer) the room looks at what is missing
const RETRY_FIRST = 30_000
const RETRY_MOST = 30 * 60_000

// How long after its n-th failure in a row a download is left alone: 30 s, 1 min, 2 min … 30 min at most.
export function retryAfter (failures) {
  return Math.min(RETRY_MOST, RETRY_FIRST * 2 ** Math.max(0, (Number(failures) || 1) - 1))
}

// The files of a room, one per content hash, in the order they were shared. `records` is the room's log as the
// page gets it: a removed message carries no attachments any more.
export function fileAttachments (records) {
  const seen = new Map()
  for (const r of records ?? []) for (const a of r?.att ?? []) if (a?.kind === 'file' && a.hash && !seen.has(a.hash)) seen.set(a.hash, a)
  return [...seen.values()]
}

// What the room brings down on its own, in order.
//   here(hash)      the bytes are on this device
//   blocked         hashes an admin removed from the room
//   removed         hashes the owner of this device took off it
//   fetching(hash)  already on its way
//   providers(att)  how many devices online hold it (a download with nobody to ask only waits and fails)
//   failed          hash → { n, at }: how many tries failed in a row, and when the last one did
export function wantedFiles (atts, { here, blocked, removed, fetching, providers, failed, now = Date.now() }) {
  return atts.filter((a) => {
    if (here(a.hash) || blocked?.has(a.hash) || removed?.has(a.hash) || fetching?.(a.hash)) return false
    const f = failed?.get(a.hash)
    if (f && now - f.at < retryAfter(f.n)) return false
    return providers(a) > 0
  })
}

// Is `path` a file inside `dir` (and not `dir` itself, nor a path that climbs out of it)?
export function isInside (dir, path) {
  if (!dir || !path) return false
  const d = resolve(dir); const p = resolve(path)
  return p.startsWith(d + sep) && p.length > d.length + 1
}

// ---- a shared file's place in the project's folder ----

// The folder inside a project's folder where what is shared in its conversations is put (the owner, 2026-12-09:
// "if I drop something in the agent should be able to access it ... this should go straight to the project's
// folder, so maybe it's the sources folder"). The room's own copy stays where it is, in the daemon's data folder,
// which no seat may read.
export const SOURCES = 'sources'

// A shared file's name as a file in that folder: no path in it, no hidden file, never empty. The name comes from
// whoever shared it, another device included.
export function placedName (name) {
  let n = String(name ?? '').replace(/[\/\\\0]/g, '_').trim()
  if (/^\.*$/.test(n)) n = 'file'
  return n.replace(/^\.+/, '_').slice(0, 200)
}

// The names to try for it, in order: the name itself, then "name (2).ext", "name (3).ext" …
export function * placedNames (name, most = 500) {
  const n = placedName(name)
  yield n
  const ext = extname(n); const base = ext ? n.slice(0, -ext.length) : n
  for (let i = 2; i <= most; i++) yield `${base} (${i})${ext}`
}
