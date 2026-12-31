// A file this device holds and does not say it holds.
//
// Guy, 2026-12-30: "Why are there dozens of items registered that all show offline when we've clearly JUST saved
// them and you are clearly online?" Measured on his MacBook that evening, in one project: 147 files, every one on
// the Mac's disk; for 31 of them pearcore's list of who holds what did not name the Mac (19 whose bytes were there
// and whole; 12 more whose file in the sources folder had been deleted since). Every other device asks that list:
// to them the 31 were held by nobody, so the phone drew them "Offline" and never asked. All 31 were saved in one
// stretch of three minutes; the files saved before and after were listed. What took them off the list is not
// known (the Mac's log could not be read that day). Whatever does it, nothing ever put them back: a device says
// what it holds from that same list (Room.announceFiles), so a file that fell off it was never said again, not at a
// connection and not at the next look.
//
// So the room looks, each time it looks at its files: of the project's files whose bytes are on this device, the
// ones pearcore's list does not name this device for are offered again. This says which ones; the room offers.
//
// No room and no pearcore in here.
//   files            the project's files ({ hash, path, name })
//   here(hash)       the path of the bytes on this device, or null
//   listed(file)     does pearcore's list name this device for it?
//   blocked          hashes an admin removed from the room
//   removed          hashes the owner of this device took off it
//   failed           hash -> when offering it last failed (it is left alone for RETRY_AFTER)

export const RETRY_AFTER = 10 * 60_000

export function heldUnsaid (files, { here, listed, blocked, removed, failed, now = Date.now() }) {
  const out = []
  const seen = new Set()
  for (const f of files ?? []) {
    if (!f?.hash || seen.has(f.hash)) continue
    seen.add(f.hash)
    if (blocked?.has(f.hash) || removed?.has(f.hash)) continue
    const at = failed?.get(f.hash)
    if (at && now - at < RETRY_AFTER) continue
    const path = here(f.hash)
    if (!path || listed(f)) continue
    out.push({ file: f, path })
  }
  return out
}
