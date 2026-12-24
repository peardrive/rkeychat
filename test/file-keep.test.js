// Every file of a room on every device, and one taken off again (Guy's note of 2026-12-01: "all the files and
// everything should just be default downloaded. And then … I can individually delete them").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { Chain, generate, consent, enroll } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room } from '../src/room.js'
import { SCOPES, makeControl } from '../src/proto.js'
import { addressedTo } from '../src/turns.js'
import { DOWNLOAD_MOST, SOURCES, downloadRule, fileAttachments, isInside, placedName, placedNames, retryAfter, sourceRel, sourceSkips, waitsForTouch, walkSources, wantedFiles } from '../src/file-keep.js'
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
async function roomWith ({ providers = {}, folder, rule } = {}) {
  const root = generate('bip340'); const r = root.ref
  const device = generate('ed25519'); const guy = generate('ed25519'); const bot = generate('ed25519')
  const chain = await Chain.create(root, { label: 'root' })
  const add = async (o) => chain.append(await enroll(root, { root: r, ...o }), root)
  await add({ key: device.ref, consent: await consent(device, r), scope: ['bind', SCOPES.host], label: 'device:macbook' })
  await add({ key: guy.ref, consent: await consent(guy, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@macbook' })
  // a seat on another device: it may write here, and nothing more
  await add({ key: bot.ref, consent: await consent(bot, r), scope: ['bind', SCOPES.chat], label: 'bot@mini' })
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
    emitter: new EventEmitter(),
    space: { list: async () => [{ topicHash: 'feedcafe', id: 7, isSync: true, readWhitelist: [], broadcastWhitelist: [] }], update: async () => {} },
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
      message: {}, sockets: {},
    },
  }
  const room = new Room({ core, store, room: { name: 'space', topic: 'feedcafe', root: r, ...(folder ? { folder } : {}) }, device, root, participants: { guy: { signer: guy, role: 'human' } }, downloads: rule })
  room.chain = new Chain(chain.toJSON())
  return { room, core, store, dir, downloads, withdrawn, added, listing, guy, bot, done: () => { room.stop(); rmSync(dir, { recursive: true, force: true }) } }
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

// ---- the sources folder, watched: what is saved there is in the space, by the app, with no message ----

// a file as it is a while after it was written (a file written this second is still being written)
const save = (path, words, agoMs = 10_000) => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, words)
  const t = (Date.now() - agoMs) / 1000
  utimesSync(path, t, t)
}
const project = async (opts = {}) => {
  const folder = mkdtempSync(join(tmpdir(), 'rkc-project-'))
  const r = await roomWith({ folder, ...opts })
  return { ...r, folder, sources: join(folder, SOURCES), done: () => { r.done(); rmSync(folder, { recursive: true, force: true }) } }
}
const hashOf = (words) => createHash('sha256').update(words).digest('hex')

test('a path in the sources folder: only inside it, every part a plain name', () => {
  assert.equal(sourceRel('/sources/threads/tweets.md'), 'threads/tweets.md')
  assert.equal(sourceRel('sources/a.png'), 'a.png')
  for (const no of ['/chat/a.png', '/sources/', '/sources/../../.ssh/id', '/sources/a/./b', '/sources/a/b/c/d/e/f/g/h/i.txt', '', null]) assert.equal(sourceRel(no), null, String(no))
  assert.equal(sourceRel('/sources/.hidden/a'), '_hidden/a', 'a hidden name from another device is not hidden here')
})

test('what a sources folder never shares by itself: hidden files, keys, logs, half-written downloads', () => {
  for (const no of ['.env', '.DS_Store', 'server.pem', 'AuthKey.p8', 'id.key', 'debug.log', 'film.mp4.crdownload', '~$report.docx', 'notes.md~', 'node_modules']) assert.equal(sourceSkips(no), true, no)
  for (const yes of ['notes.md', 'photo.jpg', 'keys-explained.md', 'log.txt']) assert.equal(sourceSkips(yes), false, yes)
})

