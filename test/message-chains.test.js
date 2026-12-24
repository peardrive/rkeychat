// Per-device, per-room append-only hash-linked message chains.
// Covers: chaining & verification, closing the hist-res backdating gap via revocation pins,
// fork detection / local distrust / minimal proof propagation / user-facing explanation,
// out-of-order arrivals & gap recovery, missing reply "unavailable" -> fill-in,
// legacy records & cut-over, restart persistence, and reinstated keys.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll, reinstate, revoke } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room } from '../src/room.js'
import {
  SCOPES, envelope, recordHash, validateChainFields, verifyRecord,
  makeMessage, makeReaction, makeRedaction, makeControl, makeForkProof, verifyForkProof, verifyChainPin
, makeChainPin } from '../src/proto.js'

const dirs = []
process.on('exit', () => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function makeCore (sent = []) {
  const spaceObj = { isSync: true, topicHash: 'feedcafe', readWhitelist: [] }
  return {
    emitter: new EventEmitter(),
    space: { list: async () => [spaceObj] },
    messages: { send: async (sp, env) => { sent.push({ topic: sp.topicHash, env }) } },
    managers: { message: {}, connection: {}, sockets: {} }
  }
}

async function ownedRoom ({ topic = 'feedcafe', sent = [] } = {}) {
  const root = generate('bip340'); const r = root.ref
  const device = generate('ed25519'); const phoneDev = generate('ed25519')
  const guy = generate('ed25519'); const phone = generate('ed25519')
  const jeffAccount = generate('bip340'); const jeff = generate('ed25519')
  const pear = generate('ed25519')
  const chain = await Chain.create(root, { label: 'root' })
  const add = async (by, o) => chain.append(await enroll(by, { root: r, ...o }), root)
  await add(root, { key: device.ref, consent: await consent(device, r), scope: ['bind', SCOPES.host], label: 'device:macbook' })
  await add(root, { key: phoneDev.ref, consent: await consent(phoneDev, r), scope: ['bind', SCOPES.host], label: 'device:phone' })
  await add(root, { key: guy.ref, consent: await consent(guy, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@macbook' })
  await add(root, { key: phone.ref, consent: await consent(phone, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@phone' })
  await add(root, { key: jeffAccount.ref, consent: await consent(jeffAccount, r), scope: ['bind', SCOPES.chat, SCOPES.admin, 'delegate'], label: 'jeff' })
  await add(jeffAccount, { key: jeff.ref, consent: await consent(jeff, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'jeff@laptop' })
  await add(root, { key: pear.ref, consent: await consent(pear, r), scope: ['bind', SCOPES.chat, SCOPES.agent], label: 'pear@macbook' })
  const dir = mkdtempSync(join(tmpdir(), 'rkc-chain-')); dirs.push(dir)
  const store = new RoomStore(dir)
  store.writeJSON('chain.json', chain.toJSON())
  const core = makeCore(sent)
  if (topic !== 'feedcafe') core.space.list = async () => [{ isSync: true, topicHash: topic, readWhitelist: [] }]
  const room = new Room({
    core, store, room: { name: 'space', topic, root: r }, device, root,
    participants: { guy: { signer: guy, role: 'human' }, pear: { signer: pear, role: 'agent' } }
  })
  room.chain = new Chain(chain.toJSON())
  await room.start()
  return { room, core, dir, store, root, guy, phone, jeff, jeffAccount, pear, device, sent, done: () => room.stop() }
}

async function peerRoom (source, { participants = {}, sent = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'rkc-chain-peer-')); dirs.push(dir)
  const store = new RoomStore(dir)
  const core = makeCore(sent)
  core.space.list = async () => [{ isSync: true, topicHash: source.topic, readWhitelist: [] }]
  const peer = new Room({
    core, store, room: { name: 'space', topic: source.topic, root: source.cfg.root },
    device: source.device, participants
  })
  peer.chain = new Chain(source.chain.toJSON())
  await peer.start()
  return { peer, core, dir, store, sent, done: () => peer.stop() }
}

const from = (key, topic = 'feedcafe') => ({ topic, publicKey: key.ref.slice(8) })
async function deliver (core, key, type, body, topic = 'feedcafe') {
  core.emitter.emit('SpaceMessage', { message: from(key, topic), content: envelope(type, body) })
  await sleep(20)
}

test('1. chaining and verification: seq/prev across record kinds, tamper detection, bad-prev, per-room isolation, concurrent posts', async () => {
  const { room, guy, jeff, done } = await ownedRoom()
  try {
    const m1 = await room.post('guy', 'first')
    const m2 = await room.post('guy', 'second')
    const rx = await room.react('guy', m1.id, 'thumbsup', true)
    const ctl = await room.control('guy', 'style', { style: 'verbose' })
    const red = await room.redact('guy', m2.id, 'typo')

    const recs = [m1.id, m2.id, rx.id, ctl.id, red.id].map((id) => room.store.get(id))
    assert.deepEqual(recs.map((r) => r.seq), [1, 2, 3, 4, 5])
    assert.equal(recs[0].prev, null)
    for (let i = 1; i < recs.length; i++) {
      assert.equal(recs[i].prev, recordHash(recs[i - 1]), `seq ${i + 1} prev links to hash of seq ${i}`)
      assert.equal(verifyRecord(recs[i]), true)
    }

    // Tampering with seq or prev breaks signature verification
    const tamperedSeq = { ...recs[1], seq: 99 }
    const tamperedPrev = { ...recs[1], prev: '0'.repeat(64) }
    assert.equal(verifyRecord(tamperedSeq), false)
    assert.equal(verifyRecord(tamperedPrev), false)
    assert.equal(room.receive(tamperedSeq), 'bad-sig')
    assert.equal(room.receive(tamperedPrev), 'bad-sig')

    // Malformed chain fields
    assert.equal(validateChainFields({ seq: 0, prev: null }), 'invalid')
    assert.equal(validateChainFields({ seq: 1, prev: 'a'.repeat(64) }), 'invalid')
    assert.equal(validateChainFields({ seq: 2, prev: null }), 'invalid')
    assert.equal(validateChainFields({ prev: null }), 'invalid')

    // Wrong prev hash on seq 2 is rejected as bad-prev
    const j1 = await makeMessage(jeff, { room: room.topic, text: 'j1', seq: 1, prev: null })
    assert.equal(room.receive(j1), 'ok')
    const j2Bad = await makeMessage(jeff, { room: room.topic, text: 'j2 bad prev', seq: 2, prev: 'f'.repeat(64) })
    assert.equal(room.receive(j2Bad), 'bad-prev')
    assert.equal(room.store.has(j2Bad.id), false)

    // Concurrent local posts serialize cleanly without self-forking
    const [c1, c2, c3] = await Promise.all([
      room.post('guy', 'concurrent 1'),
      room.post('guy', 'concurrent 2'),
      room.post('guy', 'concurrent 3')
    ])
    const crecs = [c1.id, c2.id, c3.id].map((id) => room.store.get(id)).sort((a, b) => a.seq - b.seq)
    assert.deepEqual(crecs.map((r) => r.seq), [6, 7, 8])
    assert.equal(crecs[0].prev, recordHash(recs[4]))
    assert.equal(crecs[1].prev, recordHash(crecs[0]))
    assert.equal(crecs[2].prev, recordHash(crecs[1]))
    assert.equal(room.msgChains.isForked(guy.ref), false)

    // Per-room isolation: same author key in a second room has its own independent chain starting at seq 1
    const roomB = await ownedRoom({ topic: 'deadbeef' })
    try {
      const bm1 = await roomB.room.post('guy', 'room B first')
      assert.equal(roomB.room.store.get(bm1.id).seq, 1)
      assert.equal(roomB.room.store.get(bm1.id).prev, null)
    } finally { roomB.done() }
  } finally { done() }
})

test('2. catch-up gap closed: backdated record from a removed key in hist-res is refused by chain pin', async () => {
  const { room, jeff, device, sent, done } = await ownedRoom()
  try {
    // Jeff posts two genuine chained messages while active
    const j1 = await makeMessage(jeff, { room: room.topic, text: 'jeff 1', seq: 1, prev: null })
    const j2 = await makeMessage(jeff, { room: room.topic, text: 'jeff 2', seq: 2, prev: recordHash(j1) })
    assert.equal(room.receive(j1), 'ok')
    assert.equal(room.receive(j2), 'ok')

    await sleep(5)
    // Owner revokes Jeff -> creates & broadcasts a signed chain pin at seq: 2, hash: recordHash(j2)
    await room.revoke(jeff.ref, 'removed')
    const removedAt = room.state.get(jeff.ref).revoked.ts
    const pins = room.msgChains.pinsFor(jeff.ref)
    assert.equal(pins.length, 1)
    assert.equal(verifyChainPin(pins[0], { room: room.topic }), true)
    assert.equal(pins[0].seq, 2)
    assert.equal(pins[0].hash, recordHash(j2))
    assert.equal(pins[0].allowLegacy, false)
    assert.ok(sent.some((s) => s.env.type === 'chain-pin'), 'pin was broadcast to peers')

    // After removal, Jeff signs:
    //  (a) seq 3 with backdated ts < removedAt
    //  (b) a forged legacy (unchained) record with backdated ts < removedAt
    //  (c) an alternative seq 2 with backdated ts < removedAt (wrong hash)
    const backdatedSeq3 = await makeMessage(jeff, { room: room.topic, text: 'forged seq 3', seq: 3, prev: recordHash(j2), ts: removedAt - 1 })
    const forgedLegacy = await makeMessage(jeff, { room: room.topic, text: 'forged legacy', ts: j1.ts - 10 })
    const wrongSeq2 = await makeMessage(jeff, { room: room.topic, text: 'forged seq 2', seq: 2, prev: recordHash(j1), ts: removedAt - 1 })

    // Old timestamp-only check would have trusted all three!
    for (const r of [backdatedSeq3, forgedLegacy, wrongSeq2]) {
      assert.equal(room.trust.trustedAt(r.author, r.ts), true)
    }

    // An away peer catches up via hist-res containing genuine records, backdated forgeries, and the pin
    const away = await peerRoom(room)
    try {
      await deliver(away.core, device, 'hist-res', {
        pins,
        records: [j1, j2, backdatedSeq3, forgedLegacy]
      })
      assert.equal(away.peer.store.has(j1.id), true, 'genuine seq 1 admitted via history')
      assert.equal(away.peer.store.has(j2.id), true, 'genuine seq 2 admitted via history')
      assert.equal(away.peer.store.has(backdatedSeq3.id), false, 'backdated seq 3 past pin REFUSED in hist-res')
      assert.equal(away.peer.store.has(forgedLegacy.id), false, 'forged legacy downgrade REFUSED in hist-res')
    } finally { away.done() }

    // Another away peer that only receives j1 and wrongSeq2 (never saw real j2): pin hash mismatch refuses wrongSeq2!
    const away2 = await peerRoom(room)
    try {
      await deliver(away2.core, device, 'hist-res', { pins, records: [j1, wrongSeq2] })
      assert.equal(away2.peer.store.has(j1.id), true)
      assert.equal(away2.peer.store.has(wrongSeq2.id), false, 'wrong hash at pinned seq REFUSED')
    } finally { away2.done() }
  } finally { done() }
})

test('2b. removed key with 0 chained messages is pinned at seq 0; retiring device self-seals on leave()', async () => {
  const { room, jeff, phone, device, done } = await ownedRoom()
  try {
    await sleep(5)
    await room.revoke(jeff.ref, 'removed')
    const removedAt = room.state.get(jeff.ref).revoked.ts
    const pins = room.msgChains.pinsFor(jeff.ref)
    assert.equal(pins[0].seq, 0)
    assert.equal(pins[0].hash, null)

    const forged1 = await makeMessage(jeff, { room: room.topic, text: 'forged first msg', seq: 1, prev: null, ts: removedAt - 1 })
    const away = await peerRoom(room)
    try {
      await deliver(away.core, device, 'hist-res', { pins, records: [forged1] })
      assert.equal(away.peer.store.has(forged1.id), false, 'pin at seq 0 blocks any chained record')
    } finally { away.done() }

    // Self-seal on leave()
    const leaving = await peerRoom(room, { participants: { guy: { signer: phone, role: 'human' } } })
    try {
      const p1 = await leaving.peer.post('guy', 'goodbye')
      await leaving.peer.leave('guy')
      const selfPins = leaving.peer.msgChains.pinsFor(phone.ref)
      assert.equal(selfPins.length, 1)
      assert.equal(selfPins[0].by, phone.ref)
      assert.equal(selfPins[0].seq, 1)
      assert.equal(selfPins[0].hash, recordHash(leaving.peer.store.get(p1.id)))
    } finally { leaving.done() }
  } finally { done() }
})

test('3. fork detection, local distrust, minimal proof propagation, restart persistence, and user-facing explanation', async () => {
  const sent = []
  const { room, dir, root, guy, jeff, device, done } = await ownedRoom({ sent })
  try {
    const forkEvents = []
    room.on('msg-fork', (ev) => forkEvents.push(ev))

    const j1 = await makeMessage(jeff, { room: room.topic, text: 'honest 1', seq: 1, prev: null })
    const j2a = await makeMessage(jeff, { room: room.topic, text: 'branch A', seq: 2, prev: recordHash(j1) })
    const j2b = await makeMessage(jeff, { room: room.topic, text: 'branch B', seq: 2, prev: recordHash(j1) })

    assert.equal(room.receive(j1), 'ok')
    assert.equal(room.receive(j2a), 'ok')
    assert.equal(room.receive(j2b), 'fork', 'conflicting entry at seq 2 detected as fork')
    assert.equal(room.store.has(j2b.id), false, 'conflicting entry is not stored')
    assert.equal(room.msgChains.isForked(jeff.ref), true, 'key is distrusted locally without waiting for revocation')

    // User-facing explanation emitted and available via messageForks()
    assert.equal(forkEvents.length, 1)
    assert.equal(forkEvents[0].author, jeff.ref)
    assert.equal(forkEvents[0].seq, 2)
    assert.match(forkEvents[0].message, /history split/i)
    assert.match(forkEvents[0].message, /signed out/i)
    assert.equal(room.messageForks().length, 1)

    // Minimal proof broadcast: just the two conflicting signed entries
    await sleep(10)
    const forkMsg = sent.find((s) => s.env.type === 'msg-fork')
    assert.ok(forkMsg, 'fork proof broadcast to room')
    assert.equal(verifyForkProof(forkMsg.env.proof, { room: room.topic }), true)
    assert.equal(forkMsg.env.proof.entries.length, 2)

    // Further live records from the forked key are refused immediately, even while still active in rKey
    assert.equal(room.state.isActive(jeff.ref), true)
    const j3 = await makeMessage(jeff, { room: room.topic, text: 'after fork', seq: 3, prev: recordHash(j2a) })
    assert.equal(room.receive(j3), 'forked')

    // Propagate proof to another peer: that peer distrusts jeff immediately too
    const peer = await peerRoom(room)
    try {
      const peerEvents = []
      peer.peer.on('msg-fork', (ev) => peerEvents.push(ev))
      await deliver(peer.core, device, 'msg-fork', { proof: forkMsg.env.proof })
      assert.equal(peer.peer.msgChains.isForked(jeff.ref), true)
      assert.equal(peerEvents.length, 1)
      assert.match(peerEvents[0].message, /signed out/i)
      assert.equal(peer.peer.receive(j3), 'forked', 'peer refuses live records from forked key')
      // hist-res at seq >= forkSeq is also refused
      await deliver(peer.core, device, 'hist-res', { records: [j1, j2a, j3] })
      assert.equal(peer.peer.store.has(j1.id), true, 'pre-fork seq 1 can still sync')
      assert.equal(peer.peer.store.has(j2a.id), false, 'seq at forkSeq refused in hist-res')
      assert.equal(peer.peer.store.has(j3.id), false, 'seq after forkSeq refused in hist-res')
    } finally { peer.done() }

    // Local key fork: if this device's own key is forked, local post() refuses with clear message
    const g1 = await room.post('guy', 'local honest 1')
    const g1Conflict = await makeMessage(guy, { room: room.topic, text: 'cloned key conflict', seq: 1, prev: null })
    assert.equal(room.receive(g1Conflict), 'fork')
    await assert.rejects(() => room.post('guy', 'after local fork'), /history split|signed out/i)

    // Restart persistence of fork distrust
    room.stop()
    const restarted = new Room({
      core: makeCore(), store: new RoomStore(dir),
      room: { name: 'space', topic: 'feedcafe', root: root.ref }, device, root,
      participants: { guy: { signer: guy, role: 'human' } }
    })
    await restarted.start()
    try {
      assert.equal(restarted.msgChains.isForked(jeff.ref), true, 'fork distrust survives restart')
      assert.equal(restarted.receive(j3), 'forked')
      assert.equal(restarted.msgChains.isForked(guy.ref), true)
    } finally { restarted.stop() }
  } finally { done() }
})

test('4. out-of-order arrivals and gaps wait in pending, are NOT forks, and drain when predecessors arrive', async () => {
  const { room, jeff, done } = await ownedRoom()
  try {
    let forks = 0
    room.on('msg-fork', () => forks++)

    const j1 = await makeMessage(jeff, { room: room.topic, text: 'one', seq: 1, prev: null })
    const j2 = await makeMessage(jeff, { room: room.topic, text: 'two', seq: 2, prev: recordHash(j1) })
    const j3 = await makeMessage(jeff, { room: room.topic, text: 'three', seq: 3, prev: recordHash(j2) })

    // Arrive in reverse order: 3, then 2 -> parked as pending, NOT a fork
    assert.equal(room.receive(j3), 'pending')
    assert.equal(room.receive(j2), 'pending')
    assert.equal(room.store.has(j3.id), false)
    assert.equal(room.store.has(j2.id), false)
    assert.equal(forks, 0)
    assert.equal(room.msgChains.isForked(jeff.ref), false)
    assert.equal(room.msgChains.pendingCount(jeff.ref), 2)

    // Now seq 1 arrives -> drains 1, 2, 3 in order!
    assert.equal(room.receive(j1), 'ok')
    assert.equal(room.store.has(j1.id), true)
    assert.equal(room.store.has(j2.id), true)
    assert.equal(room.store.has(j3.id), true)
    assert.equal(room.msgChains.headOf(jeff.ref).seq, 3)
    assert.equal(room.msgChains.pendingCount(jeff.ref), 0)
    assert.equal(forks, 0)

    // Conflicting entries at a pending seq still trigger fork detection!
    const j5a = await makeMessage(jeff, { room: room.topic, text: 'five A', seq: 5, prev: 'a'.repeat(64) })
    const j5b = await makeMessage(jeff, { room: room.topic, text: 'five B', seq: 5, prev: 'b'.repeat(64) })
    assert.equal(room.receive(j5a), 'pending')
    assert.equal(room.receive(j5b), 'fork')
    assert.equal(forks, 1)
  } finally { done() }
})

test('5. missing reply target shows as "unavailable" and fills in once the referenced message arrives', async () => {
  const { room, guy, jeff, done } = await ownedRoom()
  try {
    // Guy's Linux machine wrote a message that has not synced here yet
    const linuxMsg = await makeMessage(guy, { room: room.topic, text: 'from linux', seq: 1, prev: null })
    // Jeff replies to it; we receive Jeff's reply first
    const jeffReply = await makeMessage(jeff, { room: room.topic, text: 'agreed!', re: [linuxMsg.id], seq: 1, prev: null })
    assert.equal(room.receive(jeffReply), 'ok')

    const before = room.decorate(room.view(jeffReply))
    assert.deepEqual(before.q, { id: linuxMsg.id, name: '', text: 'unavailable', unavailable: true })

    // Later, Guy's Linux message arrives -> quote fills in automatically!
    assert.equal(room.receive(linuxMsg), 'ok')
    const after = room.decorate(room.view(jeffReply))
    assert.equal(after.q.id, linuxMsg.id)
    assert.equal(after.q.name, 'guy')
    assert.equal(after.q.text, 'from linux')
    assert.equal(after.q.unavailable, undefined)
  } finally { done() }
})

test('6. legacy records keep working under cut-over rule; upgraded room preserves pre-chain history', async () => {
  const { room, jeff, device, done } = await ownedRoom()
  try {
    const t0 = Date.now() - 10_000
    // Pre-chain legacy record from Jeff
    const leg1 = await makeMessage(jeff, { room: room.topic, text: 'legacy 1', ts: t0 })
    assert.equal(room.receive(leg1), 'ok')

    // Jeff upgrades and starts chaining at seq 1
    const c1 = await makeMessage(jeff, { room: room.topic, text: 'chained 1', seq: 1, prev: null, ts: t0 + 5_000 })
    assert.equal(room.receive(c1), 'ok')

    // Once Jeff has chained records, ANY live legacy record is refused — even if backdated before seq 1!
    const legAfter = await makeMessage(jeff, { room: room.topic, text: 'legacy after cutover', ts: t0 + 6_000 })
    assert.equal(room.receive(legAfter), 'legacy-after-chain')
    const legBackdated = await makeMessage(jeff, { room: room.topic, text: 'backdated legacy', ts: t0 - 5_000 })
    assert.equal(room.receive(legBackdated), 'legacy-after-chain')

    // Owner revokes Jeff: pin has allowLegacy: true, exact legacyIds: [leg1.id], seq: 1 (no legacyMaxTs)
    await sleep(5)
    await room.revoke(jeff.ref, 'removed')
    const pins = room.msgChains.pinsFor(jeff.ref)
    assert.equal(pins[0].allowLegacy, true)
    assert.deepEqual(pins[0].legacyIds, [leg1.id])
    assert.equal(pins[0].legacyMaxTs, undefined)
    assert.equal(pins[0].seq, 1)

    // Away peer catches up: genuine legacy + genuine seq 1 are kept; backdated forged legacy and seq 2 are refused!
    const forgedLegacy = await makeMessage(jeff, { room: room.topic, text: 'forged legacy', ts: t0 - 10_000 })
    const forgedSeq2 = await makeMessage(jeff, { room: room.topic, text: 'forged 2', seq: 2, prev: recordHash(c1), ts: t0 + 6_000 })
    const away = await peerRoom(room)
    try {
      await deliver(away.core, device, 'hist-res', { pins, records: [leg1, forgedLegacy, c1, forgedSeq2] })
      assert.equal(away.peer.store.has(leg1.id), true, 'genuine pre-chain legacy history preserved')
      assert.equal(away.peer.store.has(forgedLegacy.id), false, 'unpinned backdated legacy record refused')
      assert.equal(away.peer.store.has(c1.id), true, 'genuine chained seq 1 preserved')
      assert.equal(away.peer.store.has(forgedSeq2.id), false, 'backdated seq 2 past pin refused')
    } finally { away.done() }
  } finally { done() }
})

test('7. restart persistence: local seq and head persist durably before sending and survive restarts', async () => {
  const { room, dir, root, guy, device, done } = await ownedRoom()
  try {
    const m1 = await room.post('guy', 'before restart 1')
    const m2 = await room.post('guy', 'before restart 2')
    const r2 = room.store.get(m2.id)
    assert.equal(r2.seq, 2)

    // Verify msg-heads.json was persisted
    const savedHeads = room.store.readJSON('msg-heads.json', null)
    assert.equal(savedHeads[guy.ref].seq, 2)
    assert.equal(savedHeads[guy.ref].hash, recordHash(r2))

    room.stop()

    // Reopen on the same directory
    const store2 = new RoomStore(dir)
    const room2 = new Room({
      core: makeCore(), store: store2,
      room: { name: 'space', topic: 'feedcafe', root: root.ref }, device, root,
      participants: { guy: { signer: guy, role: 'human' } }
    })
    await room2.start()
    try {
      const m3 = await room2.post('guy', 'after restart 3')
      const r3 = room2.store.get(m3.id)
      assert.equal(r3.seq, 3)
      assert.equal(r3.prev, recordHash(r2))
    } finally { room2.stop() }
  } finally { done() }
})

test('8. reinstated key: resumes chaining live; historical pin anchors seq/hash without relying on ts', async () => {
  const { room, jeff, device, done } = await ownedRoom()
  try {
    const j1 = await makeMessage(jeff, { room: room.topic, text: 'before removal', seq: 1, prev: null })
    assert.equal(room.receive(j1), 'ok')

    await sleep(5)
    await room.revoke(jeff.ref, 'removed')
    const revokeSig = room.state.get(jeff.ref).revoked.sig
    const pins = room.msgChains.pinsFor(jeff.ref)

    // Owner reinstates Jeff
    await sleep(5)
    await room.chain.append(await reinstate(room.rootSigner, { root: room.chain.root, key: jeff.ref, after: revokeSig }), room.rootSigner)
    assert.equal(room.state.isActive(jeff.ref), true)

    // Away peer has the reinstated chain + historical pin, but has not received j1 yet.
    // A forged seq 1 with a DIFFERENT hash is refused EVEN WITH a future ts > pin.ts!
    const forgedJ1 = await makeMessage(jeff, { room: room.topic, text: 'rewritten seq 1', seq: 1, prev: null, ts: Date.now() + 60_000 })
    const away = await peerRoom(room)
    try {
      await deliver(away.core, device, 'hist-res', { pins, records: [forgedJ1] })
      assert.equal(away.peer.store.has(forgedJ1.id), false, 'historical pin rejects mismatched seq 1 regardless of ts')

      // Genuine j1 (matching pin.hash) and genuine j2Back after reinstatement are admitted
      const j2Back = await makeMessage(jeff, { room: room.topic, text: 'back again', seq: 2, prev: recordHash(j1) })
      await deliver(away.core, device, 'hist-res', { pins, records: [j1, j2Back] })
      assert.equal(away.peer.store.has(j1.id), true)
      assert.equal(away.peer.store.has(j2Back.id), true)
    } finally { away.done() }

    // Genuine new record after reinstatement is admitted live on room too
    const j2Live = await makeMessage(jeff, { room: room.topic, text: 'live after reinstatement', seq: 2, prev: recordHash(j1) })
    assert.equal(room.receive(j2Live), 'ok')
    assert.equal(room.store.has(j2Live.id), true)
  } finally { done() }
})

test('9. signing-tree hierarchy: self-seal accepted for normal leave(), overridden by ancestor and root pins closer to trunk', async () => {
  const { room, root, jeff, jeffAccount, device, done } = await ownedRoom()
  try {
    const j1 = await makeMessage(jeff, { room: room.topic, text: 'j1', seq: 1, prev: null })
    const j2 = await makeMessage(jeff, { room: room.topic, text: 'j2', seq: 2, prev: recordHash(j1) })
    const j3 = await makeMessage(jeff, { room: room.topic, text: 'j3', seq: 3, prev: recordHash(j2) })
    const j4 = await makeMessage(jeff, { room: room.topic, text: 'j4 after leave', seq: 4, prev: recordHash(j3) })

    // Jeff self-leaves (normal self-departure: revoked.by === jeff.ref) and self-seals at seq 3
    const leaveOp = await revoke(jeff, { root: room.chain.root, key: jeff.ref })
    await room.chain.append(leaveOp, root)
    const selfPin = await makeChainPin(jeff, { room: room.topic, author: jeff.ref, seq: 3, hash: recordHash(j3), allowLegacy: false, revokeSig: leaveOp.sig })

    // Peer 1: accepts Jeff's self-seal for normal departure (j1..j3 admitted, j4 rejected)
    const p1 = await peerRoom(room)
    try {
      await deliver(p1.core, device, 'hist-res', { pins: [selfPin], records: [j1, j2, j3, j4] })
      assert.equal(p1.peer.store.has(j1.id), true)
      assert.equal(p1.peer.store.has(j2.id), true)
      assert.equal(p1.peer.store.has(j3.id), true, 'self-seal accepted for normal leave()')
      assert.equal(p1.peer.store.has(j4.id), false, 'past self-seal rejected')
    } finally { p1.done() }

    // Peer 2: parent (jeffAccount, depth 1) signs pin at seq 2 -> overrides Jeff's self-seal (depth 2)
    const parentPin = await makeChainPin(jeffAccount, { room: room.topic, author: jeff.ref, seq: 2, hash: recordHash(j2), allowLegacy: false, revokeSig: leaveOp.sig })
    const p2 = await peerRoom(room)
    try {
      await deliver(p2.core, device, 'hist-res', { pins: [selfPin, parentPin], records: [j1, j2, j3] })
      assert.equal(p2.peer.store.has(j1.id), true)
      assert.equal(p2.peer.store.has(j2.id), true)
      assert.equal(p2.peer.store.has(j3.id), false, 'parent pin overrides self-seal')
    } finally { p2.done() }

    // Peer 3: root (depth 0) signs pin at seq 1 -> overrides both parent (depth 1) and self (depth 2)
    const rootPin = await makeChainPin(root, { room: room.topic, author: jeff.ref, seq: 1, hash: recordHash(j1), allowLegacy: false, revokeSig: leaveOp.sig })
    const p3 = await peerRoom(room)
    try {
      await deliver(p3.core, device, 'hist-res', { pins: [selfPin, parentPin, rootPin], records: [j1, j2, j3] })
      assert.equal(p3.peer.store.has(j1.id), true)
      assert.equal(p3.peer.store.has(j2.id), false, 'root pin overrides parent and self-seal')
      assert.equal(p3.peer.store.has(j3.id), false)
    } finally { p3.done() }
  } finally { done() }
})

test('10. revoked device cannot self-sign a pin to satisfy or override a parent/root revocation', async () => {
  const { room, root, jeff, device, done } = await ownedRoom()
  try {
    const j1 = await makeMessage(jeff, { room: room.topic, text: 'j1', seq: 1, prev: null })
    const j2 = await makeMessage(jeff, { room: room.topic, text: 'j2', seq: 2, prev: recordHash(j1) })

    // Away peer starts BEFORE revocation, receives a pre-emptive self-pin from Jeff claiming seq 2
    const away = await peerRoom(room)
    try {
      const preemptiveSelfPin = await makeChainPin(jeff, { room: room.topic, author: jeff.ref, seq: 2, hash: recordHash(j2), allowLegacy: false })
      await deliver(away.core, device, 'chain-pin', { pins: [preemptiveSelfPin] })

      // Now root revokes Jeff (only j1 was admitted on room, so root pins at seq 1)
      assert.equal(room.receive(j1), 'ok')
      await room.revoke(jeff.ref, 'removed')
      const revokeSig = room.state.get(jeff.ref).revoked.sig
      away.peer.chain = new Chain(room.chain.toJSON())

      // Jeff also tries to sign a self-pin matching revokeSig claiming seq 2
      const postRevokeSelfPin = await makeChainPin(jeff, { room: room.topic, author: jeff.ref, seq: 2, hash: recordHash(j2), allowLegacy: false, revokeSig })
      await deliver(away.core, device, 'chain-pin', { pins: [postRevokeSelfPin] })
      assert.equal(away.peer.msgChains.pinsFor(jeff.ref).some((p) => p.revokeSig === revokeSig), false, 'post-revoke self-pin rejected by #isAuthorizedPinSigner')

      // Without root's pin, away peer MUST fail closed — neither pre-emptive nor post-revoke self-pin may satisfy root's revocation!
      await deliver(away.core, device, 'hist-res', { records: [j1, j2] })
      assert.equal(away.peer.store.has(j1.id), false, 'fails closed: self-pin cannot satisfy root revocation')
      assert.equal(away.peer.store.has(j2.id), false)

      // Once root's pin (seq 1) arrives, j1 is admitted and j2 is rejected
      await deliver(away.core, device, 'hist-res', { pins: room.msgChains.pinsFor(jeff.ref), records: [j1, j2] })
      assert.equal(away.peer.store.has(j1.id), true, 'root pin admits j1')
      assert.equal(away.peer.store.has(j2.id), false, 'root pin rejects j2')
    } finally { away.done() }
  } finally { done() }
})

test('11. lateral admin cannot sign a pin for another branch; trunk precedence beats lower seq from lower ancestor', async () => {
  const { room, root, guy, jeff, jeffAccount, device, done } = await ownedRoom()
  try {
    // Enroll a separate lateral admin branch bobAccount -> bob
    const bobAccount = generate('bip340')
    await room.chain.append(
      await enroll(root, { root: root.ref, key: bobAccount.ref, consent: await consent(bobAccount, root.ref), scope: ['bind', SCOPES.chat, SCOPES.admin, 'delegate'], label: 'bob' }),
      root
    )

    const j1 = await makeMessage(jeff, { room: room.topic, text: 'j1', seq: 1, prev: null })
    const j2 = await makeMessage(jeff, { room: room.topic, text: 'j2', seq: 2, prev: recordHash(j1) })
    const j3 = await makeMessage(jeff, { room: room.topic, text: 'j3', seq: 3, prev: recordHash(j2) })

    // Revoke Jeff directly via chain op (no root pin yet)
    const revOp = await revoke(root, { root: root.ref, key: jeff.ref, reason: 'removed' })
    await room.chain.append(revOp, root)

    // Lateral admins: guy@macbook (owner device with admin scope) and bobAccount (admin branch) try to pin Jeff
    const guyPin = await makeChainPin(guy, { room: room.topic, author: jeff.ref, seq: 2, hash: recordHash(j2), allowLegacy: false, revokeSig: revOp.sig })
    const bobPin = await makeChainPin(bobAccount, { room: room.topic, author: jeff.ref, seq: 2, hash: recordHash(j2), allowLegacy: false, revokeSig: revOp.sig })
    // Child trying to pin parent: jeff tries to pin jeffAccount
    const childPin = await makeChainPin(jeff, { room: room.topic, author: jeffAccount.ref, seq: 0, hash: null, allowLegacy: false })

    const away = await peerRoom(room)
    try {
      await deliver(away.core, device, 'hist-res', { pins: [guyPin, bobPin, childPin], records: [j1, j2] })
      assert.equal(away.peer.msgChains.allPins().length, 0, 'lateral admin pins and child->parent pins are all rejected')
      assert.equal(away.peer.store.has(j1.id), false, 'remains fail-closed without an ancestor/root pin')

      // Trunk precedence: parent (jeffAccount, depth 1) pins at seq 1, while root (depth 0) pins at seq 2.
      // Root is closer to the trunk, so root's pin (seq 2) takes authoritative precedence over parent's pin (seq 1)!
      const parentPinSeq1 = await makeChainPin(jeffAccount, { room: room.topic, author: jeff.ref, seq: 1, hash: recordHash(j1), allowLegacy: false, revokeSig: revOp.sig })
      const rootPinSeq2 = await makeChainPin(root, { room: room.topic, author: jeff.ref, seq: 2, hash: recordHash(j2), allowLegacy: false, revokeSig: revOp.sig })
      await deliver(away.core, device, 'hist-res', { pins: [parentPinSeq1, rootPinSeq2], records: [j1, j2, j3] })
      assert.equal(away.peer.store.has(j1.id), true)
      assert.equal(away.peer.store.has(j2.id), true, 'root (depth 0) overrides parent (depth 1) even with higher seq')
      assert.equal(away.peer.store.has(j3.id), false, 'past root pin rejected')

      // Same depth tie-breaker: a second root pin at seq 1 wins over root pin at seq 2 (lowest seq, fail-closed)
      const away2 = await peerRoom(room)
      try {
        const rootPinSeq1 = await makeChainPin(root, { room: room.topic, author: jeff.ref, seq: 1, hash: recordHash(j1), allowLegacy: false, revokeSig: revOp.sig })
        await deliver(away2.core, device, 'hist-res', { pins: [rootPinSeq2, rootPinSeq1], records: [j1, j2] })
        assert.equal(away2.peer.store.has(j1.id), true)
        assert.equal(away2.peer.store.has(j2.id), false, 'at same depth, lowest seq wins (fail-closed)')
      } finally { away2.done() }
    } finally { away.done() }
  } finally { done() }
})

test('12. compromise revocation pins seq 0 by default (or explicit upToSeq) without using sender timestamps', async () => {
  const { room, jeff, device, done } = await ownedRoom()
  try {
    const j1 = await makeMessage(jeff, { room: room.topic, text: 'j1', seq: 1, prev: null, ts: 1000 })
    const j2 = await makeMessage(jeff, { room: room.topic, text: 'j2', seq: 2, prev: recordHash(j1), ts: 1001 })
    assert.equal(room.receive(j1), 'ok')
    assert.equal(room.receive(j2), 'ok')

    // Default compromise revocation drops all unstored history (seq 0, hash null, allowLegacy false)
    await room.revoke(jeff.ref, 'compromised')
    const compPins = room.msgChains.pinsFor(jeff.ref)
    assert.equal(compPins[0].seq, 0)
    assert.equal(compPins[0].hash, null)
    assert.equal(compPins[0].allowLegacy, false)

    const away = await peerRoom(room)
    try {
      await deliver(away.core, device, 'hist-res', { pins: compPins, records: [j1, j2] })
      assert.equal(away.peer.store.has(j1.id), false, 'compromise pin at seq 0 rejects even ancient-ts records')
      assert.equal(away.peer.store.has(j2.id), false)
    } finally { away.done() }
  } finally { done() }

  // Explicit upToSeq on compromise revocation: trust up to seq 1, reject seq 2 regardless of ts
  const r2 = await ownedRoom()
  try {
    const j1 = await makeMessage(r2.jeff, { room: r2.room.topic, text: 'trusted 1', seq: 1, prev: null, ts: Date.now() + 60_000 })
    const j2 = await makeMessage(r2.jeff, { room: r2.room.topic, text: 'compromised 2', seq: 2, prev: recordHash(j1), ts: 1 })
    assert.equal(r2.room.receive(j1), 'ok')
    assert.equal(r2.room.receive(j2), 'ok')
    await r2.room.revoke(r2.jeff.ref, 'compromised', { upToSeq: 1 })
    const pins = r2.room.msgChains.pinsFor(r2.jeff.ref)
    assert.equal(pins[0].seq, 1)
    assert.equal(pins[0].hash, recordHash(j1))

    const away = await peerRoom(r2.room)
    try {
      await deliver(away.core, r2.device, 'hist-res', { pins, records: [j1, j2] })
      assert.equal(away.peer.store.has(j1.id), true, 'seq 1 admitted even with future ts')
      assert.equal(away.peer.store.has(j2.id), false, 'seq 2 rejected even with ts=1')
    } finally { away.done() }
  } finally { r2.done() }
})

test('13. fail closed on missing pin: revoked key catch-up waits for valid pin; already-stored records stay untouched', async () => {
  const { room, jeff, device, done } = await ownedRoom()
  try {
    const j1 = await makeMessage(jeff, { room: room.topic, text: 'j1', seq: 1, prev: null })
    const j2 = await makeMessage(jeff, { room: room.topic, text: 'j2', seq: 2, prev: recordHash(j1) })
    assert.equal(room.receive(j1), 'ok')
    assert.equal(room.receive(j2), 'ok')

    // Away peer already stored j1 BEFORE Jeff was revoked
    const away = await peerRoom(room)
    try {
      assert.equal(away.peer.receive(j1), 'ok')
      assert.equal(away.peer.store.has(j1.id), true)

      // Owner revokes Jeff (pin at seq 2), Jeff forges backdated j3
      await sleep(5)
      await room.revoke(jeff.ref, 'removed')
      const removedAt = room.state.get(jeff.ref).revoked.ts
      const j3 = await makeMessage(jeff, { room: room.topic, text: 'forged j3', seq: 3, prev: recordHash(j2), ts: removedAt - 50 })

      // Away peer learns Jeff is revoked, but has NOT received the pin yet
      away.peer.chain = new Chain(room.chain.toJSON())
      assert.equal(away.peer.state.isActive(jeff.ref), false)

      // Catch-up without pin: fails closed for new records (j2, j3); already-stored j1 stays untouched!
      await deliver(away.core, device, 'hist-res', { records: [j1, j2, j3] })
      assert.equal(away.peer.store.has(j1.id), true, 'already-stored j1 untouched')
      assert.equal(away.peer.store.has(j2.id), false, 'j2 rejected (missing-pin) until pin arrives')
      assert.equal(away.peer.store.has(j3.id), false, 'forged j3 rejected (missing-pin)')

      // Now the valid pin arrives, followed by catch-up: j2 is admitted, j3 stays rejected!
      await deliver(away.core, device, 'chain-pin', { pins: room.msgChains.pinsFor(jeff.ref) })
      await deliver(away.core, device, 'hist-res', { records: [j1, j2, j3] })
      assert.equal(away.peer.store.has(j1.id), true)
      assert.equal(away.peer.store.has(j2.id), true, 'j2 admitted once valid pin arrives')
      assert.equal(away.peer.store.has(j3.id), false, 'j3 past pin.seq stays rejected')
    } finally { away.done() }
  } finally { done() }
})
