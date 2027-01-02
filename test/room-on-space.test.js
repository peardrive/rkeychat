// A room of the new model, end to end on two devices (docs/rooms-on-spaces.md, "The first slice", 3): made, a
// person from another account let in, an agent of the owner's computer signed in, the person taken out.
//
// Guy, 2027-01-01: "so that pearcast can easily and reliably join an rKeyChat space and see the files and interact
// with the agents. The agents are just members in this new space like anyone else."
//
// Real rKey trees and statements; the two devices talk over a wire of event emitters (no network, no pearcore), as
// in agents-come-back.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll, createSpace } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room, joinRequest } from '../src/room.js'
import { AccountBook } from '../src/account-book.js'
import { SCOPES } from '../src/proto.js'

const TOPIC = 'feedcafe'
const soon = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await soon(10) } return fn() }

async function tree (name, device) {
  const root = generate('bip340')
  const chain = await Chain.create(root, { label: 'root' })
  const dev = generate('ed25519'); const person = generate('ed25519')
  await chain.append(await enroll(root, { root: root.ref, key: dev.ref, consent: await consent(dev, root.ref), scope: ['device'], label: `device:${device}` }), root)
  await chain.append(await enroll(root, { root: root.ref, key: person.ref, consent: await consent(person, root.ref), scope: ['person'], label: `${name}@${device}` }), root)
  return { root, chain, dev, person }
}

async function world () {
  const guy = await tree('guy', 'mac')
  const jeff = await tree('jeff', 'pc')
  const kimiAccount = generate('ed25519'); const kimi = generate('ed25519')
  const dirs = []; const ends = []
  const rcfg = { name: 'house', topic: TOPIC, root: guy.root.ref, model: 'space', creator: guy.dev.ref }
  const make = (name, device, participants, rootSigner, own) => {
    const dir = mkdtempSync(join(tmpdir(), 'rkc-space-room-')); dirs.push(dir)
    const store = new RoomStore(dir)
    const book = new AccountBook({ file: join(dir, 'accounts.json') })
    book.take(own.chain.toJSON())
    const emitter = new EventEmitter()
    const space = { isSync: true, topicHash: TOPIC, publicKey: guy.dev.ref.slice(8), readWhitelist: [], broadcastWhitelist: [] }
    const core = {
      emitter,
      space: { list: async () => [space], update: async (s, o) => { Object.assign(space, o) } },
      messages: {
        send: async (s, content) => {
          const reads = (e) => !space.readWhitelist.length || space.readWhitelist.includes(e.key)
          for (const e of ends) if (e.emitter !== emitter && reads(e)) setImmediate(() => e.emitter.emit('SpaceMessage', { message: { topic: TOPIC, publicKey: device.ref.slice(8) }, content }))
        }
      },
      managers: { message: {}, connection: {}, sockets: {} }
    }
    ends.push({ emitter, key: device.ref.slice(8) })
    const room = new Room({ core, store, room: { ...rcfg }, device, root: rootSigner, participants, book })
    room.on('error', (err) => { throw err })
    return { room, book, space }
  }
  const mac = make('mac', guy.dev, { guy: { signer: guy.person, role: 'human' }, kimi: { signer: kimi, role: 'agent', account: kimiAccount } }, guy.root, guy)
  const pc = make('pc', jeff.dev, { jeff: { signer: jeff.person, role: 'human' } }, null, jeff)
  // the room is made on the Mac: the device the space is named after says whose it is
  mac.room.takeSpace({ statements: [await createSpace(guy.dev, { topic: TOPIC, owner: guy.root.ref, name: 'house' })] })
  for (const x of [mac, pc]) await x.room.start()
  return {
    guy, jeff, kimi, kimiAccount, mac, pc,
    done: async () => { mac.room.stop(); pc.room.stop(); await soon(450); for (const d of dirs) rmSync(d, { recursive: true, force: true }) }
  }
}

