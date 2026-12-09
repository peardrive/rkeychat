// Every file of a room on every device, and one taken off again (Guy's note of 2026-12-01: "all the files and
// everything should just be default downloaded. And then … I can individually delete them").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room } from '../src/room.js'
import { SCOPES } from '../src/proto.js'
import { SOURCES, fileAttachments, isInside, placedName, placedNames, retryAfter, wantedFiles } from '../src/file-keep.js'
import { renderTurn } from '../src/agents.js'
import { verdict } from '../src/acp.js'
import { isForbidden } from '../src/grants.js'
import { homedir } from 'node:os'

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
async function roomWith ({ providers = {}, folder } = {}) {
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
  const downloads = []; const withdrawn = []; const added = []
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
    // indexing a file gives the root of its bytes as they are at that moment, and this device then holds it
    drives: { get: () => ({ getFile: async (path) => entry(path), addFile: async (path, local) => {
      const rootHash = createHash('sha256').update(readFileSync(local)).digest('hex')
      added.push({ path, local, rootHash })
      return { rootHash, onError () {}, onComplete: (fn) => setTimeout(fn, 1) }
    } }) },
    managers: {
      spaceFileList: { get: () => listing },
      connection: { swarmInstance: null },
      spaceFiles: { localFileRegistry: null },
    },
  }
  const room = new Room({ core, store, room: { name: 'space', topic: 'feedcafe', root: r, ...(folder ? { folder } : {}) }, device, root, participants: { guy: { signer: guy, role: 'human' } } })
  room.chain = new Chain(chain.toJSON())
  return { room, store, dir, downloads, withdrawn, added, listing, done: () => { room.stop(); rmSync(dir, { recursive: true, force: true }) } }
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

// Guy's note of 2026-12-09: a seat posted tweets.md in a project, the page said "Downloading 0%" and then
// "Nobody online has it", on the very Mac the seat and the file were on.
test('a file shared from a folder on this device: the room keeps its own copy, so the original may change', async () => {
  const { room, store, added, done } = await roomWith()
  const mine = mkdtempSync(join(tmpdir(), 'rkc-mine-'))
  try {
    const original = join(mine, 'tweets.md'); writeFileSync(original, 'three tweets')
    const a = await room.shareFile(original)
    await room.post('guy', 'here', { att: [a] })
    const copy = room.localFile(a.hash)
    assert.ok(copy && copy !== original && isInside(join(store.dir, 'files'), copy), 'the room holds a copy of its own')
    assert.equal(added.at(-1).local, copy, 'and that copy is what the space offers')

    // the seat writes to its file again: what was shared is still what was shared
    writeFileSync(original, 'three tweets, and four more')
    assert.equal(readFileSync(room.localFile(a.hash), 'utf8'), 'three tweets')
    assert.equal(await room.fetchFile(a), copy, 'opened from this device, nobody is asked')

    // shared again as it is now: a second file, the first untouched
    const b = await room.shareFile(original)
    assert.notEqual(b.hash, a.hash)
    assert.equal(readFileSync(room.localFile(b.hash), 'utf8'), 'three tweets, and four more')
    assert.equal(readFileSync(room.localFile(a.hash), 'utf8'), 'three tweets')

    // shared once more unchanged: the same copy, not a third
    const n = added.length
    const c = await room.shareFile(original)
    assert.equal(c.hash, b.hash)
    assert.equal(added.at(-1).local, added[n - 1].local)

    // taken off the room on this device: the room's copy goes, the original stays
    const out = await room.removeLocalFile(a)
    assert.equal(out.deleted, true)
    assert.equal(existsSync(copy), false)
    assert.equal(existsSync(original), true)
  } finally { done(); rmSync(mine, { recursive: true, force: true }) }
})

test('an upload is already the room\'s own: no second copy', async () => {
  const { room, store, done } = await roomWith()
  try {
    const dir = join(store.dir, 'files', 'incoming', 'abc123'); mkdirSync(dir, { recursive: true })
    const file = join(dir, 'photo.jpg'); writeFileSync(file, 'jpeg')
    const a = await room.shareFile(file)
    assert.equal(room.localFile(a.hash), file)
  } finally { done() }
})

