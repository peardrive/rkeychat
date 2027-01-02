// Nothing that is kept on disk holds a whole path into the data folder.
//
// Guy, 2026-12-24: "How do we fundamentally solve the new folder on iPhone problem? This makes no sense to me that we
// have a problem staying connected to local files because of an explicitly stupid file system standard." And on
// 2026-12-27: "fix the iPhones moving folder ... I want to feel like this side of things has a nice box wrapped up
// on it finally."
//
// An iPhone gives the app's folder a new place at every install. 0.3.30 repaired the records after each move; this
// is the rule that leaves nothing to repair: a record names the folder (`@data/...`), and the app says where that
// folder is when it starts. One implementation, in pearcore (src/utils/keptPath.utils.js); the room's index of its
// files uses the same one. The last tests move the whole data folder between two starts and look for the old path
// in everything that is kept.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createDatabase } from 'pearcore/src/database/database.js'
import { DRIZZLE_MIGRATIONS_PATH } from 'pearcore/src/constants/database.constants.js'
import { keepPath, findPath, isKeptPath, rebasePath, rebaseCandidates, setKeptRoots } from 'pearcore/src/utils/keptPath.utils.js'
import {
  createDownloadRecord, createfileRegistryRecord, getDownloadRecord, getFileRegistryRecord, keepRegistryPaths,
  listDownloadRecords, queryFileRegistryRecords, setDownloadAsComplete, updateFileRegistryRecord
} from 'pearcore/src/utils/files.utils.js'
import { addAccount } from 'pearcore/src/utils/accounts.utils.js'
import { RoomStore } from '../src/store.js'

const base = mkdtempSync(join(tmpdir(), 'rkc-kept-'))
test.after(() => rmSync(base, { recursive: true, force: true }))

test('the rule: a path inside a named folder is kept by the folder\'s name, any other stays whole', () => {
  const roots = { data: '/var/mobile/C/EE17/Documents/rkeychat/', core: '/var/mobile/C/EE17/Documents/rkeychat/pearcore' }
  assert.equal(keepPath('/var/mobile/C/EE17/Documents/rkeychat/rooms/x/a.png', roots), '@data/rooms/x/a.png')
  assert.equal(keepPath('/private/var/mobile/C/EE17/Documents/rkeychat/rooms/x/a.png', roots), '@data/rooms/x/a.png', 'iOS spells one folder two ways')
  assert.equal(keepPath('/var/mobile/C/EE17/Documents/rkeychat/pearcore/u/drive/t', roots), '@core/u/drive/t', 'the deepest named folder')
  assert.equal(keepPath('/var/mobile/C/EE17/Documents/rkeychat', roots), '@data')
  assert.equal(keepPath('/var/mobile/C/EE17/Documents/rkeychat-practice/x', roots), '/var/mobile/C/EE17/Documents/rkeychat-practice/x', 'a neighbour whose name starts the same')
  assert.equal(keepPath('/Users/me/Movies/x.mov', roots), '/Users/me/Movies/x.mov', 'a person\'s own folder')
  assert.equal(keepPath('@data/rooms/x', roots), '@data/rooms/x', 'kept twice is kept once')
  assert.equal(keepPath('/a/b', null), '/a/b')
  assert.ok(isKeptPath('@data/x') && isKeptPath('@data') && !isKeptPath('/a/@data/x') && !isKeptPath('@Data/x') && !isKeptPath(''))
})

test('the rule: a kept path is found where the folder is in this run, and nowhere else', () => {
  const now = { data: '/var/mobile/C/750E/Documents/rkeychat' }
  assert.equal(findPath('@data/rooms/x/a.png', now), '/var/mobile/C/750E/Documents/rkeychat/rooms/x/a.png')
  assert.equal(findPath('@data', now), '/var/mobile/C/750E/Documents/rkeychat')
  assert.equal(findPath('/Users/me/Movies/x.mov', now), '/Users/me/Movies/x.mov')
  assert.equal(findPath('@core/u', now), null, 'a folder nobody named here: not a guess, nothing')
  assert.equal(findPath('@data/../../etc/passwd', now), null, 'a record never climbs out of its folder')
  assert.equal(findPath('@data/x', null), null)
  assert.equal(findPath('', now), null)
  // Windows writes the other way; what is kept is the same on every system
  assert.equal(keepPath('C:\\Users\\g\\AppData\\rk\\rooms\\x\\a.png', { data: 'C:\\Users\\g\\AppData\\rk' }), '@data/rooms/x/a.png')
  assert.equal(findPath('@data/rooms/x/a.png', { data: 'D:\\rk' }), 'D:\\rk\\rooms\\x\\a.png')
})

