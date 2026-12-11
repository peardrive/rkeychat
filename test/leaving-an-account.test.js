// A device leaves the owner's account, from both sides, and comes back by signing in again.
//
// Guy, 2026-12-10: "lets go ahead and build the way to EXIT an account and then sign back in", and: "by exit i mean
// the device itself can "sign out" or the main/warm key can also kick it out. leaving should work from both sides".
// And his rule of 2026-12-02: "i want nothing to feel trapped or irrevocable in this system".
//
// Both ways end in the same record: the device that holds the account key cuts the owner's person on that device
// and the device's key (Room.removeDevice). A cut by the root is put back by a sign-in (Room.approve, asOwner), with
// no wait and the same keys. Step by step: docs/how-a-device-signs-in.md, "Leaving an account".
//
// Real rKey chains; the two devices talk over a wire made of event emitters (no network, no pearcore).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room, joinRequest, ACCOUNT_GATED } from '../src/room.js'
import { SCOPES, makeControl } from '../src/proto.js'
import { recordUpTo, sendToOne } from '../src/space-tell.js'
import { edKeyPairFromSeed } from 'pearcore/src/utils/crypto.utils.js'

const TOPIC = 'feedcafe'
const soon = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (fn, ms = 2000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await soon(10) } return fn() }

// The MacBook holds the account key and owns the room. The Linux computer has its person "guy", and an agent of its
// own, "kimi". `log` keeps the order of what the MacBook did: what it said and when it changed who may read.
async function account () {
  const root = generate('bip340'); const r = root.ref
  const mac = generate('ed25519'); const guyMac = generate('ed25519')
  const linux = generate('ed25519'); const guyLinux = generate('ed25519'); const kimi = generate('ed25519')
  const chain = await Chain.create(root, { label: 'root' })
  const add = async (o) => chain.append(await enroll(root, { root: r, ...o }), root)
  await add({ key: mac.ref, consent: await consent(mac, r), scope: ['bind', SCOPES.host], label: 'device:macbook' })
  await add({ key: guyMac.ref, consent: await consent(guyMac, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@macbook' })
  const dirs = []; const ends = []; const log = []; const cores = {}
  const make = (name, device, participants, rootSigner) => {
    const dir = mkdtempSync(join(tmpdir(), 'rkc-leave-')); dirs.push(dir)
    const store = new RoomStore(dir)
    store.writeJSON('chain.json', chain.toJSON())
    const emitter = new EventEmitter()
    const space = { isSync: true, topicHash: TOPIC, readWhitelist: [], broadcastWhitelist: [] }
    const core = {
      emitter,
      space: { list: async () => [space], update: async (s, o) => { log.push(`${name}:readers:${o.readWhitelist.length}`); Object.assign(space, o) } },
      messages: {
        send: async (s, content) => {
          log.push(`${name}:${content.type}`)
          // like pearcore: only to the devices on the list of who may read (an empty list: nobody is named yet)
          const reads = (e) => !space.readWhitelist.length || space.readWhitelist.includes(e.key)
          for (const e of ends) if (e.emitter !== emitter && reads(e)) setImmediate(() => e.emitter.emit('SpaceMessage', { message: { topic: TOPIC, publicKey: device.ref.slice(8) }, content }))
        }
      },
      managers: { message: {}, connection: {}, sockets: {} }
    }
    ends.push({ emitter, key: device.ref.slice(8) }); cores[name] = core
    const room = new Room({ core, store, room: { name: 'project', topic: TOPIC, root: r }, device, root: rootSigner, participants })
    room.chain = new Chain(chain.toJSON())
    return room
  }
  const macRoom = make('mac', mac, { guy: { signer: guyMac, role: 'human' } }, root)
  const linuxRoom = make('linux', linux, { guy: { signer: guyLinux, role: 'human' }, kimi: { signer: kimi, role: 'agent' } })
  // what the Linux computer sends when it signs in: its key and every name on it
  const asks = () => joinRequest({ root: r, deviceName: 'zorin', device: linux, participants: { guy: { signer: guyLinux, role: 'human' }, kimi: { signer: kimi, role: 'agent' } }, state: null })
  const humansOnly = (req) => ({ ...req, participants: req.participants.filter((p) => p.role === 'human') })
  return { root: r, mac, linux, guyMac, guyLinux, kimi, macRoom, linuxRoom, asks, humansOnly, log, cores, done: async () => { macRoom.stop(); linuxRoom.stop(); await soon(450); for (const d of dirs) rmSync(d, { recursive: true, force: true }) } }
}

const status = (room, ref) => room.members().find((m) => m.ref === ref)?.status

test('the account\'s device removes a device: its person and its key are cut by the root, and it is listed as removed', async () => {
  const { macRoom, linux, guyLinux, asks, humansOnly, done } = await account()
  try {
    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    assert.deepEqual(macRoom.ownDevices().map((d) => d.name).sort(), ['macbook', 'zorin'])

    const r = await macRoom.removeDevice(linux.ref)
    assert.deepEqual(r, { persons: [guyLinux.ref], agents: [], device: true, stays: [] })
    assert.equal(status(macRoom, guyLinux.ref), 'revoked'); assert.equal(status(macRoom, linux.ref), 'revoked')
    const m = macRoom.members().find((x) => x.ref === guyLinux.ref)
    assert.equal(m.reason, 'removed', 'a plain removal: rKey\'s own word, nothing an older device does not know')
    assert.equal(m.revokedBy, macRoom.chain.root, 'the root made the cut, so the root can undo it')
    assert.deepEqual(macRoom.ownDevices().map((d) => d.name), ['macbook'])
    assert.equal(macRoom.isOwnerKey(guyLinux.ref), false, 'what that device signs for the account counts no more')
    // again changes nothing and fails nothing
    assert.deepEqual(await macRoom.removeDevice(linux.ref), { persons: [], agents: [], device: false, stays: [] })
  } finally { await done() }
})

test('nothing is irrevocable: the removed device signs in again and has the same keys back at once', async () => {
  const { macRoom, linux, guyLinux, asks, humansOnly, done } = await account()
  try {
    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    await macRoom.removeDevice(linux.ref)
    // the same device asks again, as a sign-in does: no wait, no other step
    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    assert.equal(status(macRoom, guyLinux.ref), 'active'); assert.equal(status(macRoom, linux.ref), 'active')
    assert.equal(macRoom.isOwnerKey(guyLinux.ref), true)
    assert.deepEqual(macRoom.ownDevices().map((d) => d.name).sort(), ['macbook', 'zorin'])
    // and out and in once more
    await macRoom.removeDevice(linux.ref)
    assert.equal(status(macRoom, guyLinux.ref), 'revoked')
    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    assert.equal(status(macRoom, guyLinux.ref), 'active')
  } finally { await done() }
})

// Guy, 2026-12-10: "we should consider a sign out as equal to a "key is compromised." ... The act of signing out
// should trigger an instance and total lockdown on that device's messages and agents. The user should be able to say
// "let's keep the agents" and then it instantly unlocks activity from them."
test('a device that leaves takes everything that runs on it out with it: its agents are locked out at once, in the same act', async () => {
  const { macRoom, linux, guyLinux, kimi, asks, done } = await account()
  try {
    await macRoom.approve(await asks(), { asOwner: true }) // the whole device: its person and its agent
    assert.deepEqual(macRoom.othersOn(linux.ref), ['kimi'])
    assert.deepEqual(macRoom.lockedOn(linux.ref), [], 'nobody is locked out while the device is in')
    const r = await macRoom.removeDevice(linux.ref)
    assert.deepEqual(r, { persons: [guyLinux.ref], agents: ['kimi'], device: true, stays: [] })
    for (const k of [guyLinux, kimi, linux]) assert.equal(status(macRoom, k.ref), 'revoked')
    assert.equal(macRoom.members().find((m) => m.ref === kimi.ref).reason, 'removed', 'treated like a device in the wrong hands, written as a removal: it can be undone')
    assert.deepEqual(macRoom.lockedOn(linux.ref), ['kimi']); assert.deepEqual(macRoom.othersOn(linux.ref), [])
    assert.deepEqual(macRoom.ownDevices().map((d) => d.name), ['macbook'])
  } finally { await done() }
})

test('"let\'s keep the agents": they are back at once and the device with them, the owner\'s person on it stays out; locked again, kept again, with no wait', async () => {
  const { macRoom, linux, guyLinux, kimi, asks, done } = await account()
  try {
    await macRoom.approve(await asks(), { asOwner: true })
    await macRoom.removeDevice(linux.ref)

    assert.deepEqual(await macRoom.keepOnDevice(linux.ref), ['kimi'])
    assert.equal(status(macRoom, kimi.ref), 'active'); assert.equal(status(macRoom, linux.ref), 'active', 'the agent needs its computer here')
    assert.equal(status(macRoom, guyLinux.ref), 'revoked', 'the device is not back in the account')
    assert.deepEqual(macRoom.ownDevices().map((d) => d.name), ['macbook'])
    assert.deepEqual(macRoom.lockedOn(linux.ref), []); assert.deepEqual(macRoom.othersOn(linux.ref), ['kimi'])
    assert.deepEqual(await macRoom.keepOnDevice(linux.ref), [], 'said twice: nothing more to do')

    // the other way: removeDevice again takes what is left of that device out
    const again = await macRoom.removeDevice(linux.ref)
    assert.deepEqual(again, { persons: [], agents: ['kimi'], device: true, stays: [] })
    assert.equal(status(macRoom, kimi.ref), 'revoked'); assert.equal(status(macRoom, linux.ref), 'revoked')
    assert.deepEqual(macRoom.lockedOn(linux.ref), ['kimi'])
    assert.deepEqual(await macRoom.keepOnDevice(linux.ref), ['kimi'])
    assert.equal(status(macRoom, kimi.ref), 'active')

    // and the device signs in again, with its agents: everything is where it was
    await macRoom.removeDevice(linux.ref)
    await macRoom.approve(await asks(), { asOwner: true })
    for (const k of [guyLinux, kimi, linux]) assert.equal(status(macRoom, k.ref), 'active')
    assert.deepEqual(macRoom.lockedOn(linux.ref), [])
  } finally { await done() }
})

test('what was locked out with the device comes back with it: a sign-in that carries the device and its person only still unlocks its agents', async () => {
  const { macRoom, linux, guyLinux, kimi, asks, done } = await account()
  try {
    const whole = await asks()
    await macRoom.approve(whole, { asOwner: true })
    await macRoom.removeDevice(linux.ref)
    // the sign-in as it is made by default: the device and its person, no agent in the request (login.js #letIn)
    await macRoom.approve({ ...whole, participants: whole.participants.filter((p) => p.role === 'human') }, { asOwner: true })
    assert.equal(status(macRoom, guyLinux.ref), 'active'); assert.equal(status(macRoom, linux.ref), 'active')
    assert.equal(status(macRoom, kimi.ref), 'revoked', 'the request did not name the agent')
    assert.deepEqual(macRoom.lockedOn(linux.ref), ['kimi'], 'still told as locked with that device, though the device is in again')
    assert.deepEqual(await macRoom.keepOnDevice(linux.ref), ['kimi'], 'the step the sign-in makes after the yes')
    for (const k of [guyLinux, kimi, linux]) assert.equal(status(macRoom, k.ref), 'active')
    assert.deepEqual(macRoom.ownDevices().map((d) => d.name).sort(), ['macbook', 'zorin'])
  } finally { await done() }
})

test('the owner\'s own word at the removal keeps the agents: they stay, and the device with them, here only', async () => {
  const { macRoom, linux, guyLinux, kimi, asks, done } = await account()
  try {
    await macRoom.approve(await asks(), { asOwner: true })
    const r = await macRoom.removeDevice(linux.ref, { agents: false })
    assert.deepEqual(r.stays, ['kimi']); assert.deepEqual(r.agents, []); assert.equal(r.device, false)
    assert.equal(status(macRoom, guyLinux.ref), 'revoked', 'the owner\'s person on it is out of the account')
    assert.equal(status(macRoom, kimi.ref), 'active'); assert.equal(status(macRoom, linux.ref), 'active')
    assert.deepEqual(macRoom.ownDevices().map((d) => d.name), ['macbook'], 'and the computer is not one of the owner\'s devices any more')
    assert.deepEqual(macRoom.lockedOn(linux.ref), []); assert.deepEqual(macRoom.othersOn(linux.ref), ['kimi'])
    // changed their mind: locked out after all
    const all = await macRoom.removeDevice(linux.ref)
    assert.deepEqual(all.agents, ['kimi']); assert.equal(all.device, true)
    assert.deepEqual(macRoom.lockedOn(linux.ref), ['kimi'])
  } finally { await done() }
})

test('the lock takes what went with the device and nothing else: an agent the owner removed by hand before stays out', async () => {
  const { macRoom, linux, kimi, asks, done } = await account()
  try {
    await macRoom.approve(await asks(), { asOwner: true })
    await macRoom.removePerson('kimi') // the owner's own removal of that agent, days before
    assert.deepEqual(macRoom.lockedOn(linux.ref), [])
    const r = await macRoom.removeDevice(linux.ref)
    assert.deepEqual(r.agents, [])
    assert.deepEqual(macRoom.lockedOn(linux.ref), [], 'not part of what the device took with it')
    assert.deepEqual(await macRoom.keepOnDevice(linux.ref), [])
    assert.equal(status(macRoom, kimi.ref), 'revoked')
    // a device that is not the room's holder cannot say it
    await assert.rejects(() => (async () => { const { linuxRoom, linux: l2, done: d2 } = await account(); try { await linuxRoom.keepOnDevice(l2.ref) } finally { await d2() } })(), /holds the account key/)
  } finally { await done() }
})

test('the device that is out reads it in the record: its agents locked, then kept, then locked again', async () => {
  const { macRoom, linuxRoom, linux, kimi, asks, done } = await account()
  try {
    await macRoom.start(); await linuxRoom.start()
    await macRoom.approve(await asks(), { asOwner: true })
    await until(() => linuxRoom.state?.isActive(kimi.ref))
    await macRoom.removeDevice(linux.ref)
    await until(() => linuxRoom.leftAccount())
    assert.deepEqual(await until(() => linuxRoom.lockedOn(linux.ref).length && linuxRoom.lockedOn(linux.ref)), ['kimi'])
    assert.deepEqual(linuxRoom.othersOn(linux.ref), [])

    // the account's word reaches it by the ordinary way: the device is back on the list of who may read
    await macRoom.keepOnDevice(linux.ref)
    assert.deepEqual(await until(() => linuxRoom.othersOn(linux.ref).length && linuxRoom.othersOn(linux.ref)), ['kimi'])
    assert.deepEqual(linuxRoom.lockedOn(linux.ref), [])
    assert.ok(linuxRoom.leftAccount(), 'the device itself is still out of the account')

    await macRoom.removeDevice(linux.ref)
    assert.deepEqual(await until(() => linuxRoom.lockedOn(linux.ref).length && linuxRoom.lockedOn(linux.ref)), ['kimi'])
  } finally { await done() }
})

test('nothing acts sideways: only the device that holds the account key removes, never itself, and never a guest\'s computer', async () => {
  const { root, macRoom, linuxRoom, mac, linux, asks, humansOnly, done } = await account()
  try {
    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    linuxRoom.chain = new Chain(macRoom.chain.toJSON())
    await assert.rejects(() => linuxRoom.removeDevice(mac.ref), /holds the account key/, 'a signed-in device cannot remove another')
    await assert.rejects(() => macRoom.removeDevice(mac.ref), /not removed from its own account/)
    // a guest with a computer of their own
    const dev = generate('ed25519'); const amir = generate('ed25519')
    await macRoom.approve({ device: { ref: dev.ref, name: 'amirs-pc', consent: await consent(dev, root) }, participants: [{ ref: amir.ref, name: 'amir', role: 'human', consent: await consent(amir, root) }] })
    assert.deepEqual(await macRoom.removeDevice(dev.ref), { persons: [], agents: [], device: false, stays: [] })
    assert.equal(status(macRoom, amir.ref), 'active'); assert.equal(status(macRoom, dev.ref), 'active')
    assert.deepEqual(await macRoom.removeDevice(generate('ed25519').ref), { persons: [], agents: [], device: false, stays: [] }, 'a key nobody knows')
    assert.ok(linux.ref)
  } finally { await done() }
})

test('the removed device hears it: the record is said before it is taken off the list of who may read, and it reads there that the root took it out', async () => {
  const { macRoom, linuxRoom, linux, asks, humansOnly, log, done } = await account()
  try {
    await macRoom.start(); await linuxRoom.start()
    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    await until(() => linuxRoom.isOwnerKey(linuxRoom.local.guy.signer.ref))
    assert.equal(linuxRoom.leftAccount(), null)
    assert.equal(macRoom.leftAccount(), null, 'the device that holds the key never reads itself out')

    log.length = 0
    await macRoom.removeDevice(linux.ref)
    await until(() => log.some((l) => l.startsWith('mac:readers:')))
    const said = log.indexOf('mac:chain'); const narrowed = log.findIndex((l) => l.startsWith('mac:readers:'))
    assert.ok(said >= 0 && narrowed > said, `the record goes out first, then the list of readers is cut (${log.join(' ')})`)
    assert.equal(log[narrowed], 'mac:readers:1', 'only the MacBook reads from now on')
    const out = await until(() => linuxRoom.leftAccount())
    assert.ok(out?.at > 0)

    // signed in again: the newer record says it is in
    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    assert.equal(await until(() => linuxRoom.leftAccount() === null), true)
  } finally { await done() }
})

test('a device that left by its own cut is not read as "taken out of the account"', async () => {
  const { macRoom, linuxRoom, asks, humansOnly, done } = await account()
  try {
    await macRoom.start(); await linuxRoom.start()
    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    await until(() => linuxRoom.isOwnerKey(linuxRoom.local.guy.signer.ref))
    await linuxRoom.leave('guy')
    await until(() => macRoom.members().find((m) => m.name === 'guy' && m.device === 'zorin')?.status === 'revoked')
    assert.equal(linuxRoom.leftAccount(), null)
  } finally { await done() }
})

test('the sign-out note: only the owner\'s own keys may write it, and a device signs out only itself', async () => {
  const { macRoom, mac, linux, guyLinux, guyMac, asks, humansOnly, root, done } = await account()
  try {
    assert.ok(ACCOUNT_GATED.includes('device-out'))
    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    const note = await makeControl(guyLinux, { room: TOPIC, action: 'device-out', out: { device: linux.ref, id: 'ab'.repeat(8) } })
    assert.deepEqual(note.out, { device: linux.ref, id: 'ab'.repeat(8) }, 'the device and the number of this sign-out are in what is signed')
    // the wish to keep its agents travels in the same signed note (the two-device proof of 2026-12-10 found it dropped here)
    const wish = await makeControl(guyLinux, { room: TOPIC, action: 'device-out', out: { device: linux.ref, id: 'ef'.repeat(8), keep: true } })
    assert.deepEqual(wish.out, { device: linux.ref, id: 'ef'.repeat(8), keep: true })
    assert.equal((await makeControl(guyLinux, { room: TOPIC, action: 'device-out', out: { device: linux.ref, id: 'ef'.repeat(8), keep: 'yes' } })).out.keep, undefined, 'only a plain yes counts')
    assert.equal(macRoom.receive(note), 'ok')
    assert.equal(macRoom.personOn(guyLinux.ref, linux.ref), true, 'the owner\'s person on that very device')
    assert.equal(macRoom.personOn(guyLinux.ref, mac.ref), false, 'a device cannot sign another one out')
    assert.equal(macRoom.personOn(guyMac.ref, linux.ref), false)

    // an admin member who is not the owner: the note is not admitted at all
    const dev = generate('ed25519'); const amir = generate('ed25519')
    await macRoom.approve({ device: { ref: dev.ref, name: 'amirs-pc', consent: await consent(dev, root) }, participants: [{ ref: amir.ref, name: 'amir', role: 'human', consent: await consent(amir, root) }] })
    const forged = await makeControl(amir, { room: TOPIC, action: 'device-out', out: { device: linux.ref, id: 'cd'.repeat(8) } })
    assert.notEqual(macRoom.receive(forged), 'ok')
    assert.equal(macRoom.personOn(amir.ref, dev.ref), false)

    // once the device is out, its person is nobody's person on a device: a note that comes again does nothing
    await macRoom.removeDevice(linux.ref)
    assert.equal(macRoom.personOn(guyLinux.ref, linux.ref), false)
  } finally { await done() }
})

// ---------- a device taken out while it was off is told when it comes back (src/space-tell.js) ----------

test('what is told to a device that is out: the record up to the statement that took it out, and nothing after', () => {
  const e = (t, key) => ({ op: { t, key } })
  const entries = [e('root', 'r'), e('enroll', 'dev'), e('enroll', 'guy'), e('revoke', 'guy'), e('revoke', 'dev'), e('enroll', 'amir'), e('revoke', 'amir')]
  assert.equal(recordUpTo(entries, ['dev', 'guy']).length, 5, 'up to the cut of the device, not the later one of somebody else')
  assert.equal(recordUpTo(entries, ['guy']).length, 4)
  assert.deepEqual(recordUpTo(entries, ['nobody']), [], 'a key that was never cut: nothing to tell')
  assert.deepEqual(recordUpTo([], ['dev']), [])
  // let back in and taken out again: the last cut is the one that counts
  const again = [...entries, e('enroll', 'dev'), e('revoke', 'dev'), e('enroll', 'late')]
  assert.equal(recordUpTo(again, ['dev']).length, 9)
})

// The MacBook's pearcore, as far as the telling uses it: the connections it holds, its keys, and a write to one
// connection. What is written to the Linux computer's connection arrives there as a message of the project.
async function wire (macCore, mac, linux, linuxEmitter) {
  const hexOf = (ref) => ref.slice(8)
  const { publicKey, secretKey } = await edKeyPairFromSeed(new Uint8Array(32).fill(7))
  const toLinux = { remotePublicKey: Buffer.from(hexOf(linux.ref), 'hex'), destroyed: false }
  const toSomebody = { remotePublicKey: Buffer.from('ab'.repeat(32), 'hex'), destroyed: false }
  const dead = { remotePublicKey: Buffer.from(hexOf(linux.ref), 'hex'), destroyed: true }
  const written = []
  macCore.managers.connection = { swarmInstance: { connections: new Set([toSomebody, dead, toLinux]) }, sessionManager: { getCredentials: () => ({ publicKey: Buffer.from(publicKey).toString('hex'), secretKey: Buffer.from(secretKey).toString('hex') }) } }
  macCore.managers.message = {
    sendMessageToSocket: async (message, socket) => {
      written.push({ socket, message })
      if (socket === toLinux) setImmediate(() => linuxEmitter.emit('SpaceMessage', { message: { topic: TOPIC, publicKey: hexOf(mac.ref) }, content: message.payload }))
    }
  }
  return { written, toLinux, toSomebody, dead, says: (emitter) => emitter.emit('SpaceHashList', { topics: [TOPIC], message: { publicKey: hexOf(linux.ref) } }) }
}

test('a device taken out while it was off: when it comes back and says it holds the project, it is told, on its own connection only', async () => {
  const { macRoom, linuxRoom, linux, root, asks, humansOnly, cores, done } = await account()
  try {
    await macRoom.start()
    const w = await wire(cores.mac, macRoom.device, linux, cores.linux.emitter)
    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    linuxRoom.chain = new Chain(macRoom.chain.toJSON()) // what it held when it was switched off: it is in

    // in the account: saying what it holds brings no telling
    w.says(cores.mac.emitter); await soon(60)
    assert.equal(w.written.length, 0, 'a device of the account is told nothing')

    // taken out while off (its project is not listening), and the record goes on after that
    await macRoom.removeDevice(linux.ref)
    const upTo = macRoom.chain.entries.length
    const dev = generate('ed25519'); const amir = generate('ed25519')
    await macRoom.approve({ device: { ref: dev.ref, name: 'amirs-pc', consent: await consent(dev, root) }, participants: [{ ref: amir.ref, name: 'amir', role: 'human', consent: await consent(amir, root) }] })
    assert.ok(macRoom.chain.entries.length > upTo)

    // it starts again, still listing the project, and says so
    await linuxRoom.start()
    assert.equal(linuxRoom.leftAccount(), null, 'it has not heard')
    w.says(cores.mac.emitter)
    const out = await until(() => linuxRoom.leftAccount())
    assert.ok(out?.at > 0, 'it reads in the record that the root took it out')
    assert.equal(linuxRoom.chain.entries.length, upTo, 'and was given nothing that was written after')
    assert.deepEqual([...new Set(w.written.map((x) => x.socket))], [w.toLinux], 'written to its live connection, to no other device and not to a closed one')

    // said again a moment later: not told twice for the same removal
    const n = w.written.length
    w.says(cores.mac.emitter); await soon(60)
    assert.equal(w.written.length, n)

    // let back in and taken out again at once (nothing waits): told again at once
    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    await macRoom.removeDevice(linux.ref)
    w.says(cores.mac.emitter)
    await until(() => w.written.length > n)
    assert.ok(w.written.length > n, 'a new removal is told without waiting for the half minute')
  } finally { await done() }
})

test('the telling: a device that was never in the project is told nothing, and with no connection nothing is marked as told', async () => {
  const { macRoom, linux, asks, humansOnly, cores, done } = await account()
  try {
    await macRoom.start()
    const w = await wire(cores.mac, macRoom.device, linux, cores.linux.emitter)
    // a stranger says it holds the project
    cores.mac.emitter.emit('SpaceHashList', { topics: [TOPIC], message: { publicKey: 'cd'.repeat(32) } }); await soon(60)
    assert.equal(w.written.length, 0)

    await macRoom.approve(humansOnly(await asks()), { asOwner: true })
    await macRoom.removeDevice(linux.ref)
    // no live connection to it: nothing goes out, and the next time it is there it is still told
    w.toLinux.destroyed = true
    w.says(cores.mac.emitter); await soon(60)
    assert.equal(w.written.length, 0)
    assert.equal(await sendToOne(cores.mac, { topicHash: TOPIC }, { any: 1 }, linux.ref.slice(8)), 0)
    w.toLinux.destroyed = false
    w.says(cores.mac.emitter)
    await until(() => w.written.length > 0)
    assert.equal(w.written.length, 1)
  } finally { await done() }
})
