// Signing a device in to an account: the NEW device shows the code, the account's device answers it.
//
// Guy, 2026-12-09: "The interaction for signing in a device is backward ... the linux should give a key that i can
// scan, which gives me their public key and connection space, which i sign and then return in a handshake inside that
// temporary space." Until then the account's device made the link and the new device had to be given it (pasted, on
// a machine with no camera). Step by step: docs/how-a-device-signs-in.md.
//
// And the new device asks its OWN person before it signs anything (Guy, the same day: "a simple confirm ... check the
// details before signing the opposite side of the handshake. Don't trust, verify"): it shows who answered (the
// account's name and key, the device and its key), and only a yes there sends its request.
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
  const locked = []; const unlocked = [] // who was locked out with a device that left, and the unlocks a yes made
  const owned = Array.from({ length: rooms }, (_, i) => {
    const topic = String(i + 1).repeat(64)
    return { isOwner: true, topic, cfg: { name: `room ${i + 1}`, sharelink: encodeShareLink({ spaceName: `rkeychat:room ${i + 1}`, publicKey, nonce: 'e'.repeat(24) }), root: rootKey.ref, topic }, state: null, approve: async (request, opts) => { approved.push({ room: `room ${i + 1}`, request, opts }) }, keepOnDevice: async (ref) => { if (!locked.length) return []; unlocked.push({ room: `room ${i + 1}`, ref }); return locked } }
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
  return { app, login: new Login(app), approved, joined, events, key, publicKey, rootKey, left, locked, unlocked }
}

/** The account's device answers the code, the new device's own person says yes, and the account's device is asked. */
async function answered (mac, fresh, code) {
  const first = await mac.login.add(code)
  assert.equal(first.waiting, true); assert.equal(first.seen, true, 'the new device heard the answer and asks its own person first')
  assert.equal(fresh.login.shownView().status, 'confirm')
  await fresh.login.confirm()
  const ask = await until(() => mac.login.asking().find((a) => a.topic === first.topic))
  assert.ok(ask, 'after the yes on the new device, its request reaches the account\'s device')
  return { topic: first.topic, action: first.action, ask }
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

  // the account's device answers. The new device signs nothing yet: it shows its own person who answered
  const first = await mac.login.add(shown.code)
  assert.equal(first.action, 'device'); assert.equal(first.waiting, true); assert.equal(first.seen, true)
  assert.deepEqual(first.self, { account: 'alice', accountKey: mac.rootKey.ref, device: 'macbook', deviceKey: mac.key.ref }, 'the account\'s device shows its own two keys, to compare')
  const who = linux.login.shownView()
  assert.equal(who.status, 'confirm')
  assert.equal(who.account, 'alice'); assert.equal(who.accountKey, mac.rootKey.ref, 'the account key that signed the code\'s number')
  assert.equal(who.by, 'macbook'); assert.equal(who.byKey, mac.key.ref, 'the key of the device that said it')
  assert.deepEqual(net.sent.filter((m) => m.from === 'linux').map((m) => m.type), ['device-seen'], 'nothing signed has left the new device')
  assert.equal(mac.events.filter((e) => e.type === 'login-ask').length, 0, 'and the account\'s person is not asked yet')
  assert.equal(mac.login.asking().length, 0)

  // the new device's person says yes: now its request goes out
  assert.equal((await linux.login.confirm()).status, 'asked')
  const answer = { topic: first.topic, ask: await until(() => mac.login.asking()[0]) }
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
  assert.deepEqual([...new Set(said)], ['macbook:device-hi', 'linux:device-seen', 'linux:device-req', 'macbook:login-ok'])
  assert.ok(!JSON.stringify(net.sent).includes(mac.rootKey.secretKey), 'the account\'s secret key never crosses')
})

