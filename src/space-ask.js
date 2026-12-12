// A project that was joined, and whose rules have not arrived, asks again by itself.
//
// Joining a project (an invitation, a device signed in, a project your own device made) writes the project on this
// device and says to every connected device "I hold this one now" (pearcore: the SpaceHashList). A device that holds
// the project answers with its rules (SpaceSync), and only then can this device read or say anything in it. That
// announcement was said ONCE. When it was lost, nothing said it again: the project stayed empty until the app was
// started again or the connection happened to drop.
//
// Guy, 2026-12-10: "i added a project in the Bitcoin Audible organization i created on my macbook didn't sync or get
// added to my phone." The phone had joined it (11:45:54); the MacBook and the Mac Mini never answered that one
// announcement; the phone logged "no space" for it until it reconnected eight minutes later. And: "find out and
// understand the reason it failed and build ... a SOLUTION and then have that new code AUTOMATICALLY and properly
// download and sync the project."
//
// So a room without its rules says the announcement again, after a few seconds and then at longer waits, until the
// rules are there. It says it on EVERY live connection, not only on the one pearcore keeps on record for a peer:
// when two devices dial each other at the same moment one of the two connections is closed as a duplicate, each
// side can keep a different one on record, and what is written to the other one goes nowhere (the same fault
// #healSockets in room.js works around for messages). No agent, no person, nothing to press.
import { createSpaceHashListMessage } from 'pearcore/src/utils/protocol.utils.js'

/** The waits between two asks, in ms; after the last one it stays at that pace. */
export const ASK_STEPS = [4_000, 8_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000]
export const askDelay = (n) => ASK_STEPS[Math.min(Math.max(n, 0), ASK_STEPS.length - 1)]

/**
 * Leave a space by what it is now, never by the instance kept from when it was joined or made.
 *
 * pearcore's instance carries the number of its row in the database, and `leave` deletes the row with that number.
 * A joined space starts as a link (one table) and becomes a space (another table) once its rules arrive: the
 * link's row is deleted then, and its number is given to the next link this device joins. Leaving with the kept
 * instance afterwards deleted that next link. That is how a guest's project stayed empty for good (2026-12-11):
 * the invitation's space was left after the project was joined, and the project's link went instead.
 * @param core the pearcore instance  @param space an instance or a topic hash
 * @returns {Promise<boolean>} was there something to leave
 */
export async function leaveSpace (core, space) {
  const topic = typeof space === 'string' ? space : space?.topicHash
  if (!topic) return false
  const now = (await core.space.list()).find((s) => s.topicHash === topic)
  if (!now) return false
  await core.space.leave(now)
  return true
}

/** Several rooms waiting at once (a device that just signed in joins them all) share one announcement. */
const SHARE = 2_000
const said = new WeakMap() // core → { at, n }: the last announcement and how many connections it went to

/**
 * Say what this device holds on every live connection: the message pearcore's own `update()` sends after a join,
 * to the connections Hyperswarm holds instead of the one per peer that pearcore has on record.
 * @returns {Promise<number>} how many connections it was said on (0: nobody is connected)
 */
export async function announceToAll (core, { now = Date.now() } = {}) {
  const last = said.get(core)
  if (last && now - last.at < SHARE) return last.n
  const cm = core?.managers?.connection
  const swarm = cm?.swarmInstance
  if (!swarm) return 0
  const live = [...(swarm.connections ?? [])].filter((c) => c && !c.destroyed && c.remotePublicKey)
  if (!live.length) return 0
  const mark = { at: now, n: live.length }
  said.set(core, mark) // marked before the sends: a second room that asks in the same moment does not say it twice
  const { publicKey, secretKey } = cm.sessionManager.getCredentials()
  const message = await createSpaceHashListMessage({ hashList: Object.keys(cm.discoveryMap ?? {}), publicKey, secretKey })
  let n = 0
  await Promise.all(live.map(async (socket) => {
    try { await core.managers.message.sendMessageToSocket(message, socket); n++ } catch {}
  }))
  mark.n = n
  return n
}

/**
 * Keep asking for one room's rules until they are there.
 *   has()        → true once the rules have arrived (the Space is synced)
 *   announce()   → says the announcement, returns how many connections heard it
 *   onArrived(n) → the rules came, after n asks (0: they were simply there)
 *   onAsk(n, c)  → the n-th ask went out on c connections
 * Returns { stop }. With nobody connected nothing is counted: the first greeting of the next connection carries
 * the whole list anyway, and the look-again keeps the pace it had.
 */
export function askUntilArrived ({ has, announce, onArrived = () => {}, onAsk = () => {}, delay = askDelay, timers = { set: setTimeout, clear: clearTimeout } }) {
  let n = 0; let timer = null; let stopped = false
  const look = async () => {
    if (stopped) return
    let there = false
    try { there = !!(await has()) } catch {}
    if (stopped) return
    if (there) { onArrived(n); return }
    let heard = 0
    try { heard = await announce() } catch {}
    if (stopped) return
    if (heard > 0) { n++; onAsk(n, heard) }
    timer = timers.set(look, delay(n)); timer?.unref?.()
  }
  timer = timers.set(look, delay(0)); timer?.unref?.()
  return { stop () { stopped = true; timers.clear(timer) }, get asks () { return n } }
}
