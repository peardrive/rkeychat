// THE OLD ROOM CODE. This file is the only place in the repo it may appear, and it is to be deleted.
//
// Until 2026-12-02 a room's card (room-card.js) travelled between devices packed into one string that began
// "rkc1.", and the same string was shown to people as "the invite". People have not needed it since invitations
// became pearcore:// links; on 2026-12-02 it was taken out of everything a person can see, type or read.
//
// It stays here for one reason: a device still on a version from before that day (0.3.15 and older: the phone
// until its next build, the Mac Mini, a friend's copy) reads only this form when it is told about a room. So for
// now a card is sent in both forms, the plain one for new versions and this one beside it for old ones, and a
// card that arrives only in this form is still read.
//
// Delete this file, and what calls it (room.js sendInvite and the `code` field of proto.js makeInvite; login.js;
// daemon.js), in the first version after every device has updated: docs/ROADMAP.md, "Delete the old room code".
// test/one-kind-of-link.test.js fails if the old form shows up anywhere but here.

import { readCard } from './room-card.js'

const MARK = 'rkc1.'

/** A card packed the old way, for a device that reads nothing else. */
export function oldRoomCode (card) {
  return MARK + Buffer.from(JSON.stringify({ n: card.name, s: card.sharelink, r: card.root, t: card.topic })).toString('base64url')
}

/** The card inside an old code, from a device that sends nothing else. Throws when it is not one. */
export function cardFromOldCode (code) {
  const s = String(code ?? '').trim()
  if (!s.startsWith(MARK)) throw new Error('that is not a room\'s card')
  let o
  try { o = JSON.parse(Buffer.from(s.slice(MARK.length), 'base64url').toString()) } catch { throw new Error('that is not a room\'s card') }
  return readCard({ name: o?.n, sharelink: o?.s, root: o?.r, topic: o?.t })
}

/**
 * The card a device was sent, whichever way it came: the plain card when there is one, else the old code.
 * Used where a card arrives from another device (a signed `invite` record, an invitation's answer).
 */
export function cardFrom ({ card, code } = {}) {
  return card ? readCard(card) : cardFromOldCode(code)
}

/**
 * The rooms in an approved invitation's answer, each ready for cardFrom: `rooms` (plain cards) when the host
 * sent them, else `invites` (old codes) from a host on an old version.
 */
export function cardsAnswered ({ rooms, invites } = {}) {
  if (Array.isArray(rooms)) return rooms.map((card) => ({ card }))
  return (Array.isArray(invites) ? invites : []).map((code) => ({ code }))
}
