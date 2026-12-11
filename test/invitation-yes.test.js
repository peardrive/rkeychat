// The owner's yes to an invitation goes through.
//
// Until 2026-12-02 it did not. A device that used an invitation sent its request ONCE; the owner's yes only set a
// mark and waited for the request to come again. Nothing came, so the person joining watched "waiting for the other
// device" for three minutes and was then told there was no answer, with the owner having said yes. (Found by letting
// two practice devices meet; lesson an-approved-invitation-waited-for-a-request-sent-once.)
//
// Both ends are mended, because the two ends of an invitation are rarely on the same version:
//   the owner's device lets the waiting device in at the moment of the yes, on the request the person was shown;
//   the joining device repeats its request with every knock the owner's device answers.
// Two devices here talk over a wire made of two event emitters: no network, no pearcore.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { generate } from 'rkey'
import { encodeShareLink } from 'pearcore/src/utils/sharelink.utils.js'
import { Login, LOOK_AGAIN } from '../src/login.js'
import { envelope } from '../src/proto.js'

const soon = (ms = 20) => new Promise((r) => setTimeout(r, ms))
const until = async (fn, ms = 2000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await soon(10) } return fn() }
const TOPIC = 'c'.repeat(64)
const ROOM = { name: 'lab', sharelink: encodeShareLink({ spaceName: 'lab', publicKey: 'd'.repeat(64), nonce: 'e'.repeat(24) }), root: 'ed25519:' + '1'.repeat(64), topic: 'f'.repeat(64) }

/** A wire both devices are on. `cut(name)` drops everything that device sends from then on. */
function wire () {
  const ends = new Map(); const silent = new Set(); const sent = []
  return {
    sent,
    cut: (name) => silent.add(name),
    join (name, publicKey) {
      const emitter = new EventEmitter(); ends.set(name, emitter)
      return {
        emitter,
        send (space, content) {
          sent.push({ from: name, type: content.type })
          if (silent.has(name)) return Promise.resolve()
          for (const [other, e] of ends) if (other !== name) setImmediate(() => e.emit('SpaceMessage', { message: { topic: space.topicHash, publicKey, space }, content }))
          return Promise.resolve()
        }
      }
    }
  }
}

function device (net, name, { human, owns = null, managers = undefined } = {}) {
  const key = generate('ed25519'); const person = generate('ed25519'); const account = generate('bip340')
  const publicKey = (name === 'host' ? 'a' : 'b').repeat(64)
  const end = net.join(name, publicKey)
  const approved = []; const joined = []; const events = []
  const room = owns && { isOwner: true, topic: owns.topic, cfg: owns, state: null, approve: async (request, opts) => { approved.push({ request, opts }) } }
  const spaces = []
  const app = {
    device: key,
    cfg: { deviceName: name, root: owns ? { ref: owns.root } : null, rooms: [], participants: { [human]: { role: 'human' } } },
    participants: { [human]: { signer: person, role: 'human' } },
    rooms: new Map(room ? [[room.topic, { room }]] : []),
    find: (k) => (room && k === room.cfg.name ? { room } : null),
    // the owner's device holds the room's root; a guest's device has an account of its own (made when it first joins)
    root: () => (owns ? { ref: owns.root } : account),
    emit: (type, body) => events.push({ type, ...body }),
    joinRoom: async (card) => { joined.push(card) },
    core: {
      managers,
      emitter: end.emitter,
      messages: { send: end.send },
      space: {
        create: async ({ spaceName }) => { const s = { topicHash: TOPIC, sharelink: encodeShareLink({ spaceName, publicKey, nonce: '9'.repeat(24) }) }; spaces.push(s); return s },
        join: async (sharelink) => { const s = { topicHash: TOPIC, sharelink }; spaces.push(s); return s },
        list: async () => spaces,
        leave: async () => {}
      }
    }
  }
  return { app, login: new Login(app), approved, joined, events, key, person }
}