test('walking a sources folder: files in folders, no links followed, nothing empty, and a stop at the most it holds', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rkc-walk-'))
  const outside = mkdtempSync(join(tmpdir(), 'rkc-outside-'))
  try {
    save(join(dir, 'a.md'), 'a'); save(join(dir, 'x', 'b.md'), 'b'); save(join(dir, 'x', 'y', 'c.md'), 'c')
    save(join(dir, '.env'), 'SECRET=1'); save(join(dir, 'node_modules', 'm.js'), 'm'); writeFileSync(join(dir, 'empty.md'), '')
    save(join(outside, 'secret.md'), 'not the project\'s'); symlinkSync(outside, join(dir, 'link')); symlinkSync(join(outside, 'secret.md'), join(dir, 'secret.md'))
    assert.deepEqual(walkSources(fs, dir).files.map((f) => f.rel), ['a.md', 'x/b.md', 'x/y/c.md'])
    const few = walkSources(fs, dir, { most: 2 })
    assert.equal(few.over, true)
    assert.equal(few.files.length, 2)
    assert.deepEqual(walkSources(fs, dir, { deep: 2 }).files.map((f) => f.rel), ['a.md', 'x/b.md'], 'no deeper than a path may be')
  } finally { rmSync(dir, { recursive: true, force: true }); rmSync(outside, { recursive: true, force: true }) }
})

test('a file saved in the sources folder is in the space by the app itself: no message, no seat, nobody woken', async () => {
  const { room, added, sources, done } = await project()
  try {
    save(join(sources, 'threads', 'tweets.md'), 'the thread')
    save(join(sources, '.env'), 'SECRET=1')
    const before = room.log().length
    assert.deepEqual(await room.scanSources(), { shared: 1, waiting: false })
    // in the space at the same path, and among the room's files
    assert.deepEqual(added.map((a) => a.path), ['sources/threads/tweets.md'])
    assert.deepEqual(room.files().map((f) => [f.name, f.path, f.hash]), [['tweets.md', '/sources/threads/tweets.md', hashOf('the thread')]])
    // one signed note, which is not a message: nothing in the conversation, nobody woken
    const fresh = room.log().slice(before)
    assert.deepEqual(fresh.map((r) => [r.kind, r.action, r.name]), [['control', 'source', 'guy']])
    assert.equal(addressedTo(fresh[0], 'claude'), false)
    assert.equal(room.page()?.log.some((r) => r.action === 'source') ?? false, false, 'the conversation does not show it')
    assert.equal(room.conversations()[0].count, 0)
    // looked at again: nothing new
    assert.deepEqual(await room.scanSources(), { shared: 0, waiting: false })
    assert.equal(room.log().length, before + 1)
  } finally { done() }
})

test('a file still being written waits; a file changed is shared again and the newest is the file at that path', async () => {
  const { room, sources, done } = await project()
  try {
    const p = join(sources, 'notes.md')
    save(p, 'first', 0) // written this second
    assert.deepEqual(await room.scanSources(), { shared: 0, waiting: true })
    save(p, 'first')
    assert.equal((await room.scanSources()).shared, 1)
    // changed straight away: not shared again at once (a file that keeps changing is not a record a second)
    save(p, 'second, longer', 5000)
    assert.deepEqual(await room.scanSources(), { shared: 0, waiting: true })
    room.sourceShared.clear() // half a minute later
    assert.equal((await room.scanSources()).shared, 1)
    assert.deepEqual(room.files().map((f) => f.hash), [hashOf('second, longer')], 'one file at that path: the newest')
    assert.equal(room.sourceAt('/sources/notes.md').hash, hashOf('second, longer'))
    await settle()
    assert.equal(room.localFile(hashOf('first')), null, 'the earlier one is no longer kept')
    assert.ok(room.localFile(hashOf('second, longer')))
  } finally { done() }
})

