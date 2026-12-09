// Signing a device in to an account: the NEW device shows the code, the account's device answers it.
//
// Guy, 2026-12-09: "The interaction for signing in a device is backward ... the linux should give a key that i can
// scan, which gives me their public key and connection space, which i sign and then return in a handshake inside that
// temporary space." Until then the account's device made the link and the new device had to be given it (pasted, on
// a machine with no camera). Step by step: docs/how-a-device-signs-in.md.
//
// Two (or three) devices here talk over a wire made of event emitters: no network, no pearcore. The keys and the
// signatures are real.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generate } from 'rkey'
import { encodeShareLink, decodeShareLink } from 'pearcore/src/utils/sharelink.utils.js'
import { Login, DEVICE, readLink, signProof } from '../src/login.js'
import { addParticipant, participantSigners, rootSigner } from '../src/config.js'
import { joinRequest } from '../src/room.js'
import { envelope } from '../src/proto.js'

process.env.RKEYCHAT_DATA = mkdtempSync(join(tmpdir(), 'rkc-device-'))

const soon = (ms = 20) => new Promise((r) => setTimeout(r, ms))
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await soon(10) } return fn() }
const TOPIC = 'c'.repeat(64)
const NONCE = '9'.repeat(24)
const hexOf = (ref) => ref.slice(ref.indexOf(':') + 1)

function wire () {
  const ends = new Map(); const sent = []
  return {
    sent,
    join (name, publicKey) {
      const emitter = new EventEmitter(); ends.set(name, emitter)
      return {
        emitter,
        send (space, content) {
          sent.push({ from: name, type: content.type, content })
          for (const [other, e] of ends) if (other !== name) setImmediate(() => e.emit('SpaceMessage', { message: { topic: space.topicHash, publicKey, space }, content }))
          return Promise.resolve()
        }
      }
    }
  }
}

/** A device. `account`: it holds an account's root and owns `rooms` rooms. `human`: the person on it, if any. */
function device (net, name, { human = null, account = false, rooms = 0, inRooms = 0 } = {}) {
  const key = generate('ed25519') // the device key; in the app it is the device's pearcore key
  const publicKey = hexOf(key.ref)
  const end = net.join(name, publicKey)
  const rootKey = account ? generate('bip340') : null
  const cfg = { deviceName: name, root: rootKey ? { suite: 'bip340', secretKey: rootKey.secretKey } : null, rooms: Array.from({ length: inRooms }, (_, i) => ({ name: `old ${i}` })), participants: {} }
  if (human) addParticipant(cfg, human, { role: 'human' })
  const approved = []; const joined = []; const events = []; const spaces = []; const left = []
  const owned = Array.from({ length: rooms }, (_, i) => {
    const topic = String(i + 1).repeat(64)
    return { isOwner: true, topic, cfg: { name: `room ${i + 1}`, sharelink: encodeShareLink({ spaceName: `rkeychat:room ${i + 1}`, publicKey, nonce: 'e'.repeat(24) }), root: rootKey.ref, topic }, state: null, approve: async (request, opts) => { approved.push({ room: `room ${i + 1}`, request, opts }) } }
  })
  const app = {
    device: key,
    cfg,
    get participants () { return participantSigners(cfg) },
    rooms: new Map(owned.map((room) => [room.topic, { room }])),
    find: () => null,
    root: () => rootSigner(cfg),
    emit: (type, body) => events.push({ type, ...body }),
    joinRoom: async (card) => { joined.push(card) },
    core: {
      emitter: end.emitter,
      messages: { send: end.send },
      space: {
        create: async ({ spaceName }) => { const s = { topicHash: TOPIC, sharelink: encodeShareLink({ spaceName, publicKey, nonce: NONCE }) }; spaces.push(s); return s },
        join: async (sharelink) => { const s = { topicHash: TOPIC, sharelink }; spaces.push(s); return s },
        list: async () => spaces,
        leave: async (s) => { left.push(s) }
      }
    }
  }
  return { app, login: new Login(app), approved, joined, events, key, publicKey, rootKey, left }
}

