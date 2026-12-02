// A room's card is what devices tell each other about a room; the old code beside it is for devices that have not
// updated yet (docs/links.md). These pin: a card is checked before it is used, both forms say the same thing, the
// card wins when both are there, and the signed record carries both and still verifies.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generate } from 'rkey'
import { roomCard, readCard } from '../src/room-card.js'
import { oldRoomCode, cardFromOldCode, cardFrom, cardsAnswered } from '../src/old-room-code.js'
import { makeInvite, verifyRecord } from '../src/proto.js'

const card = { name: 'lab', sharelink: 'pearcore://3mJr7AoUXx2Wqd', root: 'bip340:' + 'a'.repeat(64), topic: 'b'.repeat(64) }

test('a card is the four things a device needs, and nothing else of the room', () => {
  assert.deepEqual(roomCard({ ...card, dir: 'room', owner: true, secret: 'x' }), card)
})

test('a card is checked before it is used', () => {
  assert.deepEqual(readCard(card), card)
  assert.throws(() => readCard(null), /not a room's card/)
  assert.throws(() => readCard('pearcore://x'), /not a room's card/)
  assert.throws(() => readCard({ ...card, topic: 'short' }), /card/)
  assert.throws(() => readCard({ ...card, sharelink: 'no-link' }), /card/)
  assert.throws(() => readCard({ ...card, name: '' }), /card/)
  assert.throws(() => readCard({ ...card, root: 7 }), /card/)
})

test('the old code says the same as the card, and only the old code is read as one', () => {
  assert.deepEqual(cardFromOldCode(oldRoomCode(card)), card)
  assert.throws(() => cardFromOldCode('pearcore://x'), /not a room's card/)
  assert.throws(() => cardFromOldCode(oldRoomCode(card).slice(0, 12)), /card/)
  assert.throws(() => cardFromOldCode(undefined), /card/)
})

test('the card wins when both arrive; the old code is read when it comes alone', () => {
  const other = { ...card, name: 'other' }
  assert.equal(cardFrom({ card, code: oldRoomCode(other) }).name, 'lab')
  assert.equal(cardFrom({ code: oldRoomCode(other) }).name, 'other')
  assert.throws(() => cardFrom({}), /card/)
})

test('an approved invitation answered by a new device or by an old one', () => {
  assert.deepEqual(cardsAnswered({ rooms: [card], invites: [oldRoomCode(card)] }), [{ card }])
  assert.deepEqual(cardsAnswered({ invites: [oldRoomCode(card)] }).map(cardFrom), [card])
  assert.deepEqual(cardsAnswered({}), [])
})

test('the signed record carries both forms and verifies; a changed card does not', async () => {
  const signer = generate('ed25519')
  const rec = await makeInvite(signer, { room: 'c'.repeat(64), to: 'ed25519:' + 'd'.repeat(64), card, code: oldRoomCode(card), name: card.name })
  assert.ok(verifyRecord(rec))
  assert.deepEqual(rec.card, card)
  assert.deepEqual(cardFromOldCode(rec.code), card)
  assert.ok(!verifyRecord({ ...rec, card: { ...card, sharelink: 'pearcore://elsewhere' } }))
})
