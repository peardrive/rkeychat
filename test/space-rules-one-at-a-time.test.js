// Who may read a project's space is changed by one change at a time (src/room.js, #syncWhitelist).
//
// Found 2026-12-11, in the practice proof of the account move: a device that followed the move never got the new
// space. The device that made the space was told "message has invalid space signature" for ever, and its own
// database held every reader of that space twice.
//
// The cause: pearcore writes a space's rules in steps: the signed row, then each list emptied, then each list
// filled. The room asked for the same change twice in the same moment (the approval of the device changed the
// member list, which asks for it; the follow asked for it again). Both emptied the lists, then both filled them.
// The signature was made for each reader once; the lists held each twice; no device accepts that space again.
//
// The pearcore here is a stand-in that writes in the same steps, with a pause between them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room, joinRequest } from '../src/room.js'
import { SCOPES } from '../src/proto.js'

const TOPIC = 'feedcafe'
const pause = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))

// A space kept the way the database keeps it: a row (with what the signature was made for) and a list of rows.
function steppedCore () {
  const row = { signedFor: [] }; let readers = []; let running = 0; let together = 0; let updates = 0
  const space = { isSync: true, topicHash: TOPIC, get readWhitelist () { return [...readers] }, get broadcastWhitelist () { return [...readers] } }
  return {
    emitter: new EventEmitter(),
    space: {
      list: async () => [space],
      update: async (s, o) => {
        updates++; running++; together = Math.max(together, running)
        row.signedFor = [...o.readWhitelist]; await pause()
        readers = []; await pause()
        readers.push(...o.readWhitelist); await pause()
        running--
      }
    },
    messages: { send: async () => {} },
    managers: { message: {}, connection: {}, sockets: {} },
    look: () => ({ signedFor: [...row.signedFor].sort(), readers: [...readers].sort(), together, updates })
  }
}

async function ownerRoom () {
  const root = generate('bip340'); const r = root.ref
  const mac = generate('ed25519'); const guyMac = generate('ed25519')
  const chain = await Chain.create(root, { label: 'root' })
  const add = async (o) => chain.append(await enroll(root, { root: r, ...o }), root)
  await add({ key: mac.ref, consent: await consent(mac, r), scope: ['bind', SCOPES.host], label: 'device:macbook' })
  await add({ key: guyMac.ref, consent: await consent(guyMac, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@macbook' })
  const dir = mkdtempSync(join(tmpdir(), 'rkc-rules-'))
  const store = new RoomStore(dir)
  store.writeJSON('chain.json', chain.toJSON())
  const core = steppedCore()
  const room = new Room({ core, store, room: { name: 'project', topic: TOPIC, root: r }, device: mac, root, participants: { guy: { signer: guyMac, role: 'human' } } })
  const asks = (name) => {
    const device = generate('ed25519'); const person = generate('ed25519')
    return { device, req: joinRequest({ root: r, deviceName: name, device, participants: { guy: { signer: person, role: 'human' } }, state: null }) }
  }
  return { room, core, mac, asks, done: async () => { room.stop(); await pause(450); rmSync(dir, { recursive: true, force: true }) } }
}

test('the stand-in does what pearcore does: two changes together leave every reader twice', async () => {
  const core = steppedCore()
  const list = ['a', 'b']
  await Promise.all([core.space.update(null, { readWhitelist: list }), core.space.update(null, { readWhitelist: list })])
  assert.deepEqual(core.look().readers, ['a', 'a', 'b', 'b'])
  assert.deepEqual(core.look().signedFor, ['a', 'b'], 'and the signature was made for each once')
})

test('two devices let in one after the other, the first change still being written: the lists hold each reader once', async () => {
  const { room, core, mac, asks, done } = await ownerRoom()
  try {
    await room.start()
    const a = asks('phone'); const b = asks('zorin')
    await room.approve(await a.req, { asOwner: true }) // its change of the list is under way, not waited for
    await room.approve(await b.req, { asOwner: true })
    await pause(120)
    const want = [mac, a.device, b.device].map((d) => d.ref.slice(8)).sort()
    const seen = core.look()
    assert.deepEqual(seen.readers, want, 'the three devices, each once')
    assert.deepEqual(seen.signedFor, want, 'and that is what the signature was made for')
    assert.equal(seen.together, 1, 'never two changes at the same time')
  } finally { await done() }
})

test('a change that fails does not stop the ones after it', async () => {
  const { room, core, mac, asks, done } = await ownerRoom()
  try {
    await room.start()
    const real = core.space.update
    let failed = 0
    core.space.update = async () => { failed++; core.space.update = real; throw new Error('the database was busy') }
    const a = asks('phone'); const b = asks('zorin')
    await room.approve(await a.req, { asOwner: true }).catch(() => {})
    await pause(30)
    await room.approve(await b.req, { asOwner: true })
    await pause(120)
    assert.equal(failed, 1)
    assert.deepEqual(core.look().readers, [mac, a.device, b.device].map((d) => d.ref.slice(8)).sort())
  } finally { await done() }
})