test('the new device shows the code; the account\'s device answers it, its person says yes, and the device is in every room', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 2 })
  const linux = device(net, 'linux', { human: 'alice' })

  const shown = await linux.login.show()
  assert.equal(shown.status, 'waiting')
  assert.match(shown.code, /^pearcore:\/\//, 'the code is a plain pearcore link, like every link here')
  const read = readLink(shown.code)
  assert.equal(read.action, 'device')
  assert.ok(decodeShareLink(shown.code).spaceName.startsWith(DEVICE + ':'))
  assert.equal(read.publicKey, linux.publicKey, 'the code names the new device\'s own key')
  assert.equal(net.sent.length, 0, 'showing a code says nothing to anyone')

  const answer = await mac.login.add(shown.code)
  assert.equal(answer.action, 'device')
  assert.equal(answer.ask.deviceName, 'linux')
  assert.equal(answer.ask.device, linux.key.ref, 'the person is shown the key that is in the code')
  assert.deepEqual(answer.ask.names, [{ name: 'alice', role: 'human' }])
  assert.ok(mac.events.find((e) => e.type === 'login-ask' && e.scanned), 'and is asked, as for any device at the door')
  assert.equal(mac.approved.length, 0, 'nothing is granted before the yes')
  assert.equal((await until(() => linux.login.shownView().status === 'asked')) && linux.login.shownView().account, 'alice')
  assert.equal(linux.login.shownView().by, 'macbook')

  const yes = await mac.login.grant(answer.topic)
  assert.equal(yes.granted, 'linux'); assert.equal(yes.rooms, 2)
  assert.equal(mac.approved.length, 2, 'signed in to every room the account owns')
  assert.ok(mac.approved.every((a) => a.opts.asOwner === true), 'as a device of the owner')
  assert.ok(mac.approved.every((a) => a.request.device.ref === linux.key.ref))

  await until(() => linux.login.shownView().status === 'joined')
  assert.deepEqual(linux.login.shownView().joined, ['room 1', 'room 2'])
  assert.deepEqual(linux.joined.map((c) => c.name), ['room 1', 'room 2'], 'the new device was told where the rooms are')

  // what crossed the space: who the account is, the request, the answer. No secret key is among it.
  const said = net.sent.map((m) => `${m.from}:${m.type}`)
  assert.deepEqual([...new Set(said)], ['macbook:device-hi', 'linux:device-req', 'macbook:login-ok'])
  assert.ok(!JSON.stringify(net.sent).includes(mac.rootKey.secretKey), 'the account\'s secret key never crosses')
})

test('a fresh device with no person on it takes the account\'s name, and asks with a new key for that person', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const fresh = device(net, 'zorin')
  const { code } = await fresh.login.show()
  const answer = await mac.login.add(code)
  assert.deepEqual(answer.ask.names, [{ name: 'alice', role: 'human' }])
  assert.equal(fresh.app.cfg.participants.alice.role, 'human', 'the new device is now that person')
  await mac.login.grant(answer.topic)
  await until(() => fresh.login.shownView().status === 'joined')
  assert.equal(mac.approved[0].request.participants[0].ref, fresh.app.cfg.participants.alice.ref, 'the key signed in is the one the new device made for itself')
})

test('a device that is already somebody else, with rooms, refuses: both devices are told why, and nothing waits for ever', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const other = device(net, 'linux', { human: 'bob', inRooms: 2 })
  const { code } = await other.login.show()
  await assert.rejects(mac.login.add(code), /already @bob and is in 2 room/)
  const v = other.login.shownView()
  assert.equal(v.status, 'failed'); assert.match(v.reason, /already @bob/)
  assert.equal(other.app.cfg.participants.bob.role, 'human', 'and it is still who it was')
  assert.equal(mac.approved.length, 0)
  assert.equal(mac.events.filter((e) => e.type === 'login-ask').length, 0, 'the account\'s person is not asked about a device that refused')
})

test('an answer that the root did not sign is ignored: seeing the code is not holding the account', async () => {
  const net = wire()
  const linux = device(net, 'linux', { human: 'alice' })
  const mallory = device(net, 'mallory', { human: 'alice', account: true, rooms: 1 })
  const victim = generate('bip340') // an account mallory does not hold
  await linux.login.show()
  // signed by mallory's own root, but said to be the victim's
  const proof = await signProof(mallory.app.root(), TOPIC, NONCE)
  await mallory.app.core.messages.send({ topicHash: TOPIC }, envelope('device-hi', { proof, root: victim.ref, name: 'alice', device: mallory.key.ref, deviceName: 'mallory' }))
  // the right root, a number that is not the code's
  const stale = await signProof(mallory.app.root(), TOPIC, '0'.repeat(24))
  await mallory.app.core.messages.send({ topicHash: TOPIC }, envelope('device-hi', { proof: stale, root: mallory.app.root().ref, name: 'alice', device: mallory.key.ref, deviceName: 'mallory' }))
  await soon(60)
  assert.equal(linux.login.shownView().status, 'waiting')
  assert.equal(net.sent.filter((m) => m.from === 'linux').length, 0, 'it answers nothing')
})

test('a code is used once: the first account to answer has it, a second is told it is taken', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const second = device(net, 'second', { human: 'alice', account: true, rooms: 1 })
  const linux = device(net, 'linux', { human: 'alice' })
  const { code } = await linux.login.show()
  const answer = await mac.login.add(code)
  await assert.rejects(second.login.add(code), /already been used/)
  // what the new device says in the space reaches both: the refusal is the second one's alone, and so is the request
  await soon(2200)
  assert.equal(mac.login.asking().length, 1, 'the first account is still asked: the refusal was not its own')
  assert.equal(second.events.filter((e) => e.type === 'login-ask').length, 0, 'the second account is never shown the request')
  await mac.login.grant(answer.topic)
  await until(() => linux.login.shownView().status === 'joined')
  assert.equal(second.approved.length, 0)
  assert.deepEqual(linux.joined.map((c) => c.root), [mac.rootKey.ref], 'it is in the first account\'s room and no other')
})

