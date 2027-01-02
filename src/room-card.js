// A room's card: what a device that has just been let into a room needs to reach it.
//
//   { name, sharelink, root, topic }
//
// It is plain data, and it is never something a person sees, copies or types. It travels in two places only,
// both between devices: the answer to an approved invitation (login.js, `login-ok`), and the signed record one
// of the owner's rooms carries to a device that was added to another room (proto.js, `invite`).
//
// What a person sends to someone else is an invitation: a pearcore:// link, good once, for an hour, that the
// owner approves (login.js). There is no other kind of link or code in rKeyChat (docs/links.md, and the test
// test/one-kind-of-link.test.js that keeps it so).
//
// A card holds the space's sharelink, so it opens the room's traffic to whoever holds it: never log one.

import { readBefore } from './account-move.js'

const HEX64 = /^[0-9a-f]{64}$/

// A project whose account moved to a new key (account-move.js) has two more lines: `space`, the topic of the
// space it lives in now (`topic` stays the project's own id for good), and `before`, the lists it took over from,
// each with the statement the new key signed. A device that joins from such a card can read the whole history.
export function roomCard (room) {
  const card = { name: room.name, sharelink: room.sharelink, root: room.root, topic: room.topic }
  if (room.space) card.space = room.space
  // a room of the new model (docs/rooms-on-spaces.md): the device that joins opens it as one, and knows the key the
  // space is named after, the only key that can say whose it is
  if (room.model === 'space') { card.model = 'space'; card.creator = room.creator }
  if (room.before?.length) card.before = room.before.map((b) => ({ root: b.root, space: b.space, statement: b.statement }))
  return card
}

/** A card from another device, checked before anything is done with it. Throws on anything else. */
export function readCard (card) {
  if (!card || typeof card !== 'object' || Array.isArray(card)) throw new Error('that is not a room\'s card')
  const { name, sharelink, root, topic } = card
  if (typeof name !== 'string' || !name.trim() || name.length > 200) throw new Error('a room\'s card needs the room\'s name')
  if (typeof sharelink !== 'string' || !sharelink.includes('://') || sharelink.length > 2000) throw new Error('a room\'s card needs the room\'s link')
  if (typeof root !== 'string' || !root || root.length > 200) throw new Error('a room\'s card needs the owner\'s key')
  if (typeof topic !== 'string' || !HEX64.test(topic)) throw new Error('a room\'s card needs the room\'s topic')
  const out = { name, sharelink, root, topic }
  if (card.space !== undefined) {
    if (typeof card.space !== 'string' || !HEX64.test(card.space)) throw new Error('that is not a room\'s card')
    out.space = card.space
  }
  if (card.model !== undefined) {
    if (card.model !== 'space' || typeof card.creator !== 'string' || !/^ed25519:[0-9a-f]{64}$/.test(card.creator)) throw new Error('that is not a room\'s card')
    out.model = 'space'; out.creator = card.creator
  }
  if (card.before !== undefined) {
    if (!Array.isArray(card.before) || card.before.length > 20) throw new Error('that is not a room\'s card')
    // each list was taken over by the next one, the last by the card's own key; every statement is about this room
    out.before = card.before.map((b, i) => readBefore(b, card.before[i + 1]?.root ?? root))
    if (out.before.some((b) => b.statement.room !== topic)) throw new Error('the statement of a moved project does not hold')
  }
  return out
}