test('the yes lets the waiting device in at once, though it never sends its request again', async () => {
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  const guest = device(net, 'guest', { human: 'bob' })
  const offer = await host.login.offer({ room: 'lab' })
  assert.match(offer.code, /^pearcore:\/\//)
  // the link read without being used (the block under a message, 2026-12-11): the device that made it knows the
  // project, the one that received it knows only that it is an invitation
  const made = host.login.describe(offer.code)
  assert.deepEqual({ kind: made.kind, mine: made.mine, room: made.room, used: made.used }, { kind: 'room', mine: true, room: 'lab', used: false })
  assert.deepEqual(guest.login.describe(offer.code), { kind: 'room' })
  assert.equal(host.events.length, 0, 'reading a link asks nobody anything')

  const claim = guest.login.claim(offer.code)
  const asked = await until(() => host.events.find((e) => e.type === 'login-ask'))
  assert.ok(asked, 'the owner is asked')
  assert.deepEqual(guest.login.describe(offer.code).knock, { topic: TOPIC, status: 'waiting', reason: null, roomName: 'lab', org: null, from: 'alice' }, 'once used, the block says the knock waits and names the project')
  assert.deepEqual(asked.names, [{ name: 'bob', role: 'human' }])
  assert.equal(host.approved.length, 0, 'nothing is granted before the yes')

  net.cut('guest') // a device on the version that sent its request once: from here it says nothing more
  assert.deepEqual(await host.login.grant(offer.topic), { granted: 'guest', room: 'lab', wake: false })
  const done = await claim
  assert.deepEqual(done.joined, ['lab'])
  assert.deepEqual(guest.joined, [ROOM], 'the joining device was told where the room is')
  assert.equal(host.approved.length, 1, 'signed in once')
  assert.equal(host.approved[0].opts.asOwner, false, 'a room invitation makes nobody an owner')
  assert.equal(net.sent.filter((m) => m.from === 'guest' && m.type === 'login-req').length, 1)
  assert.equal(host.login.describe(offer.code).used, true, 'the device that made it says it has been used')
  assert.equal(guest.login.describe(offer.code).knock.status, 'joined')
})

test('the yes is given to the request the owner was shown, not to one that came after it', async () => {
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  const guest = device(net, 'guest', { human: 'bob' })
  const offer = await host.login.offer({ room: 'lab' })
  const claim = guest.login.claim(offer.code)
  claim.catch(() => {})
  await until(() => host.events.find((e) => e.type === 'login-ask'))
  net.cut('guest')

  // the same device now asks for more than the owner was shown: a second name beside its own
  const { signProof } = await import('../src/login.js')
  const { joinRequest } = await import('../src/room.js')
  const more = await joinRequest({ root: ROOM.root, deviceName: 'guest', device: guest.key, participants: { bob: { signer: guest.person, role: 'human' }, mallory: { signer: generate('ed25519'), role: 'human' } } })
  const proof = await signProof(guest.key, TOPIC, '9'.repeat(24))
  host.app.core.emitter.emit('SpaceMessage', { message: { topic: TOPIC, publicKey: 'b'.repeat(64) }, content: envelope('login-req', { proof, device: guest.key.ref, request: more }) })
  await soon()
  assert.equal(host.approved.length, 0)

  host.login.grant(offer.topic)
  await until(() => host.approved.length)
  assert.deepEqual(host.approved[0].request.participants.map((p) => p.name), ['bob'], 'what was approved is what was shown')

  // and a request that comes after the yes gets the same answer: nobody is signed in a second time
  host.app.core.emitter.emit('SpaceMessage', { message: { topic: TOPIC, publicKey: 'b'.repeat(64) }, content: envelope('login-req', { proof, device: guest.key.ref, request: more }) })
  await soon()
  assert.equal(host.approved.length, 1)
  assert.equal(net.sent.filter((m) => m.from === 'host' && m.type === 'login-ok').length, 2, 'the repeat is answered again')
  host.login.cancel(offer.topic)
})

test('the yes lets in the device that asked and no other: another one holding the same link is told it is taken', async () => {
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  const guest = device(net, 'guest', { human: 'bob' })
  const offer = await host.login.offer({ room: 'lab' })
  const claim = guest.login.claim(offer.code)
  await until(() => host.events.find((e) => e.type === 'login-ask'))

  const { signProof } = await import('../src/login.js')
  const { joinRequest } = await import('../src/room.js')
  const other = generate('ed25519')
  const request = await joinRequest({ root: ROOM.root, deviceName: 'stranger', device: other, participants: { eve: { signer: generate('ed25519'), role: 'human' } } })
  const knock = async () => host.app.core.emitter.emit('SpaceMessage', { message: { topic: TOPIC, publicKey: '7'.repeat(64) }, content: envelope('login-req', { proof: await signProof(other, TOPIC, '9'.repeat(24)), device: other.ref, request }) })

  host.login.grant(offer.topic)
  await claim
  await knock()
  await soon()
  assert.equal(host.approved.length, 1)
  assert.deepEqual(host.approved[0].request.participants.map((p) => p.name), ['bob'])
  assert.ok(net.sent.some((m) => m.from === 'host' && m.type === 'login-refused'), 'the other device is told, not left waiting')
  host.login.cancel(offer.topic)
})

test('a waiting device sends its request again with every knock that is answered (an owner on the older version)', async () => {
  const net = wire()
  const guest = device(net, 'guest', { human: 'bob' })
  // the owner's device as it was: a yes sets a mark, and only a request that comes after it is answered
  const old = net.join('host', 'a'.repeat(64))
  const space = { topicHash: TOPIC, sharelink: encodeShareLink({ spaceName: 'rkeychat-invite:abc123', publicKey: 'a'.repeat(64), nonce: '9'.repeat(24) }) }
  let granted = false; let requests = 0
  old.emitter.on('SpaceMessage', ({ content }) => {
    if (content.type === 'handover-hi') old.send(space, envelope('handover-hello', { action: 'room', root: ROOM.root, name: 'alice', roomName: 'lab' }))
    if (content.type === 'login-req') { requests++; if (granted) old.send(space, envelope('login-ok', { rooms: [ROOM], name: 'alice' })) }
  })

  const claim = guest.login.claim(space.sharelink)
  await until(() => requests === 1)
  granted = true // the owner says yes; the old device sends nothing by itself
  const done = await claim // the next knock (three seconds) is answered, and the request goes with it
  assert.deepEqual(done.joined, ['lab'])
  assert.ok(requests >= 2, 'the request was sent again')
})

test('a yes the room cannot carry out is told to the waiting device, with the reason; it is not told it is in', async () => {
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  host.app.rooms.get(ROOM.topic).room.approve = async () => { throw new Error('too soon: a removed key can come back after the cooldown') }
  const guest = device(net, 'guest', { human: 'bob' })
  const offer = await host.login.offer({ room: 'lab' })
  const claim = guest.login.claim(offer.code)
  await until(() => host.events.find((e) => e.type === 'login-ask'))
  const told = assert.rejects(claim, /too soon: a removed key can come back after the cooldown/)
  await assert.rejects(host.login.grant(offer.topic), /guest was not let in: too soon/, 'the owner is told too')
  await told
  assert.equal(guest.joined.length, 0)
  assert.ok(!host.events.some((e) => e.type === 'login'), 'nothing says a device was let in')
  host.login.cancel(offer.topic)
})

// The other half of "the person waited three minutes": a link used the moment it was made is asked for on the
// network before the owner's notice has landed there, and the network library asks again only every ten minutes.
test('while nobody is found on the invitation, the network is asked again; once somebody is, it is left alone', async () => {
  assert.deepEqual(LOOK_AGAIN.slice(0, 3), [4, 10, 20], 'the first looks come while a person is still watching')
  const net = wire()
  const asked = []; let here = 0
  const guest = device(net, 'guest', {
    human: 'bob',
    managers: {
      sockets: { getConnectedSockets: () => new Array(here).fill({}) },
      connection: { discoveryMap: { [TOPIC]: { refresh: async (opts) => { asked.push(opts) } } } }
    }
  })
  const space = { topicHash: TOPIC, sharelink: encodeShareLink({ spaceName: 'rkeychat-invite:abc123', publicKey: 'a'.repeat(64), nonce: '9'.repeat(24) }) }
  const claim = guest.login.claim(space.sharelink)
  await soon(4300)
  assert.deepEqual(asked, [{ client: true, server: true }], 'asked again at four seconds, for both halves')

  // the owner's device is found: it answers the next knock, and nothing more is asked of the network
  here = 1
  const owner = net.join('host', 'a'.repeat(64))
  owner.emitter.on('SpaceMessage', ({ content }) => {
    if (content.type === 'handover-hi') owner.send(space, envelope('handover-hello', { action: 'room', root: ROOM.root, name: 'alice', roomName: 'lab' }))
    if (content.type === 'login-req') owner.send(space, envelope('login-ok', { rooms: [ROOM], name: 'alice' }))
  })
  assert.deepEqual((await claim).joined, ['lab'])
  assert.equal(asked.length, 1)
})

// ---- whoever the owner removed cannot ask to come back (Guy, 2026-12-02) ----
// "while a key is banned/removed, it should not be able to request joining again. I should have to manually add it
//  back". The owner is not asked at all, and the device is told at once, in words, why.
test('a device the owner removed from the room uses an invitation: refused at once, the owner is never asked', async () => {
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  const guest = device(net, 'guest', { human: 'bob' })
  host.app.rooms.get(ROOM.topic).room.putOut = (ref) => ref === guest.key.ref
  const offer = await host.login.offer({ room: 'lab' })
  await assert.rejects(guest.login.claim(offer.code), /the owner removed you from "lab": only they can add you back/)
  assert.ok(!host.events.some((e) => e.type === 'login-ask'), 'the owner is not asked')
  assert.equal(host.approved.length, 0)
  assert.equal(guest.joined.length, 0)
  host.login.cancel(offer.topic)
})

test('a person removed from every room of the owner is refused in a room they were never in', async () => {
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  const guest = device(net, 'guest', { human: 'bob' })
  host.app.rooms.get(ROOM.topic).room.putOut = () => false // not removed here: this room never had them
  host.app.removedEverywhereHas = (refs) => refs.includes(guest.person.ref)
  const offer = await host.login.offer({ room: 'lab' })
  await assert.rejects(guest.login.claim(offer.code), /the owner removed you from "lab": only they can add you back/)
  assert.ok(!host.events.some((e) => e.type === 'login-ask'))
  assert.equal(host.approved.length, 0)
  host.login.cancel(offer.topic)
})

test('two names on one device, one of them removed: the owner is shown the other one only, and the yes is for that one', async () => {
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  const guest = device(net, 'guest', { human: 'bob' })
  const helper = generate('ed25519')
  guest.app.cfg.participants.helper = { role: 'agent' }
  guest.app.participants.helper = { signer: helper, role: 'agent' }
  host.app.rooms.get(ROOM.topic).room.putOut = (ref) => ref === helper.ref
  const offer = await host.login.offer({ room: 'lab' })
  const claim = guest.login.claim(offer.code)
  const asked = await until(() => host.events.find((e) => e.type === 'login-ask'))
  assert.deepEqual(asked.names, [{ name: 'bob', role: 'human' }], 'the removed name is not in what the owner is asked')
  await host.login.grant(offer.topic)
  await claim
  assert.deepEqual(host.approved[0].request.participants.map((p) => p.name), ['bob'])
})

test('a login link is the owner\'s own device: a removed device of theirs is not refused there', async () => {
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  const guest = device(net, 'guest', { human: 'alice' })
  host.app.rooms.get(ROOM.topic).room.putOut = () => true
  host.app.removedEverywhereHas = () => true
  const offer = await host.login.offer({})
  const claim = guest.login.claim(offer.code)
  assert.ok(await until(() => host.events.find((e) => e.type === 'login-ask')), 'the owner is asked, as for any login')
  await host.login.grant(offer.topic)
  await claim
  assert.equal(host.approved[0].opts.asOwner, true)
})

// ---- the knock lasts (Guy, 2026-12-04: "it should stay in his recents until he specifically deletes it ... He can
// close it and open it back up, and it should still say, waiting to join this space") ----
const { mkdtempSync } = await import('node:fs')
const { tmpdir } = await import('node:os')
const { join: joinPath } = await import('node:path')
const freshData = () => { process.env.RKEYCHAT_DATA = mkdtempSync(joinPath(tmpdir(), 'rkc-knock-')) }

test('a knock from the app answers at once, says what it is for, and waits with no clock until the yes', async () => {
  freshData()
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  const guest = device(net, 'guest', { human: 'bob' })
  const offer = await host.login.offer({ room: 'lab' })
  const r = await guest.login.claim(offer.code, { wait: false })
  assert.equal(r.waiting, true)
  await until(() => guest.login.knocks()[0]?.roomName)
  const k = guest.login.knocks()[0]
  assert.deepEqual([k.status, k.roomName, k.from], ['waiting', 'lab', 'alice'])
  await until(() => host.login.asking().length)
  assert.equal(host.login.asking()[0].roomTopic, ROOM.topic, 'the owner sees which project it is for')
  await host.login.grant(offer.topic, { wake: true })
  await until(() => guest.login.knocks()[0]?.status === 'joined')
  const bob = host.approved[0].request.participants.find((p) => p.name === 'bob')
  assert.ok(bob.account?.ref?.startsWith('bip340:'), 'the guest asks as an account of its own, not as a key straight under the owner')
  assert.deepEqual(guest.login.knocks()[0].joined, ['lab'])
  await guest.login.stopAsking(k.topic)
  assert.deepEqual(guest.login.knocks(), [], 'taken off the list when the person dismisses it')
})

test('the owner restarts: the knock is still there to answer, and the yes still lets the device in', async () => {
  freshData()
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  const guest = device(net, 'guest', { human: 'bob' })
  const offer = await host.login.offer({ room: 'lab' })
  guest.login.claim(offer.code, { wait: false })
  await until(() => host.login.asking().length)

  // the owner's app quits and opens again: a new Login on the same data, the same space still in pearcore
  host.app.core.emitter.removeAllListeners('SpaceMessage')
  const again = new Login(host.app)
  await again.resume()
  assert.equal(again.asking().length, 1, 'the knock came back after the restart')
  assert.equal(again.asking()[0].deviceName, 'guest')
  await again.grant(offer.topic)
  await until(() => guest.login.knocks()[0]?.status === 'joined')
  assert.deepEqual(guest.joined, [ROOM], 'the yes given after the restart lets the device in')
  assert.equal(host.approved.length, 1)
})

test('the device that knocks restarts: it knocks again by itself and is still waiting, with nothing pasted again', async () => {
  freshData()
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  const guest = device(net, 'guest', { human: 'bob' })
  const offer = await host.login.offer({ room: 'lab' })
  guest.login.claim(offer.code, { wait: false })
  await until(() => host.login.asking().length)
  const before = net.sent.filter((m) => m.from === 'guest' && m.type === 'handover-hi').length

  const after = new Login(guest.app) // the same device, its app opened again
  assert.equal(after.knocks()[0].status, 'waiting', 'still waiting, from disk')
  await after.resume()
  await until(() => net.sent.filter((m) => m.from === 'guest' && m.type === 'handover-hi').length > before)
  assert.ok(net.sent.filter((m) => m.from === 'guest' && m.type === 'handover-hi').length > before, 'it knocks again')
  await after.stopAsking(after.knocks()[0].topic)
  await guest.login.stopAsking(guest.login.knocks()[0]?.topic ?? 'x').catch(() => {})
})
