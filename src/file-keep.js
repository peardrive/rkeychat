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
// A file of the project's sources folder comes with a 'source' record instead of a message; of those, the latest
// for a path is the file at that path, and an earlier one is no longer among the room's files.
export function fileAttachments (records) {
  const latest = latestSources(records)
  const seen = new Map()
  for (const r of records ?? []) {
    const source = isSource(r)
    for (const a of r?.att ?? []) {
      if (a?.kind !== 'file' || !a.hash || seen.has(a.hash)) continue
      if (source && latest.get(a.path) !== r.id) continue
      seen.set(a.hash, a)
    }
  }
  return [...seen.values()]
}

// Is this record a file of the sources folder (a 'source' control)?
export const isSource = (r) => r?.kind === 'control' && r.action === 'source'

// path in the space -> the id of the latest 'source' record for it
export function latestSources (records) {
  const latest = new Map()
  for (const r of records ?? []) if (isSource(r)) for (const a of r.att ?? []) if (a?.kind === 'file' && a.path) latest.set(a.path, r.id)
  return latest
}

// What the room brings down on its own, in order.
//   here(hash)      the bytes are on this device
//   blocked         hashes an admin removed from the room
//   removed         hashes the owner of this device took off it
//   fetching(hash)  already on its way
//   providers(att)  how many devices online hold it (a download with nobody to ask only waits and fails)
//   failed          hash → { n, at }: how many tries failed in a row, and when the last one did
//   waits(att)      this device's rule keeps it for a touch (downloadRule below)
export function wantedFiles (atts, { here, blocked, removed, fetching, providers, failed, waits, now = Date.now() }) {
  return atts.filter((a) => {
    if (here(a.hash) || blocked?.has(a.hash) || removed?.has(a.hash) || fetching?.(a.hash) || waits?.(a)) return false
    const f = failed?.get(a.hash)
    if (f && now - f.at < retryAfter(f.n)) return false
    return providers(a) > 0
  })
}

// ---- what comes down by itself ----

// One rule per device, kept in its settings (the owner, 2026-12-09, asked whether big media comes to a phone by
// itself or on a touch: "touch above a size. downloads should be selective or auto when desired. it should be a
// setting by default"):
//   all    everything shared comes down by itself
//   size   by itself up to `most` bytes; a bigger file waits for a touch
//   touch  nothing by itself: every file waits for a touch
// A computer starts on `all` (a project's folder and its seats work from the files), a phone on `size`.
export const DOWNLOAD_MODES = ['all', 'size', 'touch']
const MB = 1024 * 1024
export const DOWNLOAD_SIZES = [10 * MB, 50 * MB, 200 * MB, 1024 * MB]
export const DOWNLOAD_MOST = 50 * MB

export function downloadRule (saved, { phone = false } = {}) {
  const mode = DOWNLOAD_MODES.includes(saved?.mode) ? saved.mode : (phone ? 'size' : 'all')
  const most = Number.isFinite(saved?.most) && saved.most > 0 ? Math.floor(saved.most) : DOWNLOAD_MOST
  return { mode, most }
}

// Does the rule keep this file for a touch? A file whose size nobody wrote counts as small.
export function waitsForTouch (att, rule) {
  if (!rule || rule.mode === 'all' || !DOWNLOAD_MODES.includes(rule.mode)) return false
  if (rule.mode === 'touch') return true
  return Number(att?.size) > rule.most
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

// ---- the sources folder, watched ----
// The owner, 2026-12-09: "It should never, ever need an AI agent to do a core function of the app itself ... the
// chat should run itself." What anyone or anything saves in a project's sources folder is in the space, by the
// app, with no message: on every device of the project it is under Files, and in that device's sources folder at
// the same path. One folder (the owner: "the one sources folder"), and any device may add to it.

export const SOURCES_MOST = 1000 // files in one sources folder; over that, nothing more is shared by itself
export const SOURCES_DEEP = 8 // folders deep, the file's own name included
export const SOURCE_SETTLE = 2000 // a file written less than this long ago is still being written: looked at again
export const SOURCE_AGAIN = 30_000 // a file that keeps changing is shared again no sooner than this
export const SOURCES_EVERY = 30_000 // the folder is looked at this often even when nothing said it changed

// '/sources/x/tweets.md' -> 'x/tweets.md'; null for a path that is not in the sources folder. The path comes
// from whoever added the file, another device included: every part of it is made a plain name.
export function sourceRel (path) {
  const parts = String(path ?? '').split(/[\/\\]/).filter(Boolean)
  if (parts.shift() !== SOURCES || !parts.length || parts.length > SOURCES_DEEP) return null
  if (parts.some((x) => /^\.*$/.test(x.trim()))) return null // no way up, and no name that is nothing
  return parts.map(placedName).join('/')
}

// What is never shared from a sources folder by itself: hidden files, keys, logs, files still coming down, and
// what an editor or the system leaves beside a file.
const SKIP_NAMES = new Set(['node_modules', 'Thumbs.db', 'desktop.ini'])
export function sourceSkips (name) {
  const n = String(name ?? '')
  return !n || n.startsWith('.') || n.startsWith('~$') || n.endsWith('~') || SKIP_NAMES.has(n) ||
    /\.(key|pem|p8|p12|log|tmp|part|crdownload|download|swp)$/i.test(n)
}

// Every file of a sources folder that is shared by itself: [{ rel, abs, size, mtimeMs }], rel with forward slashes.
// `over`: there are more than SOURCES_MOST, and the list stops there. Links are never followed.
export function walkSources (fs, dir, { most = SOURCES_MOST, deep = SOURCES_DEEP } = {}) {
  const files = []; let over = false
  const walk = (at, rel, depth) => {
    let names = []
    try { names = fs.readdirSync(at, { withFileTypes: true }) } catch { return }
    names.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    for (const e of names) {
      if (over) return
      if (sourceSkips(e.name) || e.isSymbolicLink()) continue
      const abs = `${at}/${e.name}`; const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) { if (depth < deep) walk(abs, r, depth + 1); continue }
      if (!e.isFile()) continue
      let st; try { st = fs.statSync(abs) } catch { continue }
      if (!st.size) continue // nothing in it yet
      if (files.length >= most) { over = true; return }
      files.push({ rel: r, abs, size: st.size, mtimeMs: st.mtimeMs })
    }
  }
  walk(dir, '', 1)
  return { files, over }
}