test('a file of a conversation that the app put in the sources folder is not shared a second time, until it is changed there', async () => {
  const { room, store, sources, done } = await project()
  try {
    const dir = join(store.dir, 'files', 'incoming', 'abc123'); mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'chart.png'), 'a picture')
    const a = await room.shareFile(join(dir, 'chart.png'))
    await room.post('guy', 'look', { att: [a] })
    assert.equal(room.placeInFolder(a), join(sources, 'chart.png'))
    assert.deepEqual(await room.scanSources(), { shared: 0, waiting: false })
    assert.equal(room.files().length, 1)
    // edited in the folder: that is a new file of the project, at that path
    save(join(sources, 'chart.png'), 'the picture, drawn over')
    assert.equal((await room.scanSources()).shared, 1)
    // the file of the message has a path of its own (chat/<tag>/<name>, since 2026-12-24)
    assert.deepEqual(room.files().map((f) => f.path.replace(/^\/chat\/[0-9a-f]{8}\//, '/chat/<tag>/')).sort(), ['/chat/<tag>/chart.png', '/sources/chart.png'])
  } finally { done() }
})

test('a file posted from the sources folder and written to again afterwards: the newer one is shared by itself', async () => {
  // 2026-12-09: a seat posted tweets.md from its folder, went on writing it, and nobody ever saw the newer one
  const { room, sources, done } = await project()
  try {
    const p = join(sources, 'tweets.md')
    save(p, 'three tweets')
    const a = await room.shareFile(p)
    await room.post('guy', 'so far', { att: [a] })
    assert.deepEqual(await room.scanSources(), { shared: 0, waiting: false }, 'as posted: once is enough')
    save(p, 'three tweets and a fourth', 5000)
    assert.equal((await room.scanSources()).shared, 1)
    assert.equal(room.sourceAt('/sources/tweets.md').hash, hashOf('three tweets and a fourth'))
    assert.ok(room.files().some((f) => f.hash === a.hash), 'the one that came with the message is still the message\'s')
  } finally { done() }
})

test('a file another device added to its sources folder is listed, comes down and is put at the same path here', async () => {
  const { room, store, listing, downloads, bot, sources, done } = await project()
  try {
    const one = { kind: 'file', hash: '1'.repeat(64), name: 'thread.md', path: '/sources/x/thread.md', size: 5, mime: 'text/markdown' }
    listing[one.path] = { [one.hash]: { peers: { feed: { timestamp: 1, signature: 's' } } } }
    // signed by a seat on another device: anyone who may write here may add a file
    assert.equal(room.receive(await makeControl(bot, { room: room.topic, action: 'source', att: [one] })), 'ok')
    assert.deepEqual(room.files().map((f) => f.path), ['/sources/x/thread.md'])
    room.keepFiles()
    await settle()
    assert.deepEqual(downloads, [one.hash])
    const here = join(sources, 'x', 'thread.md')
    assert.equal(readFileSync(here, 'utf8'), 'bytes')
    assert.equal(store.sourceIndex()['x/thread.md'].hash, one.hash)
    // it is not this device's news: the folder's watch says nothing back
    const n = room.log().length
    assert.deepEqual(await room.scanSources(), { shared: 0, waiting: false })
    assert.equal(room.log().length, n)

    // a newer one for the same path: it takes the place of the one before, which was untouched here
    const two = { ...one, hash: '2'.repeat(64) }
    listing[two.path][two.hash] = { peers: { feed: { timestamp: 2, signature: 's' } } }
    assert.equal(room.receive(await makeControl(bot, { room: room.topic, action: 'source', att: [two] })), 'ok')
    room.keepFiles()
    await settle()
    assert.equal(store.sourceIndex()['x/thread.md'].hash, two.hash)
    assert.deepEqual(room.files().map((f) => f.hash), [two.hash])

    // the person works on the file here, and a third comes from the other device: their work is not written over,
    // it is shared, and it is the newest
    save(here, 'my own notes on the thread')
    const three = { ...one, hash: '3'.repeat(64) }
    listing[three.path][three.hash] = { peers: { feed: { timestamp: 3, signature: 's' } } }
    assert.equal(room.receive(await makeControl(bot, { room: room.topic, action: 'source', att: [three] })), 'ok')
    room.keepFiles()
    await settle()
    assert.equal(readFileSync(here, 'utf8'), 'my own notes on the thread')
    await room.scanSources()
    assert.equal(room.sourceAt(one.path).hash, hashOf('my own notes on the thread'))

    // deleted from the folder by the person: the room does not put it back
    rmSync(here)
    room.keepFiles()
    await settle()
    assert.equal(existsSync(here), false)
  } finally { done() }
})

test('a source record is taken only for one file inside the sources folder, and not for a file the room removed', async () => {
  const { room, bot, guy, done } = await project()
  try {
    const f = (path, hash = '4'.repeat(64)) => [{ kind: 'file', hash, name: 'a.md', path, size: 1 }]
    const from = async (signer, opts) => room.receive(await makeControl(signer, { room: room.topic, ...opts }))
    assert.equal(await from(bot, { action: 'source', att: f('/chat/a.md') }), 'scope', 'not a path of the sources folder')
    assert.equal(await from(bot, { action: 'source', att: f('/sources/../../a.md') }), 'scope', 'no way out of the folder')
    assert.equal(await from(bot, { action: 'source' }), 'scope', 'no file')
    assert.equal(await from(bot, { action: 'style', style: 'verbose' }), 'scope', 'a seat still changes nothing else about the room')
    // removed from the room by an admin: it cannot come back as a source
    const gone = '5'.repeat(64)
    const msg = await room.post('guy', 'oops', { att: [{ kind: 'file', hash: gone, name: 'a.md', path: '/chat/a.md', size: 1 }] })
    await room.redact('guy', msg.id, 'wrong file', { blockFiles: true })
    assert.equal(await from(guy, { action: 'source', att: f('/sources/a.md', gone) }), 'scope')
    assert.equal(await from(bot, { action: 'source', att: f('/sources/a.md') }), 'ok')
  } finally { done() }
})

test('a chat with no folder has no sources folder to look at; a project whose folder holds none shares nothing', async () => {
  const chat = await roomWith()
  try { assert.deepEqual(await chat.room.scanSources(), { shared: 0, waiting: false }) } finally { chat.done() }
  const p = await project()
  try {
    assert.deepEqual(await p.room.scanSources(), { shared: 0, waiting: false })
    assert.equal(existsSync(p.sources), false, 'and none is made for it')
  } finally { p.done() }
})

test('of the files of a sources folder, the room lists the newest for each path', () => {
  const src = (id, path, hash) => ({ kind: 'control', action: 'source', id, att: [{ kind: 'file', hash, name: 'n', path }] })
  const recs = [src('1', '/sources/a.md', 'h1'), { kind: 'msg', id: '2', att: [att('m'.repeat(64), 'pic.png')] }, src('3', '/sources/b.md', 'h2'), src('4', '/sources/a.md', 'h3')]
  assert.deepEqual(fileAttachments(recs).map((a) => a.hash), ['m'.repeat(64), 'h2', 'h3'])
})

test('a seat in a project is told the sources folder is shared by the app, with nothing for it to do', async () => {
  const { room, done } = await project()
  try {
    const turn = renderTurn(room, 'bot', { intro: true }).text
    assert.match(turn, /the app shares every file saved there with everyone in the project by itself/)
    assert.doesNotMatch(turn, /post with --file whatever/)
  } finally { done() }
})

// ---- what comes down by itself is a setting of the device ----
// The owner, 2026-12-09: "touch above a size. downloads should be selective or auto when desired. it should be a
// setting by default"

const MB = 1024 * 1024
const sized = (hash, name, size) => ({ ...att(hash, name), size })

test('the rule a device starts with: a computer brings everything down, a phone up to 50 MB; a saved choice is kept', () => {
  assert.deepEqual(downloadRule(undefined), { mode: 'all', most: DOWNLOAD_MOST })
  assert.deepEqual(downloadRule(undefined, { phone: true }), { mode: 'size', most: 50 * MB })
  assert.deepEqual(downloadRule({ mode: 'touch' }, { phone: true }), { mode: 'touch', most: 50 * MB })
  assert.deepEqual(downloadRule({ mode: 'size', most: 200 * MB }), { mode: 'size', most: 200 * MB })
  assert.deepEqual(downloadRule({ mode: 'all' }, { phone: true }), { mode: 'all', most: 50 * MB }, 'a phone told to take everything does')
  // nonsense in the file is not a rule
  assert.deepEqual(downloadRule({ mode: 'never', most: -3 }, { phone: true }), { mode: 'size', most: 50 * MB })
  assert.deepEqual(downloadRule('all'), { mode: 'all', most: 50 * MB })
})

test('which file waits for a touch: none, the ones over the size, or every one; a file of unknown size is small', () => {
  const big = sized('a'.repeat(64), 'film.mov', 51 * MB); const small = sized('b'.repeat(64), 'note.md', 2000)
  const exact = sized('c'.repeat(64), 'edge.bin', 50 * MB); const unknown = { ...small, size: undefined }
  assert.equal(waitsForTouch(big, { mode: 'all', most: 50 * MB }), false)
  assert.equal(waitsForTouch(big, null), false, 'no rule: everything')
  assert.equal(waitsForTouch(big, { mode: 'size', most: 50 * MB }), true)
  assert.equal(waitsForTouch(exact, { mode: 'size', most: 50 * MB }), false, 'up to the size, the size included')
  assert.equal(waitsForTouch(small, { mode: 'size', most: 50 * MB }), false)
  assert.equal(waitsForTouch(unknown, { mode: 'size', most: 50 * MB }), false)
  assert.equal(waitsForTouch(small, { mode: 'touch', most: 50 * MB }), true)
  assert.deepEqual(wantedFiles([big, small], { ...nothing, waits: (a) => waitsForTouch(a, { mode: 'size', most: 50 * MB }) }).map((a) => a.name), ['note.md'])
})

test('up to a size: the small file comes by itself, the big one waits, is marked for the page, and a touch brings it', async () => {
  const film = sized('a'.repeat(64), 'film.mov', 300 * MB); const note = sized('b'.repeat(64), 'note.md', 2000)
  const rule = { mode: 'size', most: 50 * MB }
  const { room, downloads, bot, done } = await roomWith({ providers: { 'film.mov': film.hash, 'note.md': note.hash }, rule: () => rule })
  try {
    room.local.bot = { signer: bot, role: 'agent' }
    const rec = await room.post('bot', 'a film and a note', { att: [film, note] })
    assert.deepEqual(room.keepFiles().map((f) => f.name), ['note.md'], 'only the small one is started')
    await settle()
    assert.ok(room.localFile(note.hash)); assert.equal(room.localFile(film.hash), null)
    assert.deepEqual(room.keepFiles(), [], 'and the film is not asked for on a later pass')
    assert.equal(room.waits(film), true); assert.equal(room.waits(note), false)
    // the page's copy of the message says which file waits; the signed record is untouched
    const shown = room.page({}).log.find((r) => r.id === rec.id)
    assert.deepEqual(shown.att.map((a) => [a.name, !!a.waits]), [['film.mov', true], ['note.md', false]])
    assert.equal(room.log().find((r) => r.id === rec.id).att.some((a) => 'waits' in a), false)

    // a touch (POST /api/fetch is room.fetchFile): it comes down whatever the rule says
    const n = downloads.length
    await room.fetchFile(film)
    assert.equal(downloads.length, n + 1)
    assert.ok(room.localFile(film.hash)); assert.equal(room.waits(film), false)
    assert.equal(room.page({}).log.find((r) => r.id === rec.id).att.some((a) => a.waits), false)
  } finally { done() }
})

test('only what is touched: nothing comes by itself; switched to everything, the next pass brings it all', async () => {
  const a = sized('a'.repeat(64), 'plan.md', 900); const b = sized('b'.repeat(64), 'photo.jpg', 4 * MB)
  let rule = { mode: 'touch', most: 50 * MB }
  const { room, bot, done } = await roomWith({ providers: { 'plan.md': a.hash, 'photo.jpg': b.hash }, rule: () => rule })
  try {
    room.local.bot = { signer: bot, role: 'agent' }
    await room.post('bot', 'two files', { att: [a, b] })
    assert.deepEqual(room.keepFiles(), [])
    assert.equal(room.waits(a) && room.waits(b), true)
    rule = { mode: 'all', most: 50 * MB }
    assert.equal(room.waits(a) || room.waits(b), false)
    assert.deepEqual(room.keepFiles().map((f) => f.name), ['plan.md', 'photo.jpg'])
    await settle()
    assert.ok(room.localFile(a.hash) && room.localFile(b.hash))
  } finally { done() }
})

test('a file taken off this device waits for a touch too, whatever the rule; a room given no rule brings everything', async () => {
  const a = sized('a'.repeat(64), 'plan.md', 900)
  const { room, done } = await roomWith({ providers: { 'plan.md': a.hash } })
  try {
    const rec = await room.post('guy', 'a plan', { att: [a] })
    assert.equal(room.waits(a), false, 'on its way by itself: the page draws it as it comes')
    room.keepFiles(); await settle()
    await room.removeLocalFile(a)
    assert.equal(room.waits(a), true)
    assert.equal(room.page({}).log.find((r) => r.id === rec.id).att[0].waits, true)
  } finally { done() }
})

// Found 2026-12-11, in the practice proof of the account move: a file shared by one device stayed "Not downloaded"
// on another for 90 seconds, until a third device signed in. Its message had arrived before the word of who holds
// it; the look the message started found nobody to ask, and nothing looked again until a device connected.
test('a file whose message came before the word of who holds it comes down when that word comes', async () => {
  const a = att('f'.repeat(64), 'late.bin')
  const { room, core, listing, downloads, done } = await roomWith()
  try {
    await room.start()
    clearTimeout(room.keepTimer); room.keepTimer = null // the look every start makes has been made
    await room.post('guy', 'a file', { att: [a] })
    assert.deepEqual(room.keepFiles(), [], 'nobody is known to hold it: nothing to ask for yet')
    clearTimeout(room.keepTimer); room.keepTimer = null

    // the word of another space is not this project's
    core.emitter.emit('SpaceFileEvent', { message: { topic: 'another-space' } })
    assert.equal(room.keepTimer, null)

    // the device that shared it says it holds it
    listing['/chat/late.bin'] = { [a.hash]: { peers: { feed: { timestamp: 1, signature: 's' } } } }
    core.emitter.emit('SpaceFileEvent', { message: { topic: 'feedcafe' } })
    await settle(1300)
    assert.deepEqual(downloads, [a.hash], 'asked for without waiting for a device to connect')
    assert.ok(room.localFile(a.hash))
  } finally { done() }
})

test('the owner deletes files for everyone: blocked in the room, out of its list, and the message they came in stays', async () => {
  const { room, done } = await project()
  try {
    const a = '6'.repeat(64); const b = '7'.repeat(64)
    const msg = await room.post('guy', 'two files', { att: [{ kind: 'file', hash: a, name: 'a.md', path: '/chat/a.md', size: 1 }, { kind: 'file', hash: b, name: 'b.md', path: '/chat/b.md', size: 1 }] })
    const out = await room.deleteFiles('guy', [a, b.slice(0, 16)])
    assert.deepEqual(out.deleted.sort(), [a, b])
    assert.equal(room.blocked().hashes.has(a), true); assert.equal(room.blocked().hashes.has(b), true)
    assert.equal(room.blocked().ids.has(msg.id), false, 'the message is not deleted')
    await assert.rejects(() => room.deleteFiles('guy', ['8'.repeat(64)]), /no such file/)
    await assert.rejects(() => room.deleteFiles('bot', [a]), /only a person/)
    await room.unblockFile('guy', a)
    assert.equal(room.blocked().hashes.has(a), false, 'undone one at a time')
  } finally { done() }
})
