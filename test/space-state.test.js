// A room of the new model reads as the member list a room's chain gives (docs/rooms-on-spaces.md, "Two systems, one
// shape"): owner, owner's keys, each other account under the owner, scopes in rKeyChat's words.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Chain, generate, consent, enroll, createSpace, grant, remove, ban } from 'rkey'
import { AccountBook } from '../src/account-book.js'
import { spaceState } from '../src/space-state.js'
import { laneMessage, isLane } from '../src/rkey-lane.js'
import { SCOPES } from '../src/proto.js'

const TOPIC = 'feedcafe'

async function tree (name, devices) {
  const root = generate('bip340')
  const chain = await Chain.create(root, { label: 'root' })
  const keys = {}
  for (const d of devices) {
    const dev = generate('ed25519'); const person = generate('ed25519')
    await chain.append(await enroll(root, { root: root.ref, key: dev.ref, consent: await consent(dev, root.ref), scope: ['device'], label: `device:${d}` }), root)
    await chain.append(await enroll(root, { root: root.ref, key: person.ref, consent: await consent(person, root.ref), scope: ['person'], label: `${name}@${d}` }), root)
    keys[d] = { dev, person }
  }
  return { root, chain, keys }
}

test('the owner, a guest and an agent: one member list of the shape a room chain has', async () => {
  const guy = await tree('guy', ['mac'])
  const jeff = await tree('jeff', ['pc'])
  const kimi = await tree('kimi', ['mac'])
  const book = new AccountBook()
  for (const t of [guy, jeff, kimi]) book.take(t.chain.toJSON())
  const mac = guy.keys.mac.dev
  const add = (...st) => book.directory.addStatements(TOPIC, mac.ref, st)
  add(await createSpace(mac, { topic: TOPIC, owner: guy.root.ref, name: 'house' }))
  const g1 = await grant(mac, { topic: TOPIC, account: jeff.root.ref, verb: 'contribute' })
  add(g1, await grant(mac, { topic: TOPIC, account: kimi.root.ref, verb: 'contribute', operatedBy: guy.root.ref }))
  let s = spaceState(book.directory, TOPIC)
  assert.equal(s.root, guy.root.ref)
  assert.ok(s.can(mac.ref, SCOPES.host), 'the owner\'s device carries the space')
  assert.ok(s.can(guy.keys.mac.person.ref, SCOPES.admin), 'the owner\'s person key is an admin')
  assert.ok(s.can(jeff.keys.pc.person.ref, SCOPES.chat) && s.can(jeff.keys.pc.person.ref, SCOPES.admin), 'a guest writes, and carries rKeyChat\'s mark of a person, as a guest of today does')
  assert.ok(s.can(jeff.keys.pc.dev.ref, SCOPES.host), 'the guest\'s device reads the space')
  assert.ok(s.can(kimi.keys.mac.person.ref, SCOPES.agent), 'the agent is an agent')
  assert.equal(s.get(jeff.root.ref).parent, guy.root.ref, 'another account hangs under the owner')
  assert.equal(s.get(jeff.root.ref).label, 'jeff')
  assert.ok(s.scopeOf(jeff.root.ref).includes('delegate'), 'as an account root of today does')

  // the guest removed: out at once, what it wrote before stays trusted
  add(await remove(mac, { topic: TOPIC, grant: (await import('rkey')).statementId(g1), ts: 5000 }))
  s = spaceState(book.directory, TOPIC)
  assert.equal(s.status(jeff.keys.pc.person.ref), 'orphaned')
  assert.ok(!s.can(jeff.keys.pc.dev.ref, SCOPES.host))
  assert.ok(s.trustedAt(jeff.keys.pc.person.ref, 4000) && !s.trustedAt(jeff.keys.pc.person.ref, 6000))

  // the operator banned: the agent is out with them (the agent's operator is the owner here, so ban someone else's)
  const bob = await tree('bob', ['pi']); const bot = await tree('bot', ['pi'])
  book.take(bob.chain.toJSON()); book.take(bot.chain.toJSON())
  add(await grant(mac, { topic: TOPIC, account: bob.root.ref, verb: 'write' }), await grant(mac, { topic: TOPIC, account: bot.root.ref, verb: 'contribute', operatedBy: bob.root.ref }))
  assert.ok(spaceState(book.directory, TOPIC).can(bot.keys.pi.person.ref, SCOPES.chat))
  add(await ban(mac, { topic: TOPIC, account: bob.root.ref }))
  s = spaceState(book.directory, TOPIC)
  assert.ok(!s.can(bot.keys.pi.person.ref, SCOPES.chat), 'an agent is out when its operator is')
  assert.equal(s.get(bob.root.ref).revoked.reason, 'banned')
})

test('a device signed out of its account is out of every space at once; a tree only grows', async () => {
  const guy = await tree('guy', ['mac', 'phone'])
  const book = new AccountBook()
  assert.equal(book.take(guy.chain.toJSON()), true)
  assert.equal(book.take(guy.chain.toJSON()), false, 'the same tree again changes nothing')
  const mac = guy.keys.mac.dev
  book.directory.addStatements(TOPIC, mac.ref, [await createSpace(mac, { topic: TOPIC, owner: guy.root.ref })])
  assert.ok(spaceState(book.directory, TOPIC).can(guy.keys.phone.dev.ref, SCOPES.host))
  const { revoke } = await import('rkey')
  await guy.chain.append(await revoke(guy.root, { root: guy.root.ref, key: guy.keys.phone.dev.ref, reason: 'removed' }), guy.root)
  assert.equal(book.take(guy.chain.toJSON()), true)
  assert.ok(!spaceState(book.directory, TOPIC).can(guy.keys.phone.dev.ref, SCOPES.host))
  // pearcore's policy says the same
  assert.equal(book.directory.policy().allows(guy.keys.phone.dev.ref.slice(8), TOPIC, 'read'), false)
  assert.equal(book.directory.policy().allows(mac.ref.slice(8), TOPIC, 'read'), true)
  assert.equal(book.directory.policy().allows(mac.ref.slice(8), 'another', 'read'), undefined, 'a space it does not know: pearcore\'s own rules')
})

test('the lane is rKey\'s message, not rKeyChat\'s', () => {
  const m = laneMessage({ topic: TOPIC, creator: 'ed25519:aa', statements: [], accounts: [] })
  assert.ok(isLane(m))
  assert.equal(m.app, 'rkey')
  assert.ok(!isLane({ app: 'rkeychat', v: 1 }))
})
