// The update channel keeps the link every copy already out reads. On 2026-12-08 the publisher's Mac lost the channel's
// Space, the next release made a new one under a new link, and no other copy was ever offered an update
// (lesson the-update-channel-was-swept-away-by-the-sign-in-cleanup). A link is name + owner's key + nonce, so the
// Space is made again with the old nonce. (pearcore itself doing that: proven on three devices, 2026-12-09.)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeShareLink, decodeShareLink } from 'pearcore/src/utils/sharelink.utils.js'
import { channelSpace, SPACE_NAME, DEFAULT_CHANNEL } from '../src/updates.js'

const ME = 'ab'.repeat(32), OTHER = 'cd'.repeat(32)
const NONCE = '0123456789abcdef01234567', LATER = 'fedcba9876543210fedcba98'
const inst = (spaceName, publicKey, nonce) => ({ spaceName, publicKey, nonce, topicHash: `topic-${publicKey.slice(0, 4)}-${nonce.slice(0, 6)}`, sharelink: encodeShareLink({ spaceName, publicKey, nonce }) })
const CHANNEL = { link: inst(SPACE_NAME, ME, NONCE).sharelink, publisher: `ed25519:${ME}` }

function fakeCore (held = []) {
  const made = [], left = []
  let n = 0
  return {
    made, left, held,
    space: {
      list: async () => [...held],
      create: async (p) => { made.push(p); const s = inst(p.spaceName, ME, p.nonce ?? `${String(++n).padStart(2, '0')}${'9'.repeat(22)}`); held.push(s); return s },
      leave: async (s) => { left.push(s.topicHash); held.splice(held.indexOf(s), 1) }
    }
  }
}

test('the publisher still holds the channel: found by its link, nothing made, nothing left', async () => {
  const core = fakeCore([inst('rKeyChat Lab', ME, LATER), inst(SPACE_NAME, ME, NONCE)])
  const r = await channelSpace(core, { me: ME, channel: CHANNEL })
  assert.equal(r.space.sharelink, CHANNEL.link)
  assert.deepEqual([r.made, r.again, core.made.length, core.left.length], [false, false, 0, 0])
})

test('the publisher lost the channel: made again with the nonce of the link, so the link is the same', async () => {
  const core = fakeCore([inst('rKeyChat Lab', ME, LATER)])
  const r = await channelSpace(core, { me: ME, channel: CHANNEL })
  assert.equal(r.space.sharelink, CHANNEL.link)
  assert.equal(core.made.length, 1)
  assert.equal(core.made[0].nonce, NONCE)
  assert.deepEqual(core.made[0].broadcastWhitelist, [ME])
  assert.deepEqual([r.made, r.again], [true, true])
})

test('the Space made in its place (new link, read by nobody) is left; a room and another owner\'s Space are not', async () => {
  const stray = inst(SPACE_NAME, ME, LATER), room = inst('rKeyChat Lab', ME, LATER), theirs = inst(SPACE_NAME, OTHER, LATER)
  const core = fakeCore([room, stray, theirs])
  const r = await channelSpace(core, { me: ME, publishTopic: stray.topicHash, channel: CHANNEL })
  assert.equal(r.space.sharelink, CHANNEL.link)
  assert.deepEqual(core.left, [stray.topicHash])
  assert.ok(core.held.includes(room) && core.held.includes(theirs))
})

test('a device that is not the channel\'s publisher never makes or takes that Space: it gets one of its own', async () => {
  const joined = inst(SPACE_NAME, OTHER, NONCE) // the default channel, joined by its link to read updates
  const core = fakeCore([joined])
  const r = await channelSpace(core, { me: ME, channel: { link: joined.sharelink, publisher: `ed25519:${OTHER}` } })
  assert.notEqual(r.space.sharelink, joined.sharelink)
  assert.equal(decodeShareLink(r.space.sharelink).publicKey, ME)
  assert.equal(core.made[0].nonce, undefined)
  assert.equal(core.left.length, 0)
  const again = await channelSpace(core, { me: ME, channel: { link: joined.sharelink, publisher: `ed25519:${OTHER}` } })
  assert.equal(again.space.sharelink, r.space.sharelink, 'found the second time, not made twice')
  assert.equal(core.made.length, 1)
})

// Since 2026-12-12 the key that signs is not the device that carries: the link's owner is the Mac the files go out
// from, the records are signed by the release key (src/release-channel.js, test/release-key.test.js).
test('the link baked into every copy, when there is one, is a Space with this name, and its owner signs no release', () => {
  if (DEFAULT_CHANNEL.link === null) return // between the end of the first channel and the first ship of the next
  const d = decodeShareLink(DEFAULT_CHANNEL.link)
  assert.equal(d.spaceName, SPACE_NAME)
  assert.match(String(d.publicKey).toLowerCase(), /^[0-9a-f]{64}$/)
  assert.ok(!DEFAULT_CHANNEL.publishers.includes(`ed25519:${String(d.publicKey).toLowerCase()}`), 'a device key is not a release key')
  assert.match(d.nonce, /^[0-9a-f]{24}$/)
})