test('a file shared into another room of this device is moved to the room its message is in', async () => {
  const lab = await roomWith(); const project = await roomWith()
  const mine = mkdtempSync(join(tmpdir(), 'rkc-mine-'))
  try {
    const original = join(mine, 'tweets.md'); writeFileSync(original, 'three tweets')
    const a = await lab.room.shareFile(original) // the wrong room: no message of its own carries it
    assert.equal(project.room.localFile(a.hash), null)
    assert.equal(await project.room.takeFileFrom(lab.room, a), true)
    assert.equal(readFileSync(project.room.localFile(a.hash), 'utf8'), 'three tweets')
    assert.equal(lab.room.localFile(a.hash), null, 'the other room no longer holds or offers it')
    assert.equal(lab.store.removedFiles().has(a.hash), false)

    // a file the other room does show in a message of its own stays there too
    writeFileSync(original, 'another file')
    const b = await lab.room.shareFile(original)
    await lab.room.post('guy', 'for the lab', { att: [b] })
    await project.room.takeFileFrom(lab.room, b)
    assert.ok(lab.room.localFile(b.hash) && project.room.localFile(b.hash))

    // nothing to take: said so
    assert.equal(await project.room.takeFileFrom(lab.room, att('f'.repeat(64))), false)
  } finally { lab.done(); project.done(); rmSync(mine, { recursive: true, force: true }) }
})

test('an older share left in place whose original changed since: said plainly, and nothing wrong is offered', async () => {
  const lab = await roomWith(); const project = await roomWith()
  const mine = mkdtempSync(join(tmpdir(), 'rkc-mine-'))
  try {
    const original = join(mine, 'tweets.md'); writeFileSync(original, 'three tweets, and four more')
    const a = att('9'.repeat(64), 'tweets.md') // the root of what it was when shared
    lab.store.rememberFile(a.hash, original)
    await assert.rejects(project.room.takeFileFrom(lab.room, a), /changed on this device after it was shared/)
    assert.equal(project.room.localFile(a.hash), null)
    assert.deepEqual(Object.keys(project.store.fileIndex()), [], 'the changed file is not left in the project under another hash')
    assert.equal(existsSync(original), true)
  } finally { lab.done(); project.done(); rmSync(mine, { recursive: true, force: true }) }
})

// ---- a shared file, in the project's folder ----

test('a shared file\'s name in the project\'s folder: no path in it, no hidden file, and a free name when taken', () => {
  assert.equal(placedName('photo.png'), 'photo.png')
  assert.equal(placedName('../../.ssh/id'), '__.._.ssh_id', 'no way out of the folder')
  assert.equal(placedName('a/b\\c.txt'), 'a_b_c.txt')
  assert.equal(placedName('.env'), '_env')
  for (const bad of ['', '.', '..', '   ', null]) assert.equal(placedName(bad), 'file')
  assert.deepEqual([...placedNames('shot.png', 3)], ['shot.png', 'shot (2).png', 'shot (3).png'])
  assert.deepEqual([...placedNames('notes', 2)], ['notes', 'notes (2)'])
})

test('the room\'s own files are where no seat may read: that is why a project keeps a copy in its folder', () => {
  assert.equal(isForbidden(join(homedir(), '.rkeychat', 'rooms', 'x', 'files', 'incoming', 'ab12', 'shot.png')), true)
})

test('a picture dropped into a project\'s conversation is in the project\'s folder, where its seat reads it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'rkc-project-'))
  const { room, store, done } = await roomWith({ folder })
  try {
    const dir = join(store.dir, 'files', 'incoming', 'abc123'); mkdirSync(dir, { recursive: true })
    const upload = join(dir, 'Screenshot 2026-12-09 at 2.14.10 PM.png'); writeFileSync(upload, 'png bytes')
    const a = await room.shareFile(upload)
    const placed = room.placeInFolder(a)
    assert.equal(placed, join(folder, SOURCES, 'Screenshot 2026-12-09 at 2.14.10 PM.png'))
    assert.equal(readFileSync(placed, 'utf8'), 'png bytes')
    assert.equal(room.localFile(a.hash), upload, 'the room still shares its own copy')
    assert.equal(verdict({ allow: [], deny: [] }, 'Read', { file_path: placed }, folder), 'allow', 'the seat reads it without asking')
    assert.equal(room.placeInFolder(a), placed, 'asked again: the same file, not a second')
    assert.deepEqual(new RoomStore(store.dir).placedFiles(), { [a.hash]: placed }, 'remembered across a restart')

    // the seat is told where it is
    await room.post('guy', 'look at this', { att: [a] })
    const t = renderTurn(room, 'bot')
    assert.ok(t.text.includes(`on this device at ${placed}`), 'the turn names the path in the folder')
    assert.ok(!t.text.includes('rkeychat get --room'), 'and sends the seat nowhere it cannot read')

    // the person works on the copy in the folder: what was shared is untouched
    writeFileSync(placed, 'drawn over')
    assert.equal(readFileSync(room.localFile(a.hash), 'utf8'), 'png bytes')
  } finally { done(); rmSync(folder, { recursive: true, force: true }) }
})

