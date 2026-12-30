// A device this device admitted is never shut out by pearcore's rate limit.
//
// pearcore drops every message from a device past a hundred in one second, for a second, without a word to either
// side. It is there against strangers. A device in one of our projects is not one, and the start of the app is
// exactly such a burst: 34 projects each say where they stand at once. Measured on Guy's iPhone, 2026-12-28: 136
// messages from the MacBook in one second, 22 s after the phone's start; the 46 that came in the next second were
// dropped, the answer to the phone's request for a file among them, and the file never came down. PearDrive has had
// the same exemption since 2026-10-23 (its engine.js, "A PEER WE ADMITTED IS NEVER DROPPED").
//
// Admitted: a device that is an active member of any room on this device. A device that was removed is a stranger
// again at the next look (the list is read again every `every` ms).

/** The pearcore keys of every active member device of these rooms. */
export function admittedKeys (rooms) {
  const keys = new Set()
  for (const room of rooms ?? []) {
    let members = []
    try { members = room?.members?.() ?? [] } catch { continue }
    for (const m of members) {
      if (m?.status === 'active' && typeof m.ref === 'string' && m.ref.startsWith('ed25519:')) keys.add(m.ref.slice(8))
    }
  }
  return keys
}

/**
 * Tell pearcore's rate limit who is not a stranger.
 * @param {object} core - the pearcore core (its `managers.throttle`)
 * @param {() => Iterable<object>} rooms - the rooms of this device, as they are now
 * @returns {boolean} false when this pearcore has no such exemption (nothing was changed)
 */
export function exemptAdmitted (core, rooms, { every = 5000 } = {}) {
  const throttle = core?.managers?.throttle
  if (!throttle || !('exempt' in throttle)) return false
  let keys = new Set()
  let at = -Infinity
  throttle.exempt = (publicKey) => {
    const t = Date.now()
    if (t - at >= every) { at = t; keys = admittedKeys(rooms()) }
    return keys.has(publicKey)
  }
  return true
}