test('the rule: a whole path written before the folder moved is looked for under the folder as it is now', () => {
  const now = '/var/mobile/C/750E/Documents/rkeychat'
  // a path written before the folder moved: its end is the way from the folder; every end of it is tried, the
  // longest first, and the first where the file is wins. The folder may have another name now.
  const was = '/var/mobile/C/EE17/Documents/rkeychat/rooms/x/a.png'
  assert.equal(rebasePath(was, now, (p) => p === `${now}/rooms/x/a.png`), `${now}/rooms/x/a.png`)
  assert.equal(rebasePath(was, '/somewhere/else', (p) => p === '/somewhere/else/rooms/x/a.png'), '/somewhere/else/rooms/x/a.png', 'the folder was given another name')
  assert.equal(rebasePath(was, now, () => false), null, 'only where the file is')
  assert.equal(rebasePath(`${now}/rooms/x/a.png`, now, () => true), null, 'a path that did not move')
  assert.deepEqual(rebaseCandidates('/old/rk/rooms/x/a.png', '/new'), ['/new/rk/rooms/x/a.png', '/new/rooms/x/a.png', '/new/x/a.png'], 'never the name alone')
  assert.deepEqual(rebaseCandidates('/a.png', '/new'), [])
})

// ---- the room's index of its files ----

/** A room in the data folder of one install, with a file it shared (an upload), one it fetched and one from outside. */
function install (name, { roots = true } = {}) {
  const data = join(base, name, 'Documents', 'rkeychat')
  const dir = join(data, 'rooms', 'f51267f5f4dcc657')
  const store = new RoomStore(dir, roots ? { roots: { data } } : {})
  const shared = join(dir, 'files', 'incoming', '156f50a44f82', 'IMG_7903.png')
  const fetched = join(store.filePath('ab12'), 'concepts.png')
  const outside = join(base, `${name}-movies`, 'talk.mov')
  for (const p of [shared, fetched, outside]) { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, 'bytes of ' + p.split('/').pop()) }
  store.rememberFile('aa11', shared)
  store.rememberFile('ab12', fetched)
  store.rememberFile('ac13', outside)
  return { data, dir, shared, fetched, outside }
}
const indexOf = (dir) => JSON.parse(readFileSync(join(dir, 'files', 'index.json'), 'utf8'))

test('the index names the data folder, never where it is; a file outside it keeps its whole path', () => {
  const a = install('AAAA0001')
  assert.deepEqual(indexOf(a.dir), {
    aa11: '@data/rooms/f51267f5f4dcc657/files/incoming/156f50a44f82/IMG_7903.png',
    ab12: '@data/rooms/f51267f5f4dcc657/files/ab12/concepts.png',
    ac13: a.outside,
  })
  // and the app works with whole paths, as it always did
  const idx = new RoomStore(a.dir, { roots: { data: a.data } }).fileIndex()
  assert.equal(idx.aa11, a.shared); assert.equal(idx.ab12, a.fetched); assert.equal(idx.ac13, a.outside)
})

test('the data folder moves between two starts: every file is where the folder is, nothing was repaired, nothing rewritten', () => {
  const was = install('EE17DAC0')
  const before = readFileSync(join(was.dir, 'files', 'index.json'), 'utf8')
  assert.ok(!before.includes('EE17DAC0/'), 'the place the folder was in is not in what is kept')
  renameSync(join(base, 'EE17DAC0'), join(base, '750EEBEC'))
  const data = was.data.replace('EE17DAC0', '750EEBEC'); const dir = was.dir.replace('EE17DAC0', '750EEBEC')
  const wrote = statSync(join(dir, 'files', 'index.json')).mtimeMs

  const store = new RoomStore(dir, { roots: { data } })
  const idx = store.fileIndex()
  assert.equal(idx.aa11, join(dir, 'files', 'incoming', '156f50a44f82', 'IMG_7903.png'))
  assert.equal(idx.ab12, join(dir, 'files', 'ab12', 'concepts.png'))
  assert.ok(existsSync(idx.aa11) && existsSync(idx.ab12))
  assert.deepEqual(store.rehomed, [], 'there was nothing to find again')
  assert.equal(readFileSync(join(dir, 'files', 'index.json'), 'utf8'), before, 'the same bytes')
  assert.equal(statSync(join(dir, 'files', 'index.json')).mtimeMs, wrote, 'not written again')
})

