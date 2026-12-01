// Every file of a room on every device, and one taken off again (Guy's note of 2026-12-01: "all the files and
// everything should just be default downloaded. And then … I can individually delete them").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room } from '../src/room.js'
import { SCOPES } from '../src/proto.js'
import { fileAttachments, isInside, retryAfter, wantedFiles } from '../src/file-keep.js'

const att = (hash, name = `${hash}.txt`) => ({ kind: 'file', hash, name, path: `/chat/${name}`, size: 10, mime: 'text/plain' })
const nothing = { here: () => false, blocked: new Set(), removed: new Set(), fetching: () => false, providers: () => 1, failed: new Map() }

test('the files of a room: one per hash, in the order shared, and only files', () => {
  const log = [
    { att: [att('aa'), { kind: 'voice', hash: 'v1' }] },
    { text: 'no attachment' },
    { att: [att('bb'), att('aa', 'again.txt')] },
    { att: undefined }, // a removed message carries none
  ]
  assert.deepEqual(fileAttachments(log).map((a) => a.hash), ['aa', 'bb'])
  assert.deepEqual(fileAttachments(null), [])
})

test('what comes down on its own: everything that is not here', () => {
  const all = [att('aa'), att('bb'), att('cc')]
  assert.deepEqual(wantedFiles(all, nothing).map((a) => a.hash), ['aa', 'bb', 'cc'])
  assert.deepEqual(wantedFiles(all, { ...nothing, here: (h) => h === 'bb' }).map((a) => a.hash), ['aa', 'cc'])
})

test('not a file an admin removed from the room, one taken off this device, or one already on its way', () => {
  const all = [att('aa'), att('bb'), att('cc'), att('dd')]
  const got = wantedFiles(all, { ...nothing, blocked: new Set(['aa']), removed: new Set(['bb']), fetching: (h) => h === 'cc' })
  assert.deepEqual(got.map((a) => a.hash), ['dd'])
})

test('not a file nobody online holds: it would only wait and fail', () => {
  const all = [att('aa'), att('bb')]
  assert.deepEqual(wantedFiles(all, { ...nothing, providers: (a) => (a.hash === 'aa' ? 0 : 2) }).map((a) => a.hash), ['bb'])
})

test('a download that failed waits before the next try, longer each time, half an hour at most', () => {
  assert.equal(retryAfter(1), 30_000)
  assert.equal(retryAfter(2), 60_000)
  assert.equal(retryAfter(3), 120_000)
  assert.equal(retryAfter(40), 30 * 60_000)
  const now = 1_000_000
  const failed = new Map([['aa', { n: 1, at: now - 10_000 }], ['bb', { n: 1, at: now - 31_000 }], ['cc', { n: 3, at: now - 100_000 }]])
  assert.deepEqual(wantedFiles([att('aa'), att('bb'), att('cc')], { ...nothing, failed, now }).map((a) => a.hash), ['bb'])
})

test('inside the room\'s own folder, or not', () => {
  assert.equal(isInside('/data/room/files', '/data/room/files/abc/photo.jpg'), true)
  assert.equal(isInside('/data/room/files', '/data/room/files'), false)
  assert.equal(isInside('/data/room/files', '/data/room/files/../../../Users/guy/photo.jpg'), false)
  assert.equal(isInside('/data/room/files', '/data/room/files-of-mine/photo.jpg'), false)
  assert.equal(isInside('/data/room/files', '/Users/guy/Documents/plan.md'), false)
  assert.equal(isInside('', '/x'), false)
})

