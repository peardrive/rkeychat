// A removed key must not write NEW records by backdating them (Guy approved fix #1, 2026-12-17).
// Chat records are signed one by one; their ts is written by the sender, and nothing links a record to the member
// list it was written under. Admission used trustedAt(author, ts), so a key removed since could sign a brand-new
// record stamped just before its removal and be let in. Now a record that arrives live (a peer's 'rec', receive(),
// this device's own write) needs an author that is active now; history (a catch-up batch, hist-res) still uses
// trustedAt, so what a removed key wrote while it was in is kept.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll, reinstate, revoke } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room } from '../src/room.js'
import { SCOPES, envelope, makeMessage, makeReaction, makeRedaction, makeControl, makeChainPin } from '../src/proto.js'

const dirs = []
process.on('exit', () => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// The owner (root, macbook, guy@macbook, phone guy@phone), jeff a member with his own account, and pear an agent.
async function ownedRoom () {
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
  const dir = mkdtempSync(join(tmpdir(), 'rkc-live-')); dirs.push(dir)
  const store = new RoomStore(dir)
  store.writeJSON('chain.json', chain.toJSON())
  const core = { emitter: new EventEmitter(), space: { list: async () => [] }, messages: { send: async () => {} }, managers: { message: {}, connection: {}, sockets: {} } }
  const room = new Room({ core, store, room: { name: 'space', topic: 'feedcafe', root: r }, device, root, participants: { guy: { signer: guy, role: 'human' }, pear: { signer: pear, role: 'agent' } } })
  room.chain = new Chain(chain.toJSON())
  await room.start()
  return { room, core, root, guy, phone, jeff, jeffAccount, pear, device, done: () => room.stop() }
}

const from = (key) => ({ topic: 'feedcafe', publicKey: key.ref.slice(8) })
async function deliver (core, key, type, body) {
  core.emitter.emit('SpaceMessage', { message: from(key), content: envelope(type, body) })
  await sleep(20)
}
const texts = (room) => room.store.ordered.filter((r) => r.kind === 'msg').map((r) => r.text)

test('(a) a removed key signing a fresh record stamped before its removal is refused live', async () => {
  const { room, core, jeff, device, done } = await ownedRoom()
  try {
    const target = room.store.get((await room.post('guy', 'hello all')).id)
    await sleep(5)
    await room.revoke(jeff.ref, 'removed')
    const removedAt = room.state.get(jeff.ref).revoked.ts
    assert.equal(room.state.isActive(jeff.ref), false)

    // brand-new records, stamped just before the removal
    const msg = await makeMessage(jeff, { room: room.topic, text: 'backdated after removal', ts: removedAt - 1 })
    const react = await makeReaction(jeff, { room: room.topic, target: target.id, emoji: 'x', ts: removedAt - 1 })
    const redact = await makeRedaction(jeff, { room: room.topic, target: target.id, ts: removedAt - 1 })
    const propose = await makeControl(jeff, { room: room.topic, action: 'propose', what: 'delete', ts: removedAt - 1 })
    // the old rule would have taken them: the key was trusted at that ts
    for (const rec of [msg, react, redact, propose]) assert.equal(room.trust.trustedAt(rec.author, rec.ts), true)

    assert.equal(room.receive(msg), 'not-active', 'receive() is a live path')
    await deliver(core, device, 'rec', { rec: msg })
    for (const rec of [react, redact, propose]) await deliver(core, device, 'rec', { rec })
    for (const rec of [msg, react, redact, propose]) assert.equal(room.store.has(rec.id), false, rec.kind + ' refused live')
    assert.deepEqual(texts(room), ['hello all'])

    // stamped in the future: refused just the same
    const future = await makeMessage(jeff, { room: room.topic, text: 'future', ts: Date.now() + 60_000 })
    assert.equal(room.receive(future), 'not-active')
  } finally { done() }
})

test('(a2) a removed owner device cannot use a backdated ts for an account-gated control, live', async () => {
  const { room, phone, done } = await ownedRoom()
  try {
    await sleep(5)
    await room.revoke(phone.ref, 'removed')
    const removedAt = room.state.get(phone.ref).revoked.ts
    const p = await makeControl(phone, { room: room.topic, action: 'propose', what: 'delete', ts: removedAt - 1 })
    assert.equal(room.receive(p), 'not-active')
    assert.equal(room.store.has(p.id), false)
  } finally { done() }
})

test("(b) the removed key's genuine earlier records still arrive and stay through history sync; stored ones are never dropped", async () => {
  const { room, core, jeff, device, done } = await ownedRoom()
  try {
    const genuine = await makeMessage(jeff, { room: room.topic, text: 'jeff while he was in' })
    const kept = await makeMessage(jeff, { room: room.topic, text: 'jeff, stored before removal' })
    assert.equal(room.receive(genuine), 'ok')
    assert.equal(room.receive(kept), 'ok')
    // a second device that never saw "genuine"
    const dir2 = mkdtempSync(join(tmpdir(), 'rkc-live-')); dirs.push(dir2)
    const core2 = { emitter: new EventEmitter(), space: { list: async () => [] }, messages: { send: async () => {} }, managers: { message: {}, connection: {}, sockets: {} } }
    const away = new Room({ core: core2, store: new RoomStore(dir2), room: { name: 'space', topic: 'feedcafe', root: room.cfg.root }, device, participants: {} })
    away.chain = new Chain(room.chain.toJSON())
    await away.start()
    try {
      await sleep(5)
      await room.revoke(jeff.ref, 'removed')
      away.chain = new Chain(room.chain.toJSON())
      assert.equal(away.state.isActive(jeff.ref), false)
      assert.equal(room.store.has(kept.id), true, 'stored before the removal: still there after it')
      assert.ok(texts(room).includes('jeff, stored before removal'))

      // the away device catches up from a peer: without a pin it fails closed; with the revocation pin, genuine history is admitted
      await deliver(core2, device, 'hist-res', { records: [genuine, kept] })
      assert.equal(away.store.has(genuine.id), false, 'fails closed until revocation pin arrives')
      await deliver(core2, device, 'hist-res', { pins: room.msgChains.allPins(), records: [genuine, kept] })
      assert.equal(away.store.has(genuine.id), true, 'genuine pre-removal record admitted via history once pin arrives')
      assert.equal(away.store.has(kept.id), true)

      // a record the removed key stamps after its removal is refused even in history
      const after = await makeMessage(jeff, { room: room.topic, text: 'after removal, honest ts' })
      await deliver(core2, device, 'hist-res', { records: [after] })
      assert.equal(away.store.has(after.id), false)
    } finally { away.stop() }
  } finally { done() }
})

test('(c) active keys still write live: a member, an agent, the owner from another device', async () => {
  const { room, core, jeff, pear, phone, device, done } = await ownedRoom()
  try {
    const j = await makeMessage(jeff, { room: room.topic, text: 'jeff is in' })
    await deliver(core, device, 'rec', { rec: j })
    assert.equal(room.store.has(j.id), true)
    const a = await makeMessage(pear, { room: room.topic, text: 'agent here' })
    assert.equal(room.receive(a), 'ok')
    const p = await makeControl(phone, { room: room.topic, action: 'propose', what: 'delete' })
    assert.equal(room.receive(p), 'ok', 'an active owner device still passes the account-gated check')
    await room.post('guy', 'local write')
    await room.post('pear', 'local agent write')
    assert.deepEqual(texts(room), ['jeff is in', 'agent here', 'local write', 'local agent write'])
  } finally { done() }
})

test('(d) a compromised key: refused live, and its history from since stays untrusted', async () => {
  const { room, core, jeff, device, done } = await ownedRoom()
  try {
    const early = await makeMessage(jeff, { room: room.topic, text: 'before the compromise' })
    await sleep(5)
    const since = Date.now()
    await sleep(5)
    const late = await makeMessage(jeff, { room: room.topic, text: 'after the compromise began' })
    const revOp = await revoke(room.rootSigner, { root: room.chain.root, key: jeff.ref, reason: 'compromised', since })
    await room.chain.append(revOp, room.rootSigner)
    assert.equal(room.state.status(jeff.ref), 'compromised')

    const fresh = await makeMessage(jeff, { room: room.topic, text: 'fresh, stamped early', ts: early.ts })
    assert.equal(room.receive(fresh), 'not-active')
    await deliver(core, device, 'rec', { rec: early })
    assert.equal(room.store.has(early.id), false, 'even a genuine-looking early record is not taken live from a compromised key')

    // Compromise cutoff pin explicitly pins trusted pre-compromise history; late record is rejected.
    const compPin = await makeChainPin(room.rootSigner, {
      room: room.topic, author: jeff.ref, seq: 0, hash: null, allowLegacy: true, legacyIds: [early.id], revokeSig: revOp.sig, ts: revOp.ts
    })
    await deliver(core, device, 'hist-res', { pins: [compPin], records: [early, late] })
    assert.equal(room.store.has(early.id), true, 'history explicitly pinned before compromise is kept')
    assert.equal(room.store.has(late.id), false, 'unpinned history after compromise is refused')
  } finally { done() }
})

test('let back in: a reinstated key writes live again; what it signed while it was out stays out of history', async () => {
  const { room, core, jeff, device, done } = await ownedRoom()
  try {
    await sleep(5)
    await room.revoke(jeff.ref, 'removed')
    await sleep(5)
    const during = await makeMessage(jeff, { room: room.topic, text: 'while out' })
    await sleep(5)
    const after = room.state.get(jeff.ref).revoked.sig
    await room.chain.append(await reinstate(room.rootSigner, { root: room.chain.root, key: jeff.ref, after }), room.rootSigner)
    assert.equal(room.state.isActive(jeff.ref), true)
    const back = await makeMessage(jeff, { room: room.topic, text: 'back again' })
    assert.equal(room.receive(back), 'ok')
    await deliver(core, device, 'hist-res', { records: [during] })
    assert.equal(room.store.has(during.id), false, 'signed during the gap: untrusted')
  } finally { done() }
})