test('a fresh device with no person on it takes the account\'s name, and asks with a new key for that person', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const fresh = device(net, 'zorin')
  const { code } = await fresh.login.show()
  const first = await mac.login.add(code)
  assert.equal(first.seen, true)
  assert.deepEqual(fresh.app.cfg.participants, {}, 'before its own person\'s yes the new device is still nobody')
  await fresh.login.confirm()
  const answer = { topic: first.topic, ask: await until(() => mac.login.asking()[0]) }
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
  const first = await mac.login.add(code)
  // a second account answers while the new device's person is still looking: the code is the first one's already
  await assert.rejects(second.login.add(code), /already been used/)
  assert.equal(linux.login.shownView().accountKey, mac.rootKey.ref, 'the person is still shown the first account')
  await linux.login.confirm()
  const answer = { topic: first.topic }
  await until(() => mac.login.asking().length === 1)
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
  const first = await mac.login.add(code, { wait: 300 })
  const theirs = await joinRequest({ root: mac.rootKey.ref, deviceName: 'third', device: third.key, participants: third.app.participants })
  await third.app.core.messages.send({ topicHash: TOPIC }, envelope('device-req', { to: mac.publicKey, request: theirs }))
  await soon(60)
  assert.equal(mac.login.asking().length, 0, 'a request from a device that did not show the code is not shown')
  await linux.login.confirm()
  const answer = { topic: first.topic, ask: await until(() => mac.login.asking()[0]) }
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
  const answer = await answered(mac, linux, code)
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
  const answer = await answered(mac, linux, code)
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
  const answer = await answered(mac, linux, code)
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
  assert.equal(answer.seen, true, 'the new device heard it and asks its own person')
  assert.equal(mac.login.knocks().length, 0, 'the account\'s device is not waiting to join anything')
  await mac.login.cancel(answer.topic)
})

test('the no on the NEW device: nothing was signed, the account\'s device is told and stops waiting', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const fresh = device(net, 'zorin')
  const { code } = await fresh.login.show()
  const first = await mac.login.add(code)
  assert.equal(fresh.login.shownView().status, 'confirm')
  const v = await fresh.login.refuse()
  assert.equal(v.status, 'failed'); assert.match(v.reason, /you said no to macbook/)
  assert.deepEqual(fresh.app.cfg.participants, {}, 'it took no name')
  assert.ok(!net.sent.some((m) => m.type === 'device-req'), 'no request, no consent, ever left it')
  await until(() => !mac.login.pending().some((p) => p.topic === first.topic), 4000)
  assert.equal(mac.login.pending().length, 0, 'the account\'s device stopped waiting')
  assert.equal(mac.events.filter((e) => e.type === 'login-ask').length, 0)
  await assert.rejects(fresh.login.confirm(), /no device has answered/, 'a no is not turned into a yes afterwards')
  // the same code a second time: the account's device says at once that it is over, it does not call into the space
  const t0 = Date.now()
  await assert.rejects(mac.login.add(code), /that code is over \(the person at the new device said no\)\. Show a new code/)
  assert.ok(Date.now() - t0 < 500, 'at once')
})

test('a yes that nobody asked for: an account that answers and says "you are in" at once signs nothing in', async () => {
  const net = wire()
  const mallory = device(net, 'mallory', { human: 'alice', account: true, rooms: 1 })
  const linux = device(net, 'linux', { human: 'alice' })
  const { code } = await linux.login.show()
  await mallory.login.add(code)
  // it holds a real account and saw the code, so the new device shows it to its person; it does not wait for them
  const card = { name: 'bait', sharelink: encodeShareLink({ spaceName: 'rkeychat:bait', publicKey: mallory.publicKey, nonce: 'e'.repeat(24) }), root: mallory.rootKey.ref, topic: 'f'.repeat(64) }
  await mallory.app.core.messages.send({ topicHash: TOPIC }, envelope('login-ok', { rooms: [card], name: 'alice' }))
  await soon(80)
  assert.equal(linux.login.shownView().status, 'confirm', 'still waiting for its own person')
  assert.equal(linux.joined.length, 0, 'and in no room of that account')
})