test('an index written before the rule (whole paths) is read, healed when the folder moved, and kept in the new form once', () => {
  const was = install('BEF0RE01', { roots: false })
  assert.equal(indexOf(was.dir).aa11, was.shared, 'as 0.3.30 and before wrote it')
  // the update without a move (a computer): same files, the index in the kept form
  const same = new RoomStore(was.dir, { roots: { data: was.data } })
  assert.equal(same.fileIndex().aa11, was.shared)
  assert.deepEqual(same.rehomed, [])
  assert.match(indexOf(was.dir).aa11, /^@data\/rooms\//)

  // the update with a move (an iPhone: the new version arrives by an install)
  const old = install('BEF0RE02', { roots: false })
  renameSync(join(base, 'BEF0RE02'), join(base, 'AFTER002'))
  const data = old.data.replace('BEF0RE02', 'AFTER002'); const dir = old.dir.replace('BEF0RE02', 'AFTER002')
  const store = new RoomStore(dir, { roots: { data } })
  assert.equal(store.fileIndex().aa11, join(dir, 'files', 'incoming', '156f50a44f82', 'IMG_7903.png'))
  assert.equal(store.rehomed.length, 2, 'the two inside the folder, for the room to tell pearcore')
  assert.ok(!readFileSync(join(dir, 'files', 'index.json'), 'utf8').includes('BEF0RE02/Documents'), 'the old place is gone from the index')
  assert.deepEqual(new RoomStore(dir, { roots: { data } }).rehomed ?? [], [])
})

test('a step back to the version before: it finds a kept entry by the room\'s folder, as it finds a moved one', () => {
  const a = install('STEPBACK')
  const kept = indexOf(a.dir).aa11
  // what 0.3.30 does with a path that leads nowhere (store.js #moved, fc92d68): everything after `/<the room's folder>/`
  const mark = '/f51267f5f4dcc657/'
  assert.ok(!existsSync(kept) && kept.includes(mark))
  assert.equal(join(a.dir, kept.slice(kept.lastIndexOf(mark) + mark.length)), a.shared)
  // and this version does the same when nobody named the folder (a script, a tool): the file is still found
  const idx = new RoomStore(a.dir).fileIndex()
  assert.equal(idx.aa11, a.shared); assert.equal(idx.ab12, a.fetched)
})

// ---- pearcore's records of the same files ----

const sql = (db, q) => execFileSync('/usr/bin/sqlite3', [`file:${db}?mode=ro`, q], { encoding: 'utf8' }).trim().split('\n').filter(Boolean)
const columns = (db) => [...sql(db, 'select file_path from file_registry'), ...sql(db, 'select final_destination from partial_download_record')]
async function open (data) {
  const at = join(data, 'pearcore', 'alice', '.account', 'db.sqlite')
  mkdirSync(join(at, '..'), { recursive: true })
  const { sqlite, db } = await createDatabase(at, DRIZZLE_MIGRATIONS_PATH)
  sqlite.pragma('foreign_keys = OFF') // no space is made here: only the file's own records are looked at
  return { at, sqlite, db }
}
const record = (db, path, name) => createfileRegistryRecord(db, { fileSourcePath: path, spaceId: 1, spacePath: '/chat', spaceFilename: name, rootHash: randomBytes(32).toString('hex'), metaHash: 'm', leafCount: 1, height: 1 })

test('pearcore: a record of a file inside the data folder names the folder; what the app reads is the whole path', async () => {
  const data = join(base, 'CORE0001', 'Documents', 'rkeychat')
  const { at, sqlite, db } = await open(data)
  setKeptRoots(db, { data })
  const inside = join(data, 'rooms', 'f512', 'files', 'incoming', 'a1', 'IMG_7903.png')
  const outside = join(base, 'CORE0001-movies', 'talk.mov')
  const one = await record(db, inside, 'IMG_7903.png')
  const two = await record(db, outside, 'talk.mov')
  assert.deepEqual(sql(at, 'select file_path from file_registry order by id'), ['@data/rooms/f512/files/incoming/a1/IMG_7903.png', outside])
  assert.equal((await getFileRegistryRecord(db, one.registryId)).fileSourcePath, inside)
  assert.equal((await getFileRegistryRecord(db, two.registryId)).fileSourcePath, outside)
  // asked for by its whole path, it is found
  const found = await queryFileRegistryRecords(db, { fileSourcePath: inside })
  assert.deepEqual(found.map((r) => [r.id, r.fileSourcePath]), [[one.registryId, inside]])
  assert.equal((await queryFileRegistryRecords(db, { spaceId: 1 })).find((r) => r.id === one.registryId).fileSourcePath, inside)
  // told a new place, it keeps that one the same way
  const next = join(data, 'rooms', 'f512', 'files', 'a1b2', 'IMG_7903.png')
  await updateFileRegistryRecord(db, one.registryId, { fileSourcePath: next })
  assert.equal(sql(at, `select file_path from file_registry where id = ${one.registryId}`)[0], '@data/rooms/f512/files/a1b2/IMG_7903.png')
  assert.equal((await getFileRegistryRecord(db, one.registryId)).fileSourcePath, next)
  sqlite.close()
})

test('pearcore: the data folder moves between two starts, a download half way included; the old path is in nothing that is kept', async () => {
  const was = join(base, 'CORE0002', 'Documents', 'rkeychat')
  let { at, sqlite, db } = await open(was)
  setKeptRoots(db, { data: was })
  // a file this device shared, a download that ended, and one that is half way
  const shared = join(was, 'rooms', 'f512', 'files', 'incoming', 'a1', 'ScreenRecording.mp4')
  mkdirSync(join(shared, '..'), { recursive: true }); writeFileSync(shared, randomBytes(2000))
  const mine = await record(db, shared, 'ScreenRecording.mp4')
  const coming = (name) => ({
    tempFilePath: join(was, 'pearcore', 'alice', 'drive', 'tmp', `${name}.part`), finalDestination: join(was, 'rooms', 'f512', 'files', 'c3', name),
    spaceId: 1, spacePath: '/chat', spaceFilename: name, rootHash: randomBytes(32).toString('hex'), leafCount: 1, height: 1,
  })
  const done = await createDownloadRecord(db, coming('concepts.png'))
  writeFileSync(coming('concepts.png').tempFilePath, randomBytes(900))
  await setDownloadAsComplete(db, done.registryId)
  const half = await createDownloadRecord(db, coming('acts.png'))
  writeFileSync(coming('acts.png').tempFilePath, randomBytes(300))
  assert.equal((await getDownloadRecord(db, half.registryId)).finalDestination, coming('acts.png').finalDestination)
  assert.deepEqual(columns(at).sort(), [
    '@data/pearcore/alice/drive/tmp/acts.png.part', '@data/rooms/f512/files/c3/acts.png',
    '@data/rooms/f512/files/c3/concepts.png', '@data/rooms/f512/files/incoming/a1/ScreenRecording.mp4',
  ])
  sqlite.close()

  // the install
  renameSync(join(base, 'CORE0002'), join(base, 'CORE0003'))
  const now = was.replace('CORE0002', 'CORE0003')
  ;({ at, sqlite, db } = await open(now))
  setKeptRoots(db, { data: now })
  assert.deepEqual(await keepRegistryPaths(db), { kept: 0, found: 0 }, 'nothing to repair')
  for (const [id, way] of [[mine.registryId, 'rooms/f512/files/incoming/a1/ScreenRecording.mp4'], [done.registryId, 'rooms/f512/files/c3/concepts.png'], [half.registryId, 'pearcore/alice/drive/tmp/acts.png.part']]) {
    const here = (await getFileRegistryRecord(db, id)).fileSourcePath
    assert.equal(here, join(now, way)); assert.ok(existsSync(here), way)
  }
  assert.deepEqual((await listDownloadRecords(db)).map((d) => d.finalDestination), [join(now, 'rooms/f512/files/c3/acts.png')])
  // the half download ends where the folder is now
  await setDownloadAsComplete(db, half.registryId)
  assert.ok(existsSync(join(now, 'rooms/f512/files/c3/acts.png')))
  sqlite.close()
  // the old place: in no record, and in no byte of anything under the data folder
  assert.ok(columns(at).every((p) => p.startsWith('@data/')), columns(at).join(' '))
  const holding = []
  const walk = (d) => { for (const n of readdirSync(d, { withFileTypes: true })) { const p = join(d, n.name); if (n.isDirectory()) walk(p); else if (readFileSync(p).includes('CORE0002')) holding.push(p) } }
  walk(now)
  assert.deepEqual(holding, [], 'no file under the data folder holds the place it was in')
})

test('pearcore: records written before the rule are kept in the new form at sign-in, and found again when the folder moved', async () => {
  const was = join(base, 'CORE0004', 'Documents', 'rkeychat')
  let { at, sqlite, db } = await open(was) // no folder named: as the version before wrote
  const shared = join(was, 'rooms', 'f512', 'files', 'incoming', 'a1', 'IMG_7967.jpeg')
  mkdirSync(join(shared, '..'), { recursive: true }); writeFileSync(shared, randomBytes(700))
  const outside = join(base, 'CORE0004-movies', 'talk.mov')
  mkdirSync(join(outside, '..'), { recursive: true }); writeFileSync(outside, randomBytes(70))
  const mine = await record(db, shared, 'IMG_7967.jpeg')
  const theirs = await record(db, outside, 'talk.mov')
  const lost = await record(db, join(was, 'rooms', 'f512', 'files', 'gone', 'gone.bin'), 'gone.bin')
  assert.equal(sql(at, `select file_path from file_registry where id = ${mine.registryId}`)[0], shared)
  sqlite.close()

  renameSync(join(base, 'CORE0004'), join(base, 'CORE0005'))
  const now = was.replace('CORE0004', 'CORE0005')
  ;({ at, sqlite, db } = await open(now))
  setKeptRoots(db, { data: now })
  assert.deepEqual(await keepRegistryPaths(db), { kept: 1, found: 1 })
  assert.equal(sql(at, `select file_path from file_registry where id = ${mine.registryId}`)[0], '@data/rooms/f512/files/incoming/a1/IMG_7967.jpeg')
  assert.equal((await getFileRegistryRecord(db, mine.registryId)).fileSourcePath, join(now, 'rooms/f512/files/incoming/a1/IMG_7967.jpeg'))
  assert.equal((await getFileRegistryRecord(db, theirs.registryId)).fileSourcePath, outside, 'a file outside the folder is left as it is')
  assert.equal((await getFileRegistryRecord(db, lost.registryId)).fileSourcePath, join(was, 'rooms', 'f512', 'files', 'gone', 'gone.bin'), 'a file that is nowhere is not given a made-up place')
  assert.deepEqual(await keepRegistryPaths(db), { kept: 0, found: 0 }, 'once')
  sqlite.close()
})

test('pearcore: a new account writes down no path, and sign-in names the folders before anything looks for a file', async () => {
  const root = join(base, 'ACCT0001', 'pearcore')
  mkdirSync(root, { recursive: true })
  const keys = { publicKey: randomBytes(32), secretKey: randomBytes(64) }
  const made = await addAccount('alice', 'a password', keys.publicKey, keys.secretKey, root)
  assert.equal(made.userDirectory, join(root, 'alice'), 'told to the caller')
  const meta = readFileSync(join(root, 'alice', '.account', 'meta.json'), 'utf8')
  assert.ok(!meta.includes('ACCT0001') && !('userDirectory' in JSON.parse(meta)), 'and not written')

  const read = (rel) => readFileSync(new URL(`../node_modules/pearcore/src/${rel}`, import.meta.url), 'utf8')
  assert.match(read('services/accounts.service.js'), /setDatabase\(\{ db, sqlite \}\);[\s\S]{0,400}setKeptRoots\(db, this\.roots\);[\s\S]{0,600}keepRegistryPaths\(db\)[\s\S]{0,600}connection\.init\(\)/)
  assert.match(read('core.js'), /roots/)
  // and rKeyChat names its data folder to pearcore and to every room's store
  const daemon = readFileSync(new URL('../src/daemon.js', import.meta.url), 'utf8')
  assert.match(daemon, /createCore\(\{[^\n]*roots: keptRoots\(\)(, accessPolicy)? \}\)/)
  assert.equal((daemon.match(/new RoomStore\(/g) ?? []).length, (daemon.match(/new RoomStore\([^\n]*\{ roots: keptRoots\(\) \}\)/g) ?? []).length, 'every store is told')
})
