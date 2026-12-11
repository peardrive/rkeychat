// What a pearcore link in a message is, told without using it (Guy, 2026-12-11: a link "should show up as ... a
// block, where you actually pull the information from it to show like what it is").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeShareLink } from 'pearcore/src/utils/sharelink.utils.js'
import { Login, describeLink } from '../src/login.js'

const link = (spaceName, nonce = 'b'.repeat(24)) => encodeShareLink({ spaceName, publicKey: 'a'.repeat(64), nonce })

test('the three links rKeyChat makes are told apart by the name of the space under them', () => {
  assert.equal(describeLink(link('rkeychat-invite:ab12cd')).kind, 'room')
  assert.equal(describeLink(link('rkeychat-device:ab12cd')).kind, 'device')
  assert.equal(describeLink(link('rkeychat-login:ab12cd')).kind, 'login')
})

test('any other pearcore space is a space, with its name', () => {
  assert.deepEqual(describeLink(link('Family photos')), { kind: 'space', name: 'Family photos' })
  // the prefix is not part of what a link means (docs/links.md, "The prefix")
  assert.deepEqual(describeLink(link('Family photos').replace(/^pearcore:/, 'peardrive:')), { kind: 'space', name: 'Family photos' })
})

test('what is not a link pearcore can read is unknown, and never throws', () => {
  for (const s of ['', null, 'pearcore://', 'pearcore://not-a-link', 'https://x.com/a', 'hello']) assert.deepEqual(describeLink(s), { kind: 'unknown' })
})

// Login.describe with only what it reads: the invitations made here and the knocks of this device.
const login = ({ offers = [], knocks = [] } = {}) => {
  const l = Object.create(Login.prototype)
  l.offers = new Map(offers)
  l.knocksList = knocks
  return l
}

test('an invitation made on this device says which project it is for, and never hands the page its number', () => {
  const mine = link('rkeychat-invite:ab12cd', 'c'.repeat(24))
  const l = login({ offers: [['t1', { nonce: 'c'.repeat(24), roomName: 'Leaf Note', expires: 1234, used: null }]] })
  assert.deepEqual(l.describe(mine), { kind: 'room', mine: true, room: 'Leaf Note', expires: 1234, used: false })
  assert.deepEqual(l.describe(link('rkeychat-invite:ffffff', 'd'.repeat(24))), { kind: 'room' })
})

test('an invitation this device already knocked with says how that stands', () => {
  const used = link('rkeychat-invite:ab12cd', 'e'.repeat(24))
  const l = login({ knocks: [{ topic: 't2', sharelink: used, action: 'room', status: 'waiting', at: 5, roomName: 'Memo', from: 'jeffrey' }] })
  const d = l.describe(used)
  assert.equal(d.kind, 'room')
  assert.equal(d.knock.status, 'waiting')
  assert.equal(d.knock.roomName, 'Memo')
  assert.equal(JSON.stringify(d).includes(used), false)
})

test('a space that is not rKeyChat\'s own is described from the link alone', () => {
  assert.deepEqual(login().describe(link('Family photos')), { kind: 'space', name: 'Family photos' })
})