test('a room of the new model: a person let in, an agent signed in, everybody sees the same members, the person taken out', async () => {
  const w = await world()
  try {
    const { mac, pc } = w
    assert.ok(mac.room.spaceModel && !mac.room.chain, 'no chain of its own: the space and the trees')
    assert.ok(mac.room.isOwnerKey(w.guy.person.ref), 'the owner\'s person key is the owner\'s')
    assert.equal(mac.room.ownerName(), 'guy')

    // Jeff asks, bringing the tree that holds his keys; the owner says yes
    const req = await joinRequest({ root: w.guy.root.ref, deviceName: 'pc', device: w.jeff.dev, participants: { jeff: { signer: w.jeff.person, role: 'human' } } })
    req.accounts = [w.jeff.chain.toJSON()]
    assert.equal(await mac.room.approve(req), 1)
    assert.ok(mac.room.state.can(w.jeff.person.ref, SCOPES.chat))
    assert.ok(!mac.room.isOwnerKey(w.jeff.person.ref), 'a guest is not the owner')
    assert.ok(await until(() => mac.space.readWhitelist.includes(w.jeff.dev.ref.slice(8))), 'his device reads the space')

    // the Mac's computer signs its agent in: an account of its own, granted here, run by Guy's account
    assert.equal(await mac.room.signAgentIn('kimi'), 'signed')
    assert.equal(await mac.room.signAgentIn('kimi'), 'back')
    assert.ok(mac.room.state.can(w.kimi.ref, SCOPES.agent))
    assert.equal(mac.room.grantOf(w.kimiAccount.ref).operatedBy, w.guy.root.ref)

    // the PC learns who is in from rKey's message, the same member list
    assert.ok(await until(() => pc.room.state?.can(w.kimi.ref, SCOPES.chat)), 'the PC knows the agent')
    assert.ok(pc.room.state.can(w.jeff.person.ref, SCOPES.chat))
    assert.equal(pc.room.ownerName(), 'guy')
    const names = (room) => room.participantsList().filter((p) => p.status === 'active').map((p) => p.name).sort()
    assert.deepEqual(names(pc.room), ['guy', 'jeff', 'kimi'])
    assert.deepEqual(names(mac.room), names(pc.room))
    assert.equal(pc.room.participantsList().find((p) => p.name === 'kimi').role, 'agent')
    assert.equal(pc.room.participantsList().find((p) => p.name === 'jeff').role, 'human', 'a guest is a person, not an agent')

    // they talk: the agent's message reaches Jeff, Jeff's reaches the Mac
    await mac.room.post('kimi', 'hello from the agent')
    assert.ok(await until(() => pc.room.store.ordered.some((r) => r.text === 'hello from the agent')))
    await pc.room.post('jeff', 'hello from jeff')
    assert.ok(await until(() => mac.room.store.ordered.some((r) => r.text === 'hello from jeff')))

    // Jeff is taken out: at once, on both, and the space stops reading him
    await mac.room.removePerson('jeff')
    assert.ok(!mac.room.state.can(w.jeff.person.ref, SCOPES.chat))
    assert.ok(await until(() => !mac.space.readWhitelist.includes(w.jeff.dev.ref.slice(8))))
    const late = await pc.room.post('jeff', 'after').catch(() => null)
    await soon(100)
    assert.ok(!mac.room.store.ordered.some((r) => r.text === 'after'), 'what he writes after is not taken')
    assert.ok(late === null || late)
    assert.ok(mac.room.store.ordered.some((r) => r.text === 'hello from jeff'), 'what he wrote before stays')

    // a way of changing members not written yet for the new model says so
    await assert.rejects(() => mac.room.leave('guy'), /not yet in a room of the new model/)
  } finally { await w.done() }
})

test('a room\'s card says it is of the new model, and who the space is named after', async () => {
  const { roomCard, readCard } = await import('../src/room-card.js')
  const creator = `ed25519:${'ab'.repeat(32)}`
  const card = roomCard({ name: 'house', sharelink: 'pearcore://x', root: 'bip340:aa', topic: 'cd'.repeat(32), model: 'space', creator })
  assert.deepEqual({ model: card.model, creator: card.creator }, { model: 'space', creator })
  const back = readCard(card)
  assert.equal(back.model, 'space'); assert.equal(back.creator, creator)
  assert.throws(() => readCard({ ...card, model: 'other' }))
  assert.equal(readCard(roomCard({ name: 'old', sharelink: 'pearcore://y', root: 'bip340:aa', topic: 'ef'.repeat(32) })).model, undefined, 'a room of today stays one')
})

test('an agent whose key is its account (rkeychat add) is signed in under its name, and listed as in', async () => {
  const w = await world()
  try {
    const solo = generate('ed25519')
    w.mac.room.local.solo = { signer: solo, role: 'agent' }
    assert.equal(await w.mac.room.signAgentIn('solo'), 'signed')
    const row = w.mac.room.participantsList().find((p) => p.name === 'solo')
    assert.deepEqual({ role: row?.role, status: row?.status }, { role: 'agent', status: 'active' })
  } finally { await w.done() }
})