test('only the device that showed the code is heard in its space, and only for its own key', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const linux = device(net, 'linux', { human: 'alice' })
  const third = device(net, 'third', { human: 'alice' })
  const { code } = await linux.login.show()
  // a third device in the space asks to be signed in before the real one has answered
  const waiting = mac.login.add(code, { wait: 300 })
  const theirs = await joinRequest({ root: mac.rootKey.ref, deviceName: 'third', device: third.key, participants: third.app.participants })
  await third.app.core.messages.send({ topicHash: TOPIC }, envelope('device-req', { to: mac.publicKey, request: theirs }))
  const answer = await waiting
  assert.equal(answer.ask.device, linux.key.ref, 'the one asked about is the device in the code')
  // and a request sent from the right device but for another key is refused, not shown
  const net2 = wire()
  const mac2 = device(net2, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const liar = device(net2, 'liar', { human: 'alice' })
  const link = encodeShareLink({ spaceName: `${DEVICE}:abc123`, publicKey: liar.publicKey, nonce: NONCE })
  const w2 = mac2.login.add(link, { wait: 200 })
  await liar.app.core.messages.send({ topicHash: TOPIC }, envelope('device-req', { to: mac2.publicKey, request: theirs }))
  assert.equal((await w2).waiting, true)
  assert.equal(mac2.events.filter((e) => e.type === 'login-ask').length, 0)
  assert.ok(net2.sent.find((m) => m.from === 'macbook' && m.type === 'login-refused'))
  await mac.login.cancel(answer.topic); await mac2.login.cancel(TOPIC)
})

test('a device that does not hold the account key cannot add one, and a device cannot answer its own code', async () => {
  const net = wire()
  const phone = device(net, 'phone', { human: 'alice' })
  const linux = device(net, 'linux', { human: 'alice' })
  const { code } = await linux.login.show()
  await assert.rejects(phone.login.add(code), /holds the account key; this one does not/)
  const mac = device(wire(), 'macbook', { human: 'alice', account: true })
  const own = await mac.login.show()
  await assert.rejects(mac.login.add(own.code), /this device's own code/)
  assert.equal(net.sent.length, 0)
})

test('the no: the new device is told, and is not signed in', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const linux = device(net, 'linux', { human: 'alice' })
  const { code } = await linux.login.show()
  const answer = await mac.login.add(code)
  await mac.login.deny(answer.topic)
  await until(() => linux.login.shownView().status === 'failed')
  assert.match(linux.login.shownView().reason, /alice said no/)
  assert.equal(mac.approved.length, 0); assert.equal(linux.joined.length, 0)
})

test('the answer is repeated when the new device asks again, and it is signed in once', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const linux = device(net, 'linux', { human: 'alice' })
  const { code } = await linux.login.show()
  const answer = await mac.login.add(code)
  await mac.login.grant(answer.topic)
  const request = net.sent.find((m) => m.type === 'device-req').content
  await linux.app.core.messages.send({ topicHash: TOPIC }, request) // the answer was lost: the request comes again
  await until(() => net.sent.filter((m) => m.type === 'login-ok').length === 2)
  assert.equal(mac.approved.length, 1)
})

test('only rooms of the account the device signed in to are taken from the answer', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const linux = device(net, 'linux', { human: 'alice' })
  const { code } = await linux.login.show()
  const answer = await mac.login.add(code)
  // the answer, with a room of somebody else's slipped in
  const card = (root, n) => ({ name: n, sharelink: encodeShareLink({ spaceName: `rkeychat:${n}`, publicKey: 'd'.repeat(64), nonce: 'e'.repeat(24) }), root, topic: 'f'.repeat(64) })
  await mac.app.core.messages.send({ topicHash: TOPIC }, envelope('login-ok', { rooms: [card(mac.rootKey.ref, 'mine'), card('bip340:' + '7'.repeat(64), 'not mine')], name: 'alice' }))
  await until(() => linux.login.shownView().status === 'joined')
  assert.deepEqual(linux.joined.map((c) => c.name), ['mine'])
  await mac.login.cancel(answer.topic)
})

test('a device\'s code pasted where invitations go is answered as a device, not knocked on as a room', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const linux = device(net, 'linux', { human: 'alice' })
  const { code } = await linux.login.show()
  const answer = await mac.login.claim(code)
  assert.equal(answer.action, 'device')
  assert.equal(answer.ask.deviceName, 'linux')
  assert.equal(mac.login.knocks().length, 0, 'the account\'s device is not waiting to join anything')
  await mac.login.cancel(answer.topic)
})

test('the code can be taken away, and showing it again while it waits gives the same one', async () => {
  const net = wire()
  const linux = device(net, 'linux', { human: 'alice' })
  const a = await linux.login.show()
  const b = await linux.login.show()
  assert.equal(a.code, b.code)
  await linux.login.unshow()
  assert.equal(linux.login.shownView().status, 'none')
  assert.equal(linux.left.length, 1, 'its space is left')
})

test('the old direction (a link made by the account\'s device): a device that cannot become the account is told, the join does not hang', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const other = device(net, 'linux', { human: 'bob', inRooms: 1 })
  const offer = await mac.login.offer({})
  await assert.rejects(other.login.claim(offer.code), /already @bob/)
  await mac.login.cancel(offer.topic)
})
