// Removing a person, and adding them back (Guy, 2026-12-02):
//   "there should be no wait on when the owner can re-add a user or key that was removed. i should be able to kick
//    my brother out and then immediately re-add him as a joke if i wish. i want nothing to feel trapped or
//    irrevocable ... But while a key is banned/removed, it should not be able to request joining again. I should
//    have to manually add it back (but it should be sitting in the list showing that i banned them and then should
//    be able to undo right there ... Then i think i should be able to delete a banned member from the list ...
//    I may want to ban them globally, or from just a single room"
// A real rKey chain per room, a fake core that sends nothing (the pattern of approve.test.js); the daemon's part
// (everywhere) is run on its own methods over two such rooms.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll, revoke, RULES, REENROLL_COOLDOWN } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room, joinRequest, ROOM_RULES } from '../src/room.js'
import { SCOPES } from '../src/proto.js'
import { App } from '../src/daemon.js'

const core = { space: { list: async () => [] }, messages: { send: async () => {} } }
const dirs = []
process.on('exit', () => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })

// The owner's side: one root, one device, the owner "guy". Every room of the owner shares that root.
function owner () { return { root: generate('bip340'), device: generate('ed25519'), guy: generate('ed25519') } }

async function ownedRoom (me, name = 'lab') {
  const r = me.root.ref
  const chain = await Chain.create(me.root, { label: 'root' })
  const add = async (o) => chain.append(await enroll(me.root, { root: r, ...o }), me.root)
  await add({ key: me.device.ref, consent: await consent(me.device, r), scope: ['bind', SCOPES.host], label: 'device:macbook' })
  await add({ key: me.guy.ref, consent: await consent(me.guy, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@macbook' })
  const dir = mkdtempSync(join(tmpdir(), 'rkc-removed-')); dirs.push(dir)
  const store = new RoomStore(dir)
  store.writeJSON('chain.json', chain.toJSON())
  const room = new Room({ core, store, room: { name, topic: name.padEnd(8, '0'), root: r }, device: me.device, root: me.root, participants: { guy: { signer: me.guy, role: 'human' } } })
  room.chain = new Chain(chain.toJSON())
  return room
}

// Another person's device: its own device key, an account and a session key, as a daemon of theirs asks to join.
function person (name, deviceName = `${name}s-pc`) { return { name, deviceName, device: generate('ed25519'), account: generate('bip340'), key: generate('ed25519') } }
const ask = (p, root, state) => joinRequest({ root, deviceName: p.deviceName, device: p.device, participants: { [p.name]: { signer: p.key, role: 'human', account: p.account } }, state })
const status = (room, ref) => room.state.status(ref)
const row = (room, name) => room.participantsList().find((x) => x.name === name)

test('the rules this version writes are rKey rules 2: no wait is built into them', () => {
  // rKey knows rules 3 (account trees); a room's list is still written in 2 (room.js, ROOM_RULES)
  assert.equal(ROOM_RULES, 2)
  assert.ok(RULES >= 2)
  assert.equal(REENROLL_COOLDOWN, 0)
})

test('kicked out and added back at once: the same keys, the same device, nothing asked of the person', async () => {
  const me = owner(); const room = await ownedRoom(me); const bob = person('bob')
  try {
    await room.approve(await ask(bob, me.root.ref))
    assert.equal(row(room, 'bob').status, 'active')
    const removed = await room.removePerson('bob')
    assert.equal(row(room, 'bob').status, 'revoked')
    assert.equal(status(room, bob.device.ref), 'revoked', 'the device nobody is left on goes with them')
    assert.ok(removed.keys.includes(bob.account.ref) && removed.keys.includes(bob.key.ref) && removed.keys.includes(bob.device.ref), 'every key that is bob here is named')
    assert.deepEqual(room.gone().map((g) => [g.name, g.how, g.hidden]), [['bob', 'removed', false]])

    const back = await room.addBack('bob') // the same second: no wait
    assert.deepEqual(back.devices, ['bobs-pc'])
    assert.equal(row(room, 'bob').status, 'active')
    assert.equal(status(room, bob.key.ref), 'active', 'the key bob already holds works again')
    assert.equal(status(room, bob.device.ref), 'active', 'and his device may read again')
    assert.ok(room.state.can(bob.key.ref, SCOPES.chat))
    assert.deepEqual(room.gone(), [])
    // and again, and again: nothing is used up
    await room.removePerson('bob'); await room.addBack('bob'); await room.removePerson('bob'); await room.addBack('bob')
    assert.equal(row(room, 'bob').status, 'active')
    // what another device would replay is a valid record
    assert.equal(new Chain(room.chain.toJSON()).state.status(bob.key.ref), 'active')
  } finally { room.stop() }
})

test('a removed person cannot be let back in by an invitation: approve passes them over; the owner adding them does not', async () => {
  const me = owner(); const room = await ownedRoom(me); const bob = person('bob')
  try {
    await room.approve(await ask(bob, me.root.ref))
    await room.removePerson('bob')
    // bob's device asks again with a perfectly good fresh consent, anchored to his removal
    const again = await ask(bob, me.root.ref, room.state)
    assert.equal(await room.approve(again), 0, 'nothing is enrolled')
    assert.equal(row(room, 'bob').status, 'revoked')
    assert.equal(status(room, bob.device.ref), 'revoked')
    // the same request, by the owner's own hand
    assert.ok(await room.approve(again, { addBack: true }) >= 2)
    assert.equal(row(room, 'bob').status, 'active')
    assert.equal(status(room, bob.device.ref), 'active')
  } finally { room.stop() }
})

test('somebody who left by themselves is not "removed": no Add back, they are invited again, and that works at once', async () => {
  const me = owner(); const room = await ownedRoom(me); const bob = person('bob'); const cy = person('cy')
  try {
    await room.approve(await ask(bob, me.root.ref)); await room.approve(await ask(cy, me.root.ref))
    // bob leaves as the app leaves: his device takes its own keys out; the account the owner enrolled stays on record
    await room.chain.append(await revoke(bob.key, { root: me.root.ref, key: bob.key.ref }), me.root)
    await room.chain.append(await revoke(bob.device, { root: me.root.ref, key: bob.device.ref }), me.root)
    assert.equal(row(room, 'bob').status, 'revoked', 'an account with no key left on any device is not here')
    assert.deepEqual(room.gone().map((g) => [g.name, g.how]), [['bob', 'left']])
    await assert.rejects(() => room.addBack('bob'), /left by themselves: invite them again/)
    assert.ok(await room.approve(await ask(bob, me.root.ref, room.state)) >= 1, 'a fresh ask is accepted, with no wait')
    assert.equal(row(room, 'bob').status, 'active')
    assert.equal(status(room, bob.device.ref), 'active')
    assert.deepEqual(room.gone(), [])
    // cy takes the whole account out; the session key under it comes back with the account, enrolled once
    await room.chain.append(await revoke(cy.account, { root: me.root.ref, key: cy.account.ref }), me.root)
    assert.deepEqual(room.gone().map((g) => [g.name, g.how]), [['cy', 'left']])
    assert.ok(await room.approve(await ask(cy, me.root.ref, room.state)) >= 1)
    assert.equal(row(room, 'cy').status, 'active')
    assert.equal(status(room, cy.key.ref), 'active')
  } finally { room.stop() }
})

test('delete from the list: a removed person is hidden on this device, stays removed, and comes back into view when added back', async () => {
  const me = owner(); const room = await ownedRoom(me); const bob = person('bob')
  try {
    await room.approve(await ask(bob, me.root.ref))
    await assert.rejects(async () => room.hideGone('bob'), /not in the removed list/)
    await room.removePerson('bob')
    room.hideGone('bob')
    assert.deepEqual(room.gone().map((g) => [g.name, g.hidden]), [['bob', true]])
    assert.equal(row(room, 'bob').status, 'revoked', 'hidden is not forgiven')
    assert.equal(await room.approve(await ask(bob, me.root.ref, room.state)), 0, 'and still cannot be let in by an invitation')
    room.hideGone('bob', false)
    assert.equal(room.gone()[0].hidden, false)
    room.hideGone('bob')
    await room.addBack('bob')
    await room.removePerson('bob')
    assert.equal(room.gone()[0].hidden, false, 'a new removal is shown: the old "hide" does not swallow it')
  } finally { room.stop() }
})

test('add back undoes the last removal only: a key rolled away before it stays away; a compromised key never comes back', async () => {
  const me = owner(); const room = await ownedRoom(me); const bob = person('bob'); const eve = person('eve')
  try {
    await room.approve(await ask(bob, me.root.ref))
    await room.approve(await ask(eve, me.root.ref))
    await room.revoke(eve.account.ref, 'compromised')
    await assert.rejects(() => room.addBack('eve'), /marked compromised/)
    assert.equal(room.gone().find((g) => g.name === 'eve').how, 'compromised')
    await assert.rejects(() => room.addBack('guy'), /was not removed from this room/)
    await assert.rejects(() => room.addBack('nobody'), /was not removed from this room/)
  } finally { room.stop() }
})

test('two people on one device: removing one leaves the device, and adding back brings no stranger with it', async () => {
  const me = owner(); const room = await ownedRoom(me)
  const bob = person('bob', 'shared-pc'); const carol = { ...person('carol', 'shared-pc'), device: bob.device }
  const dan = person('dan')
  try {
    await room.approve(await ask(bob, me.root.ref))
    await room.approve(await ask(carol, me.root.ref))
    await room.approve(await ask(dan, me.root.ref))
    await room.removePerson('bob')
    assert.equal(status(room, bob.device.ref), 'active', 'carol is still on it')
    await room.removePerson('dan') // straight after: one run of removals in the record
    await room.addBack('bob')
    assert.equal(row(room, 'bob').status, 'active')
    assert.equal(row(room, 'dan').status, 'revoked', 'dan was not asked for')
    assert.equal(status(room, dan.device.ref), 'revoked')
    await room.addBack('dan')
    assert.equal(status(room, dan.device.ref), 'active')
  } finally { room.stop() }
})

test('which devices would not follow an Add back: the ones that have not said they know these rules', async () => {
  const me = owner(); const room = await ownedRoom(me); const bob = person('bob')
  try {
    await room.approve(await ask(bob, me.root.ref))
    assert.deepEqual(room.olderDevices(), ['bobs-pc'], 'a device that has said nothing is on the old rules')
    await room.removePerson('bob')
    assert.deepEqual((await room.addBack('bob')).older, ['bobs-pc'], 'the owner is told when adding back')
  } finally { room.stop() }
})

// ---- where: one room, or every room of mine (the daemon's part) ----

function appOver (me, rooms) {
  const app = new App({ cfg: { rooms: [], participants: { guy: { role: 'human' } } }, core, device: me.device })
  for (const room of rooms) app.rooms.set(room.topic, { room, runners: new Map() })
  return app
}

test('removed from one room: still in the other, and only that room refuses them', async () => {
  const { saves, restore } = stubSave()
  const me = owner(); const lab = await ownedRoom(me, 'lab'); const family = await ownedRoom(me, 'family'); const bob = person('bob')
  try {
    await lab.approve(await ask(bob, me.root.ref)); await family.approve(await ask(bob, me.root.ref))
    const app = appOver(me, [lab, family])
    const r = await app.removePerson(lab.topic, 'bob')
    assert.deepEqual(r, { removed: 'bob', rooms: ['lab'], everywhere: false })
    assert.equal(row(lab, 'bob').status, 'revoked')
    assert.equal(row(family, 'bob').status, 'active')
    assert.equal(app.removedEverywhereHas([bob.key.ref, bob.account.ref, bob.device.ref]), false)
    assert.equal(lab.putOut(bob.account.ref), true)
    assert.equal(family.putOut(bob.account.ref), false)
    assert.equal(saves(), 0, 'nothing is written to the config for a removal from one room')
  } finally { lab.stop(); family.stop(); restore() }
})

test('removed everywhere: out of every room of mine, on the list, and back everywhere at once', async () => {
  const { saves, restore } = stubSave()
  const me = owner(); const lab = await ownedRoom(me, 'lab'); const family = await ownedRoom(me, 'family'); const third = await ownedRoom(me, 'third'); const bob = person('bob')
  try {
    await lab.approve(await ask(bob, me.root.ref)); await family.approve(await ask(bob, me.root.ref))
    const app = appOver(me, [lab, family, third])
    const r = await app.removePerson(lab.topic, 'bob', { everywhere: true })
    assert.deepEqual(r.rooms.sort(), ['family', 'lab'])
    assert.equal(row(lab, 'bob').status, 'revoked'); assert.equal(row(family, 'bob').status, 'revoked')
    assert.ok(app.removedEverywhereHas([bob.device.ref]), 'his device')
    assert.ok(app.removedEverywhereHas([bob.account.ref]), 'his account')
    assert.ok(saves() >= 1, 'the list is kept')
    assert.deepEqual(app.removedEverywhere().map((e) => [e.name, e.rooms.sort()]), [['bob', ['family', 'lab']]])
    assert.ok(!JSON.stringify(app.removedEverywhere()).includes(bob.account.ref.slice(8, 30)), 'the list a page is given holds names, not keys')

    // back in one room: still barred everywhere else
    await app.addBack(family.topic, 'bob')
    assert.equal(row(family, 'bob').status, 'active'); assert.equal(row(lab, 'bob').status, 'revoked')
    assert.ok(app.removedEverywhereHas([bob.account.ref]))
    // back everywhere
    const b = await app.addBack(lab.topic, 'bob', { everywhere: true })
    assert.deepEqual(b.rooms, ['lab'])
    assert.equal(row(lab, 'bob').status, 'active')
    assert.equal(app.removedEverywhereHas([bob.account.ref, bob.device.ref, bob.key.ref]), false)
    assert.deepEqual(app.removedEverywhere(), [])
  } finally { lab.stop(); family.stop(); third.stop(); restore() }
})

test('back everywhere from the list itself, with no room open; somebody whose rooms are gone is just taken off it', async () => {
  const { restore } = stubSave()
  const me = owner(); const lab = await ownedRoom(me, 'lab'); const family = await ownedRoom(me, 'family'); const bob = person('bob'); const carol = person('carol', 'carol-pc')
  try {
    await lab.approve(await ask(bob, me.root.ref)); await family.approve(await ask(bob, me.root.ref)); await lab.approve(await ask(carol, me.root.ref))
    const app = appOver(me, [lab, family])
    await app.removePerson(lab.topic, 'bob', { everywhere: true })
    await app.removePerson(lab.topic, 'carol', { everywhere: true })
    const [first] = app.removedEverywhere()
    const b = await app.addBackEverywhere('bob', app.removedEverywhere().find((e) => e.name === 'bob').at)
    assert.deepEqual(b.rooms.sort(), ['family', 'lab'])
    assert.equal(row(lab, 'bob').status, 'active'); assert.equal(row(family, 'bob').status, 'active')
    assert.deepEqual(app.removedEverywhere().map((e) => e.name), ['carol'])
    assert.equal(row(lab, 'carol').status, 'revoked', 'the other one on the list is not touched')
    // carol's only room is no longer on this device: the line can still be taken off the list
    app.rooms.delete(lab.topic)
    const c = await app.addBackEverywhere('carol')
    assert.deepEqual(c.rooms, [])
    assert.deepEqual(app.removedEverywhere(), [])
    await assert.rejects(() => app.addBackEverywhere('carol'), /not on the list/)
    assert.ok(first)
  } finally { lab.stop(); family.stop(); restore() }
})

test('a person is their keys, not their name: another bob in another room is not touched', async () => {
  const { restore } = stubSave()
  const me = owner(); const lab = await ownedRoom(me, 'lab'); const family = await ownedRoom(me, 'family')
  const bob = person('bob'); const otherBob = person('bob', 'another-pc')
  try {
    await lab.approve(await ask(bob, me.root.ref)); await family.approve(await ask(otherBob, me.root.ref))
    const app = appOver(me, [lab, family])
    await app.removePerson(lab.topic, 'bob', { everywhere: true })
    assert.equal(row(family, 'bob').status, 'active')
    assert.equal(app.removedEverywhereHas([otherBob.account.ref, otherBob.device.ref]), false)
  } finally { lab.stop(); family.stop(); restore() }
})

// The daemon saves its config when the everywhere list changes; here that write goes to a folder of its own.
function stubSave () {
  const dir = mkdtempSync(join(tmpdir(), 'rkc-removed-cfg-')); dirs.push(dir)
  const before = process.env.RKEYCHAT_DATA
  process.env.RKEYCHAT_DATA = dir
  return { saves: () => readdirSync(dir).length, restore: () => { if (before === undefined) delete process.env.RKEYCHAT_DATA; else process.env.RKEYCHAT_DATA = before } }
}
