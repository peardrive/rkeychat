// Moving an account to a new key (docs/moving-the-account-key.md).
//
// Guy, 2026-12-11: "kicking out the MacBook key as a part of this account, having my phone become the new root key
// for the account, and then signing back in with my MacBook", and: the move only adds.
//
// Here: the pieces every device has to agree on (src/account-move.js) and the way a device whose config lost its
// keys starts again (src/config.js). The whole move, on devices that talk to each other, is the practice proof
// (five daemons on a network of their own): what it showed is in the doc, under "What the practice proof showed".
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll, revoke } from 'rkey'
import { makeTakeover, verifyTakeover, readBefore, chainFileOf, keyCode, MovedState, makeLeftBehind, verifyLeftBehind, leftBehindOf } from '../src/account-move.js'
import { saveConfig, loadConfig, newConfig, unusableConfig, startAsNewDevice } from '../src/config.js'
import { findPath } from 'pearcore/src/utils/keptPath.utils.js'
import { SCOPES } from '../src/proto.js'

const ROOM = 'ab'.repeat(32); const SPACE = 'cd'.repeat(32); const OLD_SPACE = 'ef'.repeat(32)

// An account as it stands on the day of the loss: the key on the MacBook, the phone and its agent signed in by it.
// Then the move: a new list under a key the phone holds, that names the MacBook's keys as left behind.
async function moved () {
  const oldRoot = generate('bip340'); const r = oldRoot.ref
  const mac = generate('ed25519'); const guyMac = generate('ed25519')
  const phone = generate('ed25519'); const guyPhone = generate('ed25519'); const nova = generate('ed25519')
  const friend = generate('ed25519')
  const old = await Chain.create(oldRoot, { label: 'root', ts: 1000 })
  const add = async (chain, root, o, ts) => chain.append(await enroll(root, { root: root.ref, ...o }), root, { ts })
  await add(old, oldRoot, { key: mac.ref, consent: await consent(mac, r), scope: ['bind', SCOPES.host], label: 'device:macbook' }, 1100)
  await add(old, oldRoot, { key: guyMac.ref, consent: await consent(guyMac, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@macbook' }, 1200)
  await add(old, oldRoot, { key: phone.ref, consent: await consent(phone, r), scope: ['bind', SCOPES.host], label: 'device:phone' }, 1300)
  await add(old, oldRoot, { key: guyPhone.ref, consent: await consent(guyPhone, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@phone' }, 1400)
  await add(old, oldRoot, { key: nova.ref, consent: await consent(nova, r), scope: [SCOPES.chat], label: 'nova@phone' }, 1500)
  await add(old, oldRoot, { key: friend.ref, consent: await consent(friend, r), scope: [SCOPES.chat], label: 'bob@bobbook' }, 1600)

  const newRoot = generate('bip340'); const n = newRoot.ref
  const AT = 5000
  const statement = await makeTakeover(newRoot, { room: ROOM, from: { root: r, seq: old.seq, head: old.head }, space: SPACE, retire: [r, mac.ref, guyMac.ref], ts: AT })
  const now = await Chain.create(newRoot, { label: 'root', ts: AT })
  await add(now, newRoot, { key: phone.ref, consent: await consent(phone, n), scope: ['bind', SCOPES.host], label: 'device:phone' }, AT + 1)
  await add(now, newRoot, { key: guyPhone.ref, consent: await consent(guyPhone, n), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@phone' }, AT + 2)
  const trust = () => new MovedState(now.state, [{ state: old.state, at: AT, retired: new Set(statement.retire) }])
  return { oldRoot, newRoot, old, now, statement, mac, guyMac, phone, guyPhone, nova, friend, AT, trust, add }
}

test('the takeover statement: signed by the new key, and nothing in it can be changed afterwards', async () => {
  const { statement, newRoot, oldRoot, mac } = await moved()
  assert.equal(verifyTakeover(statement), true)
  assert.equal(statement.to, newRoot.ref); assert.equal(statement.from.root, oldRoot.ref)
  assert.deepEqual(statement.retire, [...statement.retire].sort(), 'the same list of keys gives the same statement on every device')
  // every field is under the signature
  assert.equal(verifyTakeover({ ...statement, space: 'ff'.repeat(32) }), false, 'another space')
  assert.equal(verifyTakeover({ ...statement, room: 'ff'.repeat(32) }), false, 'another project')
  assert.equal(verifyTakeover({ ...statement, retire: statement.retire.filter((x) => x !== mac.ref) }), false, 'a key taken off the list of those left behind')
  assert.equal(verifyTakeover({ ...statement, from: { ...statement.from, seq: statement.from.seq - 1 } }), false, 'an earlier point of the old list')
  assert.equal(verifyTakeover({ ...statement, ts: statement.ts + 1 }), false, 'another time')
  // the old key cannot sign a takeover in the new key's name, and a list never takes over from itself
  const forged = await makeTakeover(oldRoot, { room: statement.room, from: statement.from, space: statement.space, retire: [], ts: 1 })
  assert.equal(verifyTakeover({ ...forged, to: newRoot.ref }), false)
  assert.equal(verifyTakeover(await makeTakeover(oldRoot, { room: ROOM, from: statement.from, space: SPACE })), false)
  for (const bad of [null, {}, 'x', { ...statement, v: 1 }, { ...statement, kind: 'other' }, { ...statement, sig: 7 }, { ...statement, retire: ['not a key'] }]) assert.equal(verifyTakeover(bad), false)
})

test('a list a project moved from is read only with its statement, and only for the key that took over', async () => {
  const { statement, oldRoot, newRoot } = await moved()
  const row = { root: oldRoot.ref, space: OLD_SPACE, statement, sharelink: 'pearcore://old-space', extra: 'dropped' }
  assert.deepEqual(readBefore(row, newRoot.ref), { root: oldRoot.ref, space: OLD_SPACE, statement, sharelink: 'pearcore://old-space' })
  assert.throws(() => readBefore(row, generate('bip340').ref), /does not hold/, 'a statement for another new key')
  assert.throws(() => readBefore({ ...row, root: generate('bip340').ref }, newRoot.ref), /does not hold/, 'a statement about another old list')
  assert.throws(() => readBefore({ ...row, statement: { ...statement, sig: '00'.repeat(64) } }, newRoot.ref), /does not hold/)
  assert.throws(() => readBefore({ root: oldRoot.ref, statement }, newRoot.ref), /not a list/)
})

test('the old list is never written over: it stays in chain.json, the new one gets a file of its own', async () => {
  const { oldRoot, newRoot, statement } = await moved()
  const before = { name: 'atlas', topic: ROOM, root: oldRoot.ref }
  assert.equal(chainFileOf(before, oldRoot.ref), 'chain.json')
  const after = { ...before, root: newRoot.ref, space: SPACE, before: [{ root: oldRoot.ref, space: OLD_SPACE, statement }] }
  assert.equal(chainFileOf(after, oldRoot.ref), 'chain.json')
  const mine = chainFileOf(after, newRoot.ref)
  assert.match(mine, /^chain-[0-9a-f]{16}\.json$/); assert.notEqual(mine, 'chain.json')
  // a second move: the first new list keeps its file, the second gets another
  const third = generate('bip340').ref
  const twice = { ...after, root: third, before: [...after.before, { root: newRoot.ref }] }
  assert.equal(chainFileOf(twice, oldRoot.ref), 'chain.json'); assert.equal(chainFileOf(twice, newRoot.ref), mine)
  assert.notEqual(chainFileOf(twice, third), mine)
})

test('the code two people compare: six digits from the whole key, the same everywhere, another for another key', () => {
  const a = generate('bip340').ref; const b = generate('bip340').ref
  assert.match(keyCode(a), /^\d{6}$/); assert.equal(keyCode(a), keyCode(a)); assert.notEqual(keyCode(a), keyCode(b))
})

test('whom a device trusts after the move: the new list, the ones that have not followed yet, never the keys left behind', async () => {
  const { trust, AT, oldRoot, newRoot, mac, guyMac, phone, guyPhone, nova, friend } = await moved()
  const t = trust()
  assert.equal(t.root, newRoot.ref)
  // on the new list: the new list decides
  assert.equal(t.isActive(phone.ref), true); assert.equal(t.can(guyPhone.ref, SCOPES.admin), true); assert.equal(t.status(guyPhone.ref), 'active')
  // only on the old list and not left behind: still heard, as they were (the agent, the other person)
  assert.equal(t.isActive(nova.ref), true); assert.equal(t.can(nova.ref, SCOPES.chat), true); assert.equal(t.can(nova.ref, SCOPES.admin), false)
  assert.equal(t.isActive(friend.ref), true); assert.equal(t.retired(friend.ref), false)
  // left behind: the lost device, its person, the old account key
  for (const ref of [mac.ref, guyMac.ref]) {
    assert.equal(t.retired(ref), true); assert.equal(t.isActive(ref), false); assert.equal(t.can(ref, SCOPES.chat), false); assert.equal(t.status(ref), 'retired')
  }
  assert.equal(t.isActive(oldRoot.ref), false)
  // a key nobody knows
  const stranger = generate('ed25519').ref
  assert.equal(t.get(stranger), undefined); assert.equal(t.isActive(stranger), false); assert.equal(t.status(stranger), 'unknown'); assert.deepEqual(t.scopeOf(stranger), [])
  // what the lost device signed BEFORE the takeover stays good (the history is one line); nothing after it is
  assert.equal(t.trustedAt(guyMac.ref, AT - 1), true, 'said before the move: still theirs')
  assert.equal(t.trustedAt(guyMac.ref, AT + 1), false, 'the old key turning up after the move is not taken in')
  assert.equal(t.trustedAt(guyPhone.ref, AT - 1), true); assert.equal(t.trustedAt(guyPhone.ref, AT + 10), true)
  assert.equal(t.trustedAt(nova.ref, AT + 10), true, 'a member that has not followed is heard after the move too')
})

test('the list of members after the move: each key once, with where it stands', async () => {
  const { trust, mac, guyMac, phone, guyPhone, nova, friend } = await moved()
  const by = new Map(trust().members().map((m) => [m.ref, m]))
  assert.equal(by.get(phone.ref).status, 'active'); assert.equal(by.get(phone.ref).waiting, undefined)
  assert.equal(by.get(guyPhone.ref).status, 'active')
  assert.equal(by.get(nova.ref).waiting, true); assert.equal(by.get(friend.ref).waiting, true)
  assert.equal(by.get(mac.ref).status, 'retired'); assert.equal(by.get(guyMac.ref).retired, true)
  assert.equal(trust().members().filter((m) => m.ref === phone.ref).length, 1, 'a key on both lists is listed once, as the new list has it')
})

test('a member the new key removes is out, whatever the old list says; one it adds was never on the old list', async () => {
  const { trust, now, newRoot, add, guyPhone, nova, AT } = await moved()
  // nova follows: the new key enrols it
  await add(now, newRoot, { key: nova.ref, consent: await consent(nova, newRoot.ref), scope: [SCOPES.chat], label: 'nova@phone' }, AT + 5)
  assert.equal(trust().isActive(nova.ref), true); assert.equal(trust().members().find((m) => m.ref === nova.ref).waiting, undefined)
  // and removes it: the old list still has it active, the new list's word is the one that counts
  await now.append(await revoke(newRoot, { root: newRoot.ref, key: nova.ref, reason: 'removed' }), newRoot, { ts: AT + 6 })
  assert.equal(trust().isActive(nova.ref), false); assert.equal(trust().can(nova.ref, SCOPES.chat), false)
  // a device that never was in the account
  const tablet = generate('ed25519')
  await add(now, newRoot, { key: tablet.ref, consent: await consent(tablet, newRoot.ref), scope: ['bind', SCOPES.host], label: 'device:tablet' }, AT + 7)
  assert.equal(trust().isActive(tablet.ref), true)
  assert.equal(trust().isActive(guyPhone.ref), true)
})

// ---- a device whose config lost its keys ----
const inFolder = (fn) => () => {
  const was = process.env.RKEYCHAT_DATA
  const dir = mkdtempSync(join(tmpdir(), 'rkc-account-move-'))
  process.env.RKEYCHAT_DATA = dir
  try { fn(dir) } finally { process.env.RKEYCHAT_DATA = was; rmSync(dir, { recursive: true, force: true }) }
}
// what was in the MacBook's config.json after 2026-12-11 10:03: a made-up name, no keys, no projects
const LOST = () => ({ deviceName: 'a-test-device', root: null, rooms: [], participants: { alice: { role: 'human' } }, signedInAt: 1765447380000 })
const blind = (dir, obj) => writeFileSync(join(dir, 'config.json'), JSON.stringify(obj, null, 2)) // the accident, not the app

test('a config with no keys in it is told apart from a device that is set up', () => {
  assert.equal(unusableConfig(LOST()), true)
  assert.equal(unusableConfig(newConfig({ name: 'studio' })), false)
  assert.equal(unusableConfig(null), false, 'no config at all is a first run, not this')
})

test('starting again as a new device: the records and the old database stay, the database is moved aside', inFolder((dir) => {
  blind(dir, LOST())
  mkdirSync(join(dir, 'pearcore')); writeFileSync(join(dir, 'pearcore', 'db'), 'the old database')
  for (const r of ['aaaa', 'bbbb']) { mkdirSync(join(dir, 'rooms', r), { recursive: true }); writeFileSync(join(dir, 'rooms', r, 'log.jsonl'), '{"kind":"msg"}\n') }
  mkdirSync(join(dir, 'rooms', 'empty'))
  const { cfg, aside, records } = startAsNewDevice({ name: 'macbook', port: 4455 })
  assert.equal(records, 2, 'the projects whose records are here')
  assert.equal(existsSync(join(dir, 'pearcore')), false)
  assert.equal(readFileSync(join(aside, 'db'), 'utf8'), 'the old database', 'moved aside whole, not deleted')
  assert.match(aside, /pearcore-before-\d{4}-\d\d-\d\dT/)
  assert.equal(readFileSync(join(dir, 'rooms', 'aaaa', 'log.jsonl'), 'utf8'), '{"kind":"msg"}\n')
  const now = loadConfig()
  assert.deepEqual(now, cfg); assert.equal(unusableConfig(now), false); assert.equal(now.deviceName, 'macbook')
  assert.equal(now.before.records, 2); assert.ok(now.before.at > 0)
  // kept by the data folder's name: where the folder is today is not written down (src/kept-path.js)
  assert.match(now.before.aside, /^@data\/pearcore-before-\d{4}-/); assert.equal(findPath(now.before.aside, { data: dir }), aside)
  // the config that was there is kept too
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'config-kept', 'previous.json'), 'utf8')), LOST())
  // and it happens once
  assert.throws(() => startAsNewDevice({ name: 'again' }), /already set up/)
}))

test('it refuses when a config with this device\'s keys was kept: that one is put back instead', inFolder((dir) => {
  const real = newConfig({ name: 'macbook' })
  saveConfig(real)
  real.rooms.push({ name: 'Lab', topic: 't1' }); saveConfig(real) // the first is now in config-kept
  blind(dir, LOST())
  mkdirSync(join(dir, 'pearcore'))
  assert.throws(() => startAsNewDevice({ name: 'macbook' }), /was kept/)
  assert.equal(existsSync(join(dir, 'pearcore')), true, 'nothing was moved')
  assert.deepEqual(loadConfig(), LOST(), 'nothing was written')
  assert.equal(readdirSync(dir).some((n) => n.startsWith('pearcore-before-')), false)
}))

test('it refuses on a device that is set up, and on a folder with no config', inFolder((dir) => {
  assert.throws(() => startAsNewDevice({ name: 'x' }), /already set up/)
  saveConfig(newConfig({ name: 'studio' }))
  assert.throws(() => startAsNewDevice({ name: 'x' }), /already set up/)
  assert.equal(loadConfig().deviceName, 'studio')
}))

// ---------- the key the account moved away from turns up (in a real Room) ----------
//
// The room is the phone's, after the move: the new list in its own file, the old one kept beside it. Messages are
// put on its wire by hand, as pearcore would hand them over: `topic` is the space they came in on.
async function movedRoom ({ owner = false } = {}) {
  const { EventEmitter } = await import('node:events')
  const { RoomStore } = await import('../src/store.js')
  const { Room } = await import('../src/room.js')
  const { envelope } = await import('../src/proto.js')
  const m = await moved()
  m.r = m.oldRoot.ref; m.n = m.newRoot.ref
  const dir = mkdtempSync(join(tmpdir(), 'rkc-oldkey-'))
  const store = new RoomStore(dir)
  const rcfg = { name: 'project', topic: ROOM, root: m.n, space: SPACE, before: [{ root: m.r, space: ROOM, statement: { ...m.statement } }] }
  store.writeJSON('chain.json', m.old.toJSON())
  store.writeJSON(chainFileOf(rcfg, m.n), m.now.toJSON())
  const emitter = new EventEmitter()
  const spaces = [ROOM, SPACE].map((topicHash) => ({ isSync: true, topicHash, readWhitelist: [], broadcastWhitelist: [] }))
  const core = { emitter, space: { list: async () => spaces, update: async () => {} }, messages: { send: async () => {} }, managers: { message: {}, connection: {}, sockets: {} } }
  const sent = []
  core.messages.send = async (space, env) => { sent.push(env) }
  const room = new Room({ core, store, room: rcfg, device: m.phone, root: owner ? m.newRoot : null, participants: { guy: { signer: m.guyPhone, role: 'human' } } })
  m.sent = sent
  const alarms = []
  room.on('old-key', (row) => alarms.push(row))
  await room.start()
  const put = (topic, device, type, body) => emitter.emit('SpaceMessage', { message: { topic, publicKey: device.ref.split(':')[1] }, content: envelope(type, body) })
  return { ...m, room, store, dir, alarms, put, done: async () => { room.stop(); await new Promise((resolve) => setTimeout(resolve, 450)); rmSync(dir, { recursive: true, force: true }) } }
}
const kept = (store) => store.readJSON('old-key.json', [])
const tick = () => new Promise((resolve) => setTimeout(resolve, 30))

test('the lost device speaks on the old space after the move: said once, kept, and nothing of it is taken in', async () => {
  const { room, store, mac, guyMac, alarms, put, done } = await movedRoom()
  try {
    const before = store.ordered.length
    const rec = { v: 1, kind: 'msg', id: 'f'.repeat(32), ts: Date.now(), author: guyMac.ref, text: 'it is me, on the MacBook' }
    put(ROOM, mac, 'rec', { rec }); await tick()
    assert.equal(alarms.length, 1, 'the alarm is raised')
    assert.equal(alarms[0].device, mac.ref)
    assert.equal(kept(store).length, 1, 'and kept on disk')
    assert.equal(store.ordered.length, before, 'the message is not stored')
    put(ROOM, mac, 'presence', { participants: [] }); put(ROOM, mac, 'hist-req', {}); await tick()
    assert.equal(alarms.length, 1, 'said once, however often it speaks')
    assert.equal(kept(store).length, 1)
    assert.equal(room.presence.size, 0, 'it is not counted as present')
  } finally { await done() }
})

test('the old key signs a change to the old member list after the move: said, kept, never merged', async () => {
  const { room, store, old, oldRoot, r, mac, statement, alarms, put, done } = await movedRoom()
  try {
    const thief = generate('ed25519')
    const after = new Chain(old.toJSON())
    await after.append(await enroll(oldRoot, { root: r, key: thief.ref, consent: await consent(thief, r), scope: ['bind', SCOPES.host], label: 'device:somebody' }), oldRoot, { ts: 9000 })
    put(ROOM, mac, 'chain', { entries: after.toJSON() }); await tick()
    assert.equal(alarms.length, 1, 'the alarm is raised')
    assert.equal(alarms[0].root, r)
    assert.equal(alarms[0].seq, statement.from.seq + 1, 'it names the first entry after the takeover')
    assert.equal(store.readJSON('chain.json', []).length, old.entries.length, 'the old list on disk is not a single entry longer')
    assert.equal(room.trust.isActive(thief.ref), false, 'and the key it added is nobody here')
    assert.equal(room.trust.status(thief.ref), 'unknown')
    put(ROOM, mac, 'chain', { entries: after.toJSON() }); await tick()
    assert.equal(alarms.length, 1, 'said once')
    // a device that restarts still knows it was said
    assert.equal(kept(store)[0].id, `${r}:${statement.from.seq + 1}`)
  } finally { await done() }
})

test('a member that has not followed yet is still heard on the old space, and raises nothing', async () => {
  const { room, store, friend, alarms, put, done } = await movedRoom()
  try {
    put(ROOM, friend, 'presence', { participants: [] }); await tick()
    assert.equal(alarms.length, 0)
    assert.equal(kept(store).length, 0)
    assert.equal(room.trust.status(friend.ref), 'active')
  } finally { await done() }
})

// ---------- an agent that never followed the move, put out by the owner (Guy, 2026-12-15) ----------
//
// "I should never not have control over removing an agent. Like, I'm just kicking their key out." The phone said
// "nobody called kimi-zorin in this room" for agents that were here only on the list from before the move: the
// remove looked in the new list alone. The owner now leaves such a key behind by a statement of its own.

test('leave behind: signed by the key of now, for this project; the newest statement about a key holds', async () => {
  const root = generate('bip340'); const other = generate('bip340'); const k = generate('ed25519').ref
  const out = await makeLeftBehind(root, { room: ROOM, keys: [k], on: true, ts: 10 })
  assert.equal(verifyLeftBehind(out, { room: ROOM, root: root.ref }), true)
  assert.equal(verifyLeftBehind(out, { room: ROOM, root: other.ref }), false, 'only the account key of now says it')
  assert.equal(verifyLeftBehind(out, { room: 'cd'.repeat(32), root: root.ref }), false, 'and only for its own project')
  assert.equal(verifyLeftBehind({ ...out, on: false }, { room: ROOM, root: root.ref }), false, 'nothing in it can be changed')
  const forged = await makeLeftBehind(other, { room: ROOM, keys: [k], on: true, ts: 11 })
  assert.equal(leftBehindOf([forged], { room: ROOM, root: root.ref }).size, 0)
  const undo = await makeLeftBehind(root, { room: ROOM, keys: [k], on: false, ts: 20 })
  assert.equal(leftBehindOf([out], { room: ROOM, root: root.ref }).get(k).ts, 10)
  assert.equal(leftBehindOf([undo, out], { room: ROOM, root: root.ref }).has(k), false, 'the undo is newer')
})

test('a member left behind after the move: out from then on, and what it said before still its own', async () => {
  const { now, old, statement, AT, newRoot, nova } = await moved()
  const st = await makeLeftBehind(newRoot, { room: ROOM, keys: [nova.ref], ts: AT + 100 })
  const t = new MovedState(now.state, [{ state: old.state, at: AT, retired: new Set(statement.retire) }], leftBehindOf([st], { room: ROOM, root: newRoot.ref }))
  assert.equal(t.isActive(nova.ref), false); assert.equal(t.can(nova.ref, SCOPES.chat), false); assert.equal(t.status(nova.ref), 'revoked')
  assert.equal(t.trustedAt(nova.ref, AT + 50), true, 'a message from after the move and before the remove stays')
  assert.equal(t.trustedAt(nova.ref, AT + 101), false)
  const m = t.members().find((x) => x.ref === nova.ref)
  assert.equal(m.status, 'revoked'); assert.equal(m.left, true); assert.equal(m.revokedBy, newRoot.ref); assert.equal(m.waiting, undefined)
})

test('the owner dismisses an agent that never followed the move, and Undo brings it back as it was', async () => {
  const { room, store, nova, sent, done } = await movedRoom({ owner: true })
  try {
    assert.equal(room.participantsList().find((p) => p.name === 'nova').status, 'active', 'it shows as here')
    const out = await room.removePerson('nova')
    assert.deepEqual(out.revoked, [nova.ref])
    assert.equal(room.trust.isActive(nova.ref), false)
    assert.equal(room.participantsList().find((p) => p.name === 'nova').status, 'revoked')
    assert.equal(room.gone().find((g) => g.name === 'nova')?.how, 'removed', 'listed with the ones the owner removed')
    assert.equal(store.readJSON('left-behind.json', []).length, 1, 'kept on disk')
    assert.ok(sent.some((e) => e.type === 'left-behind' || e.t === 'left-behind' || JSON.stringify(e).includes('left-behind')), 'and sent to the other devices')
    await assert.rejects(() => room.removePerson('nova'), /nobody called nova/, 'a second remove finds nobody')
    await room.addBack('nova')
    assert.equal(room.trust.isActive(nova.ref), true, 'back, waiting to follow as before')
    assert.equal(room.participantsList().find((p) => p.name === 'nova').status, 'active')
  } finally { await done() }
})

test('another device takes in the owner\'s statement; one signed by anybody else changes nothing', async () => {
  const { room, store, newRoot, nova, friend, phone, put, done } = await movedRoom()
  try {
    const bad = await makeLeftBehind(generate('bip340'), { room: ROOM, keys: [friend.ref] })
    put(SPACE, phone, 'left-behind', { statements: [bad] }); await tick()
    assert.equal(room.trust.isActive(friend.ref), true)
    assert.equal(store.readJSON('left-behind.json', []).length, 0)
    const good = await makeLeftBehind(newRoot, { room: ROOM, keys: [nova.ref] })
    put(SPACE, phone, 'left-behind', { statements: [good] }); await tick()
    assert.equal(room.trust.isActive(nova.ref), false)
    put(SPACE, phone, 'left-behind', { statements: [good] }); await tick()
    assert.equal(store.readJSON('left-behind.json', []).length, 1, 'kept once')
  } finally { await done() }
})