// A room on a pearcore that holds nothing: its listing says who has which file, and a download writes the file.
async function roomWith ({ providers = {} } = {}) {
  const root = generate('bip340'); const r = root.ref
  const device = generate('ed25519'); const guy = generate('ed25519')
  const chain = await Chain.create(root, { label: 'root' })
  const add = async (o) => chain.append(await enroll(root, { root: r, ...o }), root)
  await add({ key: device.ref, consent: await consent(device, r), scope: ['bind', SCOPES.host], label: 'device:macbook' })
  await add({ key: guy.ref, consent: await consent(guy, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@macbook' })
  const dir = mkdtempSync(join(tmpdir(), 'rkc-keep-'))
  const store = new RoomStore(dir)
  store.writeJSON('chain.json', chain.toJSON())
  const listing = {}
  for (const [name, hash] of Object.entries(providers)) listing[`/chat/${name}`] = { [hash]: { peers: { feed: { timestamp: 1, signature: 's' } } } }
  const downloads = []; const withdrawn = []
  const entry = (path) => ({
    exists: !!listing[path],
    download: async (hash, dest) => {
      downloads.push(hash)
      return { getProgress: () => ({ percent: 100 }), onProgress () {}, offProgress () {}, onError () {}, onComplete: (fn) => setTimeout(() => { writeFileSync(dest, 'bytes'); fn() }, 5) }
    },
  })
  const core = {
    space: { list: async () => [{ topicHash: 'feedcafe', id: 7 }] },
    messages: { send: async () => {} },
    drives: { get: () => ({ getFile: async (path) => entry(path), addFile: async () => ({}) }) },
    managers: {
      spaceFileList: { get: () => listing },
      connection: { swarmInstance: null },
      spaceFiles: { localFileRegistry: null },
    },
  }
  const room = new Room({ core, store, room: { name: 'space', topic: 'feedcafe', root: r }, device, root, participants: { guy: { signer: guy, role: 'human' } } })
  room.chain = new Chain(chain.toJSON())
  return { room, store, dir, downloads, withdrawn, listing, done: () => { room.stop(); rmSync(dir, { recursive: true, force: true }) } }
}
const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms))

test('a shared file comes down on its own, and one taken off this device stays off until it is asked for', async () => {
  const a = att('a'.repeat(64), 'plan.md'); const b = att('b'.repeat(64), 'photo.jpg')
  const { room, store, downloads, done } = await roomWith({ providers: { 'plan.md': a.hash, 'photo.jpg': b.hash } })
  try {
    await room.post('guy', 'two files', { att: [a, b] })
    assert.deepEqual(room.files().map((f) => f.name), ['plan.md', 'photo.jpg'])
    assert.deepEqual(room.keepFiles().map((f) => f.name), ['plan.md', 'photo.jpg'])
    await settle()
    assert.ok(room.localFile(a.hash) && room.localFile(b.hash), 'both are here')
    assert.deepEqual(room.keepFiles(), [], 'nothing left to bring down')

    // taken off this device: the room's copy is deleted, and the room leaves it alone
    const where = room.localFile(a.hash)
    const out = await room.removeLocalFile(a)
    assert.equal(out.deleted, true)
    assert.equal(existsSync(where), false)
    assert.equal(room.localFile(a.hash), null)
    assert.ok(store.removedFiles().has(a.hash))
    assert.deepEqual(room.keepFiles(), [], 'not brought back on its own')
    await assert.rejects(room.fetchFile(a, { own: true }), /removed from this device/)
    assert.deepEqual(new RoomStore(store.dir).removedFiles().has(a.hash), true, 'remembered across a restart')

    // asked for again by a person: it comes back, and is no longer marked
    const n = downloads.length
    await room.fetchFile(a)
    assert.equal(downloads.length, n + 1)
    assert.ok(room.localFile(a.hash))
    assert.equal(store.removedFiles().has(a.hash), false)
  } finally { done() }
})

test('a file shared from a folder of the person\'s: taken off the room on this device, the original stays', async () => {
  const { room, store, done } = await roomWith()
  const mine = mkdtempSync(join(tmpdir(), 'rkc-mine-'))
  try {
    const original = join(mine, 'contract.pdf'); writeFileSync(original, 'the only copy')
    const a = att('c'.repeat(64), 'contract.pdf')
    store.rememberFile(a.hash, original)
    await room.post('guy', 'here it is', { att: [a] })
    const out = await room.removeLocalFile(a)
    assert.equal(out.deleted, false)
    assert.equal(out.kept, original)
    assert.equal(existsSync(original), true, 'the original is not touched')
    assert.equal(room.localFile(a.hash), null)
  } finally { done(); rmSync(mine, { recursive: true, force: true }) }
})

test('a file an admin removed from the room, or one nobody online holds, is not asked for', async () => {
  const a = att('d'.repeat(64), 'gone.txt'); const b = att('e'.repeat(64), 'away.txt')
  const { room, downloads, done } = await roomWith({ providers: { 'gone.txt': a.hash } })
  try {
    const m = await room.post('guy', 'two more', { att: [a, b] })
    assert.deepEqual(room.keepFiles().map((f) => f.name), ['gone.txt'], 'only the one somebody holds')
    await settle()
    assert.deepEqual(downloads, [a.hash])
    void m
  } finally { done() }
})
