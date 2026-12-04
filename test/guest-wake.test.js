// Guy, 2026-12-04: a person let in by an invitation "can wake, but can't act without my approval OR if i give the
// user approval to use and wake the agent ... the gateway should halt or stop the waking unless i give them access".
// A guest's message does not wake the project's agents until the owner signs an 'allow' note naming them; the
// owner's own keys always may; and only the owner's keys can write that note.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room } from '../src/room.js'
import { SCOPES } from '../src/proto.js'

async function room () {
  const root = generate('bip340'); const r = root.ref
  const mac = generate('ed25519'); const guy = generate('ed25519'); const pear = generate('ed25519')
  const jeff = generate('ed25519'); const jeffLaptop = generate('ed25519'); const amir = generate('ed25519')
  const chain = await Chain.create(root, { label: 'root' })
  const add = async (o) => chain.append(await enroll(root, { root: r, ...o }), root)
  await add({ key: mac.ref, consent: await consent(mac, r), scope: ['bind', SCOPES.host], label: 'device:mac' })
  await add({ key: guy.ref, consent: await consent(guy, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@mac' })
  await add({ key: pear.ref, consent: await consent(pear, r), scope: ['bind', SCOPES.chat, SCOPES.agent], label: 'pear@mac' })
  // a guest: their own account, enrolled by the owner, which enrolls its own session key
  await add({ key: jeff.ref, consent: await consent(jeff, r), scope: ['bind', SCOPES.chat, SCOPES.admin, 'delegate'], label: 'jeff' })
  await chain.append(await enroll(jeff, { root: r, key: jeffLaptop.ref, consent: await consent(jeffLaptop, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'jeff@laptop' }), root)
  // a guest whose device had no account of its own (an older version, or a fresh install before 2026-12-04): a key
  // straight under the owner's root, like the owner's own devices, with another name
  await add({ key: amir.ref, consent: await consent(amir, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'amir@laptop' })
  const dir = mkdtempSync(join(tmpdir(), 'rkc-guest-'))
  const store = new RoomStore(dir)
  store.writeJSON('chain.json', chain.toJSON())
  const core = { emitter: new EventEmitter(), space: { list: async () => [] }, messages: { send: async () => {} }, managers: { message: {}, connection: {}, sockets: {} } }
  const mk = (participants) => { const rm = new Room({ core, store, room: { name: 'memo', topic: 'feedcafe', root: r }, device: mac, participants }); rm.chain = new Chain(chain.toJSON()); return rm }
  const owner = mk({ guy: { signer: guy, role: 'human' }, pear: { signer: pear, role: 'agent' } })
  owner.rootSigner = root
  const guestDir = mkdtempSync(join(tmpdir(), 'rkc-guest2-'))
  const gstore = new RoomStore(guestDir); gstore.writeJSON('chain.json', chain.toJSON())
  const guest = new Room({ core: { ...core, emitter: new EventEmitter() }, store: gstore, room: { name: 'memo', topic: 'feedcafe', root: r }, device: generate('ed25519'), participants: { jeff: { signer: jeffLaptop, role: 'human' } } })
  guest.chain = new Chain(chain.toJSON())
  return { owner, guest, keys: { guy, amir }, done: () => { owner.stop(); guest.stop(); rmSync(dir, { recursive: true, force: true }); rmSync(guestDir, { recursive: true, force: true }) } }
}

test("a guest's message does not wake the agent until the owner allows them; the owner's always does", async () => {
  const { owner, guest, done } = await room()
  try {
    const said = guest.store.get((await guest.post('jeff', '@pear what is in the folder?')).id)
    assert.equal(owner.receive(said), 'ok', 'the guest may talk in the room')
    assert.deepEqual(owner.triggersFor('pear').map((t) => t.id), [], 'and the agent is not woken by it')
    assert.equal(owner.isGuest('jeff'), true)
    assert.equal(owner.isGuest('guy'), false)

    await owner.setAllow('guy', 'jeff', { wake: true })
    assert.deepEqual(owner.triggersFor('pear').map((t) => t.id), [said.id], 'once allowed, the same message wakes it')

    await owner.setAllow('guy', 'jeff', { wake: false })
    assert.deepEqual(owner.triggersFor('pear').map((t) => t.id), [], 'and taken back, it does not')

    const mine = await owner.post('guy', '@pear go ahead')
    assert.ok(owner.triggersFor('pear').some((t) => t.id === mine.id), "the owner's own message always wakes it")
  } finally { done() }
})

test('only the owner can let someone use the agents: an allow note signed by a guest is refused everywhere', async () => {
  const { owner, guest, done } = await room()
  try {
    await assert.rejects(guest.setAllow('jeff', 'jeff', { wake: true }), /rejected/)
  } finally { done() }
})

test("a guest straight under the owner's root (no account of their own) is still a guest: not the owner's key, no wake", async () => {
  const { owner, keys, done } = await room()
  try {
    assert.equal(owner.ownerName(), 'guy', 'the owner is the first person the room enrolled')
    assert.equal(owner.isOwnerKey(keys.guy.ref), true)
    assert.equal(owner.isOwnerKey(keys.amir.ref), false, 'before 2026-12-04 this was true: such a guest could answer the agents\' asks')
    assert.equal(owner.isGuest('amir'), true)
  } finally { done() }
})