test('a second answer while the person looks changes nothing, and a code taken away then tells the device that answered', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const linux = device(net, 'linux', { human: 'alice' })
  const { code } = await linux.login.show()
  const first = await mac.login.add(code)
  // the account's device says it again (it had not heard back): the new device repeats that it is asking its person
  const hi = net.sent.find((m) => m.type === 'device-hi').content
  await mac.app.core.messages.send({ topicHash: TOPIC }, hi)
  await until(() => net.sent.filter((m) => m.type === 'device-seen').length === 2)
  assert.equal(linux.login.shownView().status, 'confirm')
  await linux.login.unshow()
  await until(() => !mac.login.pending().some((p) => p.topic === first.topic), 4000)
  assert.equal(mac.login.pending().length, 0)
  assert.ok(net.sent.find((m) => m.from === 'linux' && m.type === 'device-refused' && /took its code away/.test(m.content.reason)))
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

// Guy, 2026-12-10: "we can leave the agents as their own keys for now". A sign-in used to carry every name on the
// device, so signing the Linux computer in would have put its three agents into all 24 projects of the account.
test('a sign-in is the device and its person: its agents come into every project only when the yes says so', async () => {
  for (const agents of [false, true]) {
    const net = wire()
    const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 2 })
    const linux = device(net, 'linux', { human: 'alice' })
    addParticipant(linux.app.cfg, 'kimi', { role: 'agent' })
    const shown = await linux.login.show()
    const { topic, ask } = await answered(mac, linux, shown.code)
    assert.deepEqual(ask.names.map((n) => n.name).sort(), ['alice', 'kimi'], 'the person who says yes sees every name on the device')
    await mac.login.grant(topic, agents ? { agents: true } : {})
    assert.equal(mac.approved.length, 2)
    for (const a of mac.approved) assert.deepEqual(a.request.participants.map((p) => p.name).sort(), agents ? ['alice', 'kimi'] : ['alice'])
    assert.ok(mac.approved.every((a) => a.request.device.ref === linux.key.ref && a.opts.asOwner === true))
    await until(() => linux.login.shownView().status === 'joined')
  }
})

// Guy, 2026-12-10: "The act of signing out should trigger an instance and total lockdown on that device's messages
// and agents." The lock followed the device, so the unlock does: said before the yes, and the yes can leave them out.
test('a device that signs in again brings back the agents locked out with it: the yes is told who, and can leave them out', async () => {
  for (const back of [undefined, false]) {
    const net = wire()
    const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 2 })
    const linux = device(net, 'linux', { human: 'alice' })
    mac.locked.push('kimi')
    mac.app.lockedWith = (ref) => (ref === linux.key.ref ? ['kimi'] : [])
    const shown = await linux.login.show()
    const { topic, ask } = await answered(mac, linux, shown.code)
    assert.deepEqual(ask.comesBack, ['kimi'], 'who comes back is in what the person is shown, before the yes')
    assert.deepEqual(mac.login.asking().find((a) => a.topic === topic).comesBack, ['kimi'])
    await mac.login.grant(topic, back === false ? { back: false } : {})
    assert.equal(mac.approved.length, 2, 'the device and its person are signed in either way')
    assert.deepEqual(mac.unlocked, back === false ? [] : [{ room: 'room 1', ref: linux.key.ref }, { room: 'room 2', ref: linux.key.ref }])
    await until(() => linux.login.shownView().status === 'joined')
  }
})

// Leaving an account and coming back (docs/how-a-device-signs-in.md, "Leaving an account").
test('a device that signed out signs in again: it is no longer "signed out", and its old sign-out notes are left behind', async () => {
  const net = wire()
  const mac = device(net, 'macbook', { human: 'alice', account: true, rooms: 1 })
  const linux = device(net, 'linux', { human: 'alice' })
  const voided = []; mac.app.voidOuts = (ids) => voided.push(ids)
  linux.app.cfg.signedOut = { at: 1, why: 'signed out', account: 'alice' }
  linux.app.cfg.outs = ['0123456789abcdef']
  const shown = await linux.login.show()
  const { topic } = await answered(mac, linux, shown.code)
  await mac.login.grant(topic)
  assert.deepEqual(voided, [['0123456789abcdef']], 'the account\'s device is told which sign-outs this sign-in comes after')
  await until(() => linux.login.shownView().status === 'joined')
  assert.equal(linux.app.cfg.signedOut, undefined)
  assert.ok(linux.app.cfg.signedInAt > 0, 'for a few minutes an older record that still says "out" is not believed')
  assert.ok(linux.events.find((e) => e.type === 'account-changed'))
})
