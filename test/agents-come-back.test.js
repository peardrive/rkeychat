// A computer of the account signs its own agents in, and the account can undo it (pieces 1 to 3 of "Getting an agent
// back, and adding one in two or three steps", docs/ROADMAP.md).
//
// Guy, 2026-12-12: "lets let the warm keys sign them in if they are part of the project (which they should be by
// default), with root able to ban or override", "agents come back automatically, but notifies with an undo button",
// and: "I agree the devices own key is the signer. Otherwise the chain of approvals becomes harder to easily check."
//
// Real rKey chains; the two devices talk over a wire made of event emitters (no network, no pearcore). The MacBook
// holds the account's key here; the Linux computer ("zorin") was signed in the way every device has been until now,
// with a key that carries the project and nothing more, and has an agent of its own, "kimi", with its own account.
//
// Run as `npm test`, or `node --import ./test/setup.mjs --test test/agents-come-back.test.js`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room, DEVICE_WIDE } from '../src/room.js'
import { SCOPES, makeMessage, envelope } from '../src/proto.js'
import { deviceChildRefusal, signsAgents } from '../src/device-signs.js'
import { agentKeyFacts, findAgentFolders, roomsOfAgent, standingOf, isAgentHome } from '../src/agents-back.js'
import { addParticipant, agentSession } from '../src/config.js'

const TOPIC = 'feedcafe'
const soon = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await soon(10) } return fn() }

