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

const HEX64 = /^[0-9a-f]{64}$/

export function roomCard (room) {
  return { name: room.name, sharelink: room.sharelink, root: room.root, topic: room.topic }
}

/** A card from another device, checked before anything is done with it. Throws on anything else. */
export function readCard (card) {
  if (!card || typeof card !== 'object' || Array.isArray(card)) throw new Error('that is not a room\'s card')
  const { name, sharelink, root, topic } = card
  if (typeof name !== 'string' || !name.trim() || name.length > 200) throw new Error('a room\'s card needs the room\'s name')
  if (typeof sharelink !== 'string' || !sharelink.includes('://') || sharelink.length > 2000) throw new Error('a room\'s card needs the room\'s link')
  if (typeof root !== 'string' || !root || root.length > 200) throw new Error('a room\'s card needs the owner\'s key')
  if (typeof topic !== 'string' || !HEX64.test(topic)) throw new Error('a room\'s card needs the room\'s topic')
  return { name, sharelink, root, topic }
}
