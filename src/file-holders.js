// Which devices hold a shared file, as far as this device can honestly say.
//
// Guy, 2026-12-30: "There's a ton from "Claude-studio" that still aren't responding or available on mobile". Twelve
// files of PearCast Studio were on no device at all (shared in place from an agent's folder before 2026-12-09, by a
// device whose key is gone since the account's move), and the page said "Not downloaded" for each, tried when
// touched, and failed with "nobody online has this file right now", as if waiting would help.
//
// pearcore's list of who holds what lives in memory: it is what the devices heard from since this start have said.
// So "nobody listed" alone means nothing: the holder may only be off. What is kept here, per project, on disk:
//   holders  hash -> { device key -> when it last said it holds the file }
//   last     hash -> when any device last said so
//   asked    device key -> when that device's word was last in (it was here long enough to have said what it holds)
// A device's "I do not have it" counts only when it was asked after the file was shared and after the last time
// anybody held it: a device can only get the bytes from a holder, so one that had none after the last holder was
// heard has none now. (One that finds the same bytes again says so when it is on: file-found.js.)
//
// No room and no pearcore in here.

// A device is taken to have said what it holds this long after it connected. pearcore sends a device's list once
// per connection, after the project's sync with it, and a device that holds nothing sends nothing: there is no
// message to wait for, only time. Three minutes, because a start can be slow (52 s for one project on the phone,
// measured 2026-12-30), and a file wrongly called "on no device" can be deleted for everyone by its owner.
export const HEARD_SETTLE = 3 * 60_000
export const STAMP_EVERY = 10 * 60_000 // a date that only moved forward is written again at most this often
// So what is on disk can be that much behind what was heard when the app is closed, and a "no" counts only when it
// was said this long after the file was last held: a device asked in the holder's last minutes could still have
// taken the file from it.

export function emptyHolders () { return { v: 1, holders: {}, last: {}, asked: {} } }

export function readHolders (saved) {
  const ok = (o) => (o && typeof o === 'object' && !Array.isArray(o) ? o : {})
  return { v: 1, holders: ok(saved?.holders), last: ok(saved?.last), asked: ok(saved?.asked) } // `savedAt` is this run's
}

/**
 * Write down what is known now.
 * @param {object} kept - what was kept (changed in place)
 * @param {object} o
 * @param {{ hash: string }[]} o.files - the project's files
 * @param {(file: object) => string[]} o.said - the device keys listed for a file right now (not this device's)
 * @param {Iterable<string>} o.asked - the device keys whose word is in, this run
 * @param {number} [o.every] - STAMP_EVERY (a practice proof names a shorter one)
 * @returns {boolean} whether it is worth writing to disk
 */
export function noteHolders (kept, { files, said, asked, now = Date.now(), every = STAMP_EVERY }) {
  let dirty = false; let moved = false
  const stamp = (map, key) => {
    const had = map[key]
    if (!(had > 0)) dirty = true
    else if (had < now) moved = true
    if (!(had > now)) map[key] = now
  }
  const askedNow = new Set(asked ?? [])
  for (const key of askedNow) stamp(kept.asked, key)
  const known = new Set()
  for (const f of files ?? []) {
    if (!f?.hash || known.has(f.hash)) continue
    known.add(f.hash)
    const listed = new Set(said(f) ?? [])
    const row = kept.holders[f.hash] ?? {}
    for (const key of listed) stamp(row, key)
    if (listed.size) stamp(kept.last, f.hash)
    // it was asked and no longer says so: it does not hold it
    for (const key of Object.keys(row)) if (!listed.has(key) && askedNow.has(key)) { delete row[key]; dirty = true }
    if (Object.keys(row).length) kept.holders[f.hash] = row
    else if (kept.holders[f.hash]) { delete kept.holders[f.hash]; dirty = true }
  }
  for (const map of [kept.holders, kept.last]) for (const hash of Object.keys(map)) if (!known.has(hash)) { delete map[hash]; dirty = true }
  if (moved && now - (kept.savedAt ?? 0) >= every) dirty = true
  if (dirty) kept.savedAt = now
  return dirty
}

/**
 * Where a file that is not on this device stands.
 * @param {object} kept
 * @param {{ hash: string, ts?: number }} file - `ts`: when it was shared
 * @param {object} o
 * @param {{ key: string, name: string }[]} o.devices - the project's other devices (active members)
 * @param {string[]} o.said - the device keys listed for it right now
 * @param {(key: string) => boolean} o.online - is that device connected now
 * @param {number} [o.margin] - STAMP_EVERY, the same as `every` above
 * @returns {null | { state: 'off' | 'unknown' | 'nobody', devices?: { name: string, at: number | null }[] }}
 *   null: a device that is on holds it (a touch brings it down).
 *   'off': the devices that hold it are off (`devices`, with when each last said so).
 *   'unknown': nobody known to hold it is off, and `devices` have not said yet: not asked since it was last held,
 *     or known to have held it, on, and not listing it (their list has not come, or they took it off a moment ago).
 *   'nobody': every device of the project was asked, and none holds it.
 */
export function heldBy (kept, file, { devices, said, online, margin = STAMP_EVERY }) {
  const listed = new Set(said ?? [])
  if ([...listed].some((key) => online(key))) return null
  const row = kept.holders[file.hash] ?? {}
  const name = new Map((devices ?? []).map((d) => [d.key, d.name]))
  const holders = [...new Set([...listed, ...Object.keys(row)])].filter((key) => name.has(key))
  const off = holders.filter((key) => !online(key))
  if (off.length) return { state: 'off', devices: off.map((key) => ({ name: name.get(key), at: row[key] ?? null })) }
  // the known holders that are left are on and do not list it: their word is not in (noteHolders takes them off
  // when it is). A holder that is no longer a device of the project cannot be asked; the others, each: asked late
  // enough?
  const quiet = new Set(holders)
  const last = Number(kept.last[file.hash]) || 0
  const since = Math.max(Number(file.ts) || 0, last ? last + margin : 0)
  const open = (devices ?? []).filter((d) => quiet.has(d.key) || !(kept.asked[d.key] > since))
  if (open.length) return { state: 'unknown', devices: open.map((d) => ({ name: d.name, at: kept.asked[d.key] ?? null })) }
  return { state: 'nobody' }
}

/** The reason a fetch has nobody to ask, in the daemon's words (the page turns them into a few: files.ts). */
export function noHolderReason (held, peers = 0) {
  if (held?.state === 'nobody') return 'no device holds this file any more'
  if (held?.state === 'off') return `the device that has this file is off (${held.devices.map((d) => d.name).join(', ')})`
  return `nobody online has this file right now (${peers} peer(s) connected)`
}
