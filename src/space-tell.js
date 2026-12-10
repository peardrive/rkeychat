// A device that was taken out of a project while it was off is told when it comes back.
//
// Taking a device out narrows the list of who may read the project (pearcore: the Space's read list), and from
// then on nothing is sent to it: not the messages, and not the member record that says it is out. A device that
// was connected at that moment got the record just before the list was narrowed (room.js removeDevice). One that
// was off never hears it. It goes on listing the project, and announcing that it holds it, for ever.
//
// The two-practice-device proof of 2026-12-10 (a device removed while it was off, then started again): after 90
// seconds it still listed the three projects and said "Signed in to an account".
//
// So when a device that the record says is out announces that it holds this project, a device still in it sends
// it the member record on that one connection: only up to the statement that took it out, nothing that was
// written after. The record is signed by the project's key, so any device still in the project can carry it, and
// the one that hears it checks it like any other. Its own copy of the project still lists the sender as a device
// that may speak there, so it listens. No agent, no person, nothing to press.
import { createSpaceMessage, encryptPayload } from 'pearcore/src/utils/protocol.utils.js'
import { randomNonce } from 'pearcore/src/utils/crypto.utils.js'

const hex = (b) => Buffer.from(b).toString('hex')

/** The record up to the last statement that removes one of `keys`: what a device that is out is told. [] when none does. */
export function recordUpTo (entries, keys) {
  const cut = new Set(keys)
  let last = -1
  for (let i = 0; i < entries.length; i++) {
    const op = entries[i]?.op
    if (op?.t === 'revoke' && cut.has(op.key)) last = i
  }
  return last < 0 ? [] : entries.slice(0, last + 1)
}

/**
 * One message of a Space, to one device: every live connection that device holds, whoever the read list names.
 * (pearcore's own send goes only to the devices on the read list.)
 * @returns {Promise<number>} how many connections it was written to
 */
export async function sendToOne (core, space, payload, peerKey) {
  const swarm = core?.managers?.connection?.swarmInstance
  if (!swarm || !space) return 0
  const live = [...(swarm.connections ?? [])].filter((c) => c && !c.destroyed && c.remotePublicKey && hex(c.remotePublicKey) === peerKey)
  if (!live.length) return 0
  const { publicKey, secretKey } = core.managers.connection.sessionManager.getCredentials()
  const nonce = hex(randomNonce())
  const messagePayload = space.secret ? await encryptPayload({ payload, spaceSecret: space.secret, nonce }) : payload
  const message = await createSpaceMessage({ topic: space.topicHash, messagePayload, publicKey, secretKey, nonce })
  let n = 0
  await Promise.all(live.map(async (socket) => {
    try { await core.managers.message.sendMessageToSocket(message, socket); n++ } catch {}
  }))
  return n
}