test('a file that comes from another device lands in the project\'s folder too', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'rkc-project-'))
  const a = att('a'.repeat(64), 'from-the-phone.jpg')
  const { room, store, done } = await roomWith({ folder, providers: { 'from-the-phone.jpg': a.hash } })
  try {
    await room.post('guy', 'from the phone', { att: [a] })
    await room.fetchFile(a)
    const placed = join(folder, SOURCES, 'from-the-phone.jpg')
    assert.equal(readFileSync(placed, 'utf8'), 'bytes')
    assert.equal(store.placedFiles()[a.hash], placed)
  } finally { done(); rmSync(folder, { recursive: true, force: true }) }
})

test('a name already taken in the folder: the same bytes are that file, other bytes get a name of their own', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'rkc-project-'))
  const { room, store, done } = await roomWith({ folder })
  try {
    mkdirSync(join(folder, SOURCES), { recursive: true })
    writeFileSync(join(folder, SOURCES, 'chart.png'), 'the seat drew this')
    const inc = (id, name, bytes) => { const d = join(store.dir, 'files', 'incoming', id); mkdirSync(d, { recursive: true }); writeFileSync(join(d, name), bytes); return join(d, name) }
    const other = await room.shareFile(inc('one', 'chart.png', 'another chart'))
    assert.equal(room.placeInFolder(other), join(folder, SOURCES, 'chart (2).png'))
    assert.equal(readFileSync(join(folder, SOURCES, 'chart.png'), 'utf8'), 'the seat drew this', 'nothing of the project\'s is written over')
    const same = await room.shareFile(inc('two', 'chart.png', 'the seat drew this'))
    assert.equal(room.placeInFolder(same), join(folder, SOURCES, 'chart.png'), 'it is there already')
  } finally { done(); rmSync(folder, { recursive: true, force: true }) }
})

test('a file shared from inside the project\'s folder is where it is: no copy beside it', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'rkc-project-'))
  const { room, done } = await roomWith({ folder })
  try {
    mkdirSync(join(folder, SOURCES, 'x'), { recursive: true })
    const original = join(folder, SOURCES, 'x', 'tweets.md'); writeFileSync(original, 'three tweets')
    const a = await room.shareFile(original)
    assert.equal(room.placeInFolder(a), original)
    assert.equal(existsSync(join(folder, SOURCES, 'tweets.md')), false)
  } finally { done(); rmSync(folder, { recursive: true, force: true }) }
})

test('a chat with no folder, or a project whose folder is not on this device: nothing is put anywhere', async () => {
  const plain = await roomWith()
  try {
    const dir = join(plain.store.dir, 'files', 'incoming', 'abc123'); mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'photo.jpg'), 'jpeg')
    assert.equal(plain.room.placeInFolder(await plain.room.shareFile(join(dir, 'photo.jpg'))), null)
  } finally { plain.done() }
  const gone = join(tmpdir(), 'rkc-no-such-project-folder')
  const away = await roomWith({ folder: gone })
  try {
    const dir = join(away.store.dir, 'files', 'incoming', 'abc123'); mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'photo.jpg'), 'jpeg')
    assert.equal(away.room.placeInFolder(await away.room.shareFile(join(dir, 'photo.jpg'))), null)
    assert.equal(existsSync(gone), false, 'the folder is not made up')
  } finally { away.done() }
})

test('the app puts a project\'s shared files in its folder by itself: no seat, no message to anyone, nobody else there', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'rkc-project-'))
  const { room, store, done } = await roomWith({ folder })
  try {
    // shared before the folder copy existed: only the room's own copy, and a message nobody answers
    const dir = join(store.dir, 'files', 'incoming', 'abc123'); mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'old.png'), 'an older picture')
    const a = await room.shareFile(join(dir, 'old.png'))
    await room.post('guy', '', { att: [a] })
    const placed = join(folder, SOURCES, 'old.png')
    assert.equal(existsSync(placed), false)
    room.keepFiles() // the room's own pass: at the start, after a new file, when a device connects
    assert.equal(readFileSync(placed, 'utf8'), 'an older picture')
    assert.equal(room.placeShared(), 0, 'once')

    // the person deletes the copy from the folder: the pass does not put it back; a seat that needs it gets it again
    rmSync(placed)
    room.keepFiles()
    assert.equal(existsSync(placed), false)
    assert.equal(room.placeInFolder(a), placed)
  } finally { done(); rmSync(folder, { recursive: true, force: true }) }
})