async function account ({ wide = false } = {}) {
  const root = generate('bip340'); const r = root.ref
  const mac = generate('ed25519'); const guyMac = generate('ed25519')
  const linux = generate('ed25519'); const guyLinux = generate('ed25519')
  const kimiAccount = generate('ed25519'); const kimi = generate('ed25519')
  const chain = await Chain.create(root, { label: 'root' })
  const add = async (o) => chain.append(await enroll(root, { root: r, ...o }), root)
  await add({ key: mac.ref, consent: await consent(mac, r), scope: ['bind', SCOPES.host], label: 'device:macbook' })
  await add({ key: guyMac.ref, consent: await consent(guyMac, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@macbook' })
  // the computer as a sign-in has always left it: its key carries the project, nothing more
  await add({ key: linux.ref, consent: await consent(linux, r), scope: wide ? DEVICE_WIDE : ['bind', SCOPES.host], label: 'device:zorin' })
  await add({ key: guyLinux.ref, consent: await consent(guyLinux, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@zorin' })
  const dirs = []; const ends = []; const off = new Set(); const stalled = new Set()
  const make = (name, device, participants, rootSigner) => {
    const dir = mkdtempSync(join(tmpdir(), 'rkc-agents-back-')); dirs.push(dir)
    const store = new RoomStore(dir)
    store.writeJSON('chain.json', chain.toJSON())
    const emitter = new EventEmitter()
    const space = { isSync: true, topicHash: TOPIC, readWhitelist: [], broadcastWhitelist: [] }
    const core = {
      emitter,
      space: { list: async () => [space], update: async (s, o) => { Object.assign(space, o) } },
      messages: {
        send: async (s, content) => {
          if (stalled.has(name)) return new Promise(() => {}) // a peer that stopped reading: the send never ends
          const reads = (e) => !space.readWhitelist.length || space.readWhitelist.includes(e.key)
          for (const e of ends) if (e.emitter !== emitter && reads(e)) setImmediate(() => e.emitter.emit('SpaceMessage', { message: { topic: TOPIC, publicKey: device.ref.slice(8) }, content }))
        }
      },
      managers: { message: {}, connection: {}, sockets: {} }
    }
    ends.push({ emitter, key: device.ref.slice(8) })
    const room = new Room({ core, store, room: { name: 'house manager', topic: TOPIC, root: r }, device, root: rootSigner, participants, signers: rootSigner ? (ref) => !off.has(ref) : null })
    room.chain = new Chain(chain.toJSON())
    room.on('error', (err) => { throw err })
    return room
  }
  const macRoom = make('mac', mac, { guy: { signer: guyMac, role: 'human' } }, root)
  const linuxRoom = make('linux', linux, { guy: { signer: guyLinux, role: 'human' }, kimi: { signer: kimi, role: 'agent', account: kimiAccount } })
  for (const room of [macRoom, linuxRoom]) await room.start()
  const status = (room, ref) => room.members().find((m) => m.ref === ref)?.status ?? null
  return {
    root, r, mac, linux, guyLinux, kimi, kimiAccount, macRoom, linuxRoom, status, off, stalled,
    done: async () => { macRoom.stop(); linuxRoom.stop(); await soon(450); for (const d of dirs) rmSync(d, { recursive: true, force: true }) }
  }
}

test('a computer signed in the old way is given the right to sign its agents in, once, by the account\'s yes and its own', async () => {
  const a = await account()
  try {
    assert.equal(a.linuxRoom.canSignAgents(), false, 'its key carries the project and nothing more')
    assert.equal(await a.linuxRoom.signAgentIn('kimi'), 'waiting', 'it asks, and waits for the account')
    assert.ok(await until(() => a.linuxRoom.canSignAgents()), 'the account gave it the right, and it heard')
    const d = a.macRoom.members().find((m) => m.ref === a.linux.ref)
    assert.equal(d.status, 'active'); assert.ok(signsAgents(d.scope))
    assert.ok(!d.scope.includes(SCOPES.admin), 'never what a person has')
    assert.equal(a.status(a.macRoom, a.guyLinux.ref), 'active', 'its person was never touched')
    // the two statements, written together: the account's "out" and the computer let in again, wider
    const ops = a.macRoom.chain.entries.slice(-2).map((e) => e.op)
    assert.deepEqual(ops.map((o) => [o.t, o.key]), [['revoke', a.linux.ref], ['enroll', a.linux.ref]])
    // the computer is never a row of the project, and never writes in it
    assert.ok(!a.linuxRoom.participantsList().some((p) => p.name.startsWith('device:')))
    assert.ok(!a.macRoom.participantsList().some((p) => p.name.startsWith('device:')))
  } finally { await a.done() }
})

test('the computer signs its agent in under its own key, and every device honours it at once; the account is told, with an Undo', async () => {
  const a = await account({ wide: true })
  try {
    const st = await a.linuxRoom.signAgentIn('kimi')
    assert.ok(['back', 'signing'].includes(st), st)
    assert.equal(a.status(a.linuxRoom, a.kimi.ref), 'active', 'honoured on the computer itself before the account has seen it')
    assert.ok(await until(() => a.macRoom.chain.state.isActive(a.kimi.ref)), 'written into the record by the account\'s device')
    const acct = a.macRoom.members().find((m) => m.ref === a.kimiAccount.ref)
    assert.equal(acct.parent, a.linux.ref, 'the record says which computer let it in: the agent hangs under that computer\'s key')
    assert.equal(acct.name, 'kimi')
    const n = a.macRoom.agentNotices()
    assert.equal(n.length, 1)
    assert.deepEqual({ agent: n[0].agent, by: n[0].by, state: n[0].state, seen: n[0].seen, project: n[0].project }, { agent: 'kimi', by: 'zorin', state: 'in', seen: false, project: 'house manager' })
    assert.equal(await a.linuxRoom.signAgentIn('kimi'), 'back', 'said again: it is in, nothing more to do')
    // and it may speak
    const rec = await makeMessage(a.kimi, { room: TOPIC, text: 'back' })
    assert.equal(a.macRoom.receive(rec), 'ok', 'and it may speak')
  } finally { await a.done() }
})

test('a send that never ends holds up no sign-in: the next agent is not kept waiting behind it', async () => {
  // 2026-12-12: the MacBook signed some of its agents in, then a send to the phone (put away, its connection still
  // open) never ended, and every agent after it stayed "waiting" although the phone had said yes
  const a = await account({ wide: true })
  try {
    a.stalled.add('linux')
    const timeout = new Promise((resolve) => setTimeout(() => resolve('still waiting on the network'), 1000))
    const st = await Promise.race([a.linuxRoom.signAgentIn('kimi'), timeout])
    assert.ok(['back', 'signing'].includes(st), st)
    assert.equal(a.status(a.linuxRoom, a.kimi.ref), 'active', 'in on the computer itself, whatever the network does')
    assert.equal(await Promise.race([a.linuxRoom.takeAgentOut('kimi'), timeout]), true, 'its own Undo does not wait either')
  } finally { await a.done() }
})

test('the account\'s Undo bans it: the computer cannot sign it in again until the account allows it', async () => {
  const a = await account({ wide: true })
  try {
    await a.linuxRoom.signAgentIn('kimi')
    await until(() => a.macRoom.chain.state.isActive(a.kimi.ref))
    const [n] = a.macRoom.agentNotices()
    await a.macRoom.agentNoticeAct(n.ref, 'undo')
    assert.equal(a.status(a.macRoom, a.kimi.ref), 'orphaned', 'its account is out, and it with it')
    assert.equal(a.macRoom.agentNotices()[0].state, 'out')
    assert.ok(await until(() => a.status(a.linuxRoom, a.kimi.ref) !== 'active'), 'the computer heard')
    assert.equal(await a.linuxRoom.signAgentIn('kimi'), 'barred')
    assert.equal(await a.linuxRoom.signAgentIn('kimi', { again: true }), 'barred', 'not even when asked to bring it back')
    await a.macRoom.agentNoticeAct(n.ref, 'allow')
    assert.equal(a.status(a.macRoom, a.kimi.ref), 'active', 'allowed: back at once, as it was')
    assert.ok(await until(async () => (await a.linuxRoom.signAgentIn('kimi')) === 'back'))
  } finally { await a.done() }
})

test('the computer\'s own Undo, and Bring it back: no statement is played twice', async () => {
  const a = await account({ wide: true })
  try {
    await a.linuxRoom.signAgentIn('kimi')
    await until(() => a.macRoom.chain.state.isActive(a.kimi.ref))
    assert.equal(await a.linuxRoom.takeAgentOut('kimi'), true)
    assert.equal(a.status(a.linuxRoom, a.kimi.ref), 'orphaned')
    assert.ok(await until(() => !a.macRoom.chain.state.isActive(a.kimi.ref)))
    assert.deepEqual(a.macRoom.agentNotices(), [], 'nothing for the account to undo: its computer took it out')
    assert.equal(await a.linuxRoom.signAgentIn('kimi'), 'out', 'out, by its computer\'s own word, until that is undone')
    assert.equal(await a.linuxRoom.signAgentIn('kimi', { again: true }), 'back')
    assert.ok(await until(() => a.macRoom.chain.state.isActive(a.kimi.ref)))
    // the record comes back to the computer with both statements in it; the old "out" is not played again
    await until(() => a.linuxRoom.chain.entries.length === a.macRoom.chain.entries.length)
    await soon(100)
    assert.equal(a.status(a.linuxRoom, a.kimi.ref), 'active')
    assert.equal(a.linuxRoom.pending.length, 0, 'what the record holds is no longer pending')
    // a stale copy of the "out", arriving again, is refused
    const out = a.macRoom.chain.entries.map((e) => e.op).find((o) => o.t === 'revoke' && o.key === a.kimiAccount.ref)
    a.linuxRoom.core.emitter.emit('SpaceMessage', { message: { topic: TOPIC, publicKey: a.mac.ref.slice(8) }, content: envelope('op', { op: out }) })
    await soon(50)
    assert.equal(a.status(a.linuxRoom, a.kimi.ref), 'active')
  } finally { await a.done() }
})

test('the switch: a computer switched off has its agents taken out, what it signs is banned on sight, and on again lets them back', async () => {
  const a = await account({ wide: true })
  try {
    await a.linuxRoom.signAgentIn('kimi')
    await until(() => a.macRoom.chain.state.isActive(a.kimi.ref))
    a.off.add(a.linux.ref)
    assert.equal(await a.macRoom.signerTurned(a.linux.ref), 1)
    assert.equal(a.status(a.macRoom, a.kimi.ref), 'orphaned')
    a.off.delete(a.linux.ref)
    assert.equal(await a.macRoom.signerTurned(a.linux.ref), 1)
    assert.equal(a.status(a.macRoom, a.kimi.ref), 'active', 'on again: back as it was')

    // an agent signed in while the computer is switched off: written, and banned at once
    const other = generate('ed25519'); const otherAcct = generate('ed25519')
    a.linuxRoom.local.hermes = { signer: other, role: 'agent', account: otherAcct }
    a.off.add(a.linux.ref)
    await a.linuxRoom.signAgentIn('hermes')
    assert.ok(await until(() => a.macRoom.members().find((m) => m.ref === otherAcct.ref)?.reason === 'banned'))
    assert.ok(await until(async () => (await a.linuxRoom.signAgentIn('hermes')) === 'barred'))
  } finally { await a.done() }
})

test('what a computer may not sign is honoured nowhere: another device, a person\'s name, more than an agent needs', async () => {
  const a = await account({ wide: true })
  try {
    const s = a.macRoom.state
    const r = a.r
    const k = generate('ed25519')
    const by = (o) => enroll(a.linux, { root: r, key: k.ref, consent: o.consent, scope: o.scope, label: o.label })
    const c = await consent(k, r)
    assert.match(deviceChildRefusal(await by({ consent: c, scope: ['bind', SCOPES.host], label: 'device:evil' }), s), /another device/)
    assert.match(deviceChildRefusal(await by({ consent: c, scope: ['bind', SCOPES.chat, SCOPES.agent], label: 'guy' }), s), /person/)
    assert.match(deviceChildRefusal(await by({ consent: c, scope: ['bind', SCOPES.host, SCOPES.chat], label: 'kimi' }), s), /nothing more/)
    assert.equal(deviceChildRefusal(await by({ consent: c, scope: ['bind', SCOPES.chat, SCOPES.agent, 'delegate'], label: 'kimi' }), s), null)
    // sent as a sign-in: the account's device does not write it
    const op = await by({ consent: c, scope: ['bind', SCOPES.chat, SCOPES.agent], label: 'guy' })
    a.macRoom.core.emitter.emit('SpaceMessage', { message: { topic: TOPIC, publicKey: a.linux.ref.slice(8) }, content: envelope('op', { op, ops: [op] }) })
    await soon(80)
    assert.equal(a.macRoom.state.get(k.ref), undefined)
  } finally { await a.done() }
})

test('a device\'s key never writes in a conversation', async () => {
  const a = await account({ wide: true })
  try {
    const rec = await makeMessage(a.linux, { room: TOPIC, text: 'hello' })
    assert.notEqual(a.macRoom.receive(rec), 'ok')
    assert.equal(a.macRoom.trust.can(a.linux.ref, SCOPES.chat), true, 'it carries the right, to give it')
  } finally { await a.done() }
})

// ---------- finding the agents in their folders (src/agents-back.js) ----------

test('an agent\'s folder is found, and its file says which projects it was in, nothing secret', () => {
  const base = mkdtempSync(join(tmpdir(), 'rkc-agents-find-'))
  try {
    const folder = join(base, 'Podcasts', 'House Manager'); mkdirSync(folder, { recursive: true })
    const keyFile = join(folder, '.rkeychat', 'agent.json')
    const cfg = { participants: {} }
    const p = addParticipant(cfg, 'house-manager', { role: 'agent', bridge: { kind: 'claude', dir: folder }, keyFile })
    agentSession(cfg.participants['house-manager'], `${TOPIC}/conv1`, 'session-1')
    // folders it never looks in
    mkdirSync(join(base, 'node_modules', 'x', '.rkeychat'), { recursive: true }); writeFileSync(join(base, 'node_modules', 'x', '.rkeychat', 'agent.json'), '{}')
    mkdirSync(join(base, '.hidden', 'y', '.rkeychat'), { recursive: true }); writeFileSync(join(base, '.hidden', 'y', '.rkeychat', 'agent.json'), '{}')
    assert.deepEqual(findAgentFolders([base]), [folder])
    assert.deepEqual(findAgentFolders([base], { depth: 1 }), [], 'three folders down, no further than asked')
    const facts = agentKeyFacts(keyFile)
    assert.equal(facts.name, 'house-manager'); assert.equal(facts.ref, p.ref); assert.ok(facts.account)
    assert.deepEqual(facts.topics, [TOPIC]); assert.equal(facts.talked, true)
    assert.ok(!JSON.stringify(facts).includes('secret'), 'no secret half')
    const rooms = [{ topic: TOPIC, folder: null, knows: () => false }, { topic: 'other', folder: null, knows: () => false }, { topic: 'third', folder, knows: () => false }]
    assert.deepEqual(roomsOfAgent(facts, folder, rooms), [TOPIC, 'third'])
    assert.equal(isAgentHome(join(base, 'agents', 'kimi'), 'kimi'), true)
    assert.equal(isAgentHome(folder, 'house-manager'), false)
  } finally { rmSync(base, { recursive: true, force: true }) }
})

test('one word for an agent across its projects', () => {
  assert.equal(standingOf([]), 'unmatched')
  assert.equal(standingOf(['back', 'waiting']), 'waiting')
  assert.equal(standingOf(['back', 'signing']), 'signing')
  assert.equal(standingOf(['back', 'barred']), 'back')
  assert.equal(standingOf(['out']), 'out')
  assert.equal(standingOf(['barred', 'barred']), 'barred')
})
