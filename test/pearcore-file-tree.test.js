// pearcore, in the copy this app carries (vendor/pearcore-…-tree.tgz): a device that downloaded a file can hand it
// on.
//
// As it came (pearcore 156a268, the phone's copy and pearcore's main alike) a download held the file's tree in
// memory and never kept it: the device was listed as holding the file, and answered the first device that asked for
// it with an exception ("tree is required"), which reached the asker as "internal error". Measured 2026-12-24: the
// iPhone asked the Mac for two files it had shared itself that morning, eight times each, every time refused; the
// Mac's log held 201 of those exceptions since 2026-12-01, and 7 of its 183 offered files had no tree: every file
// it had downloaded since 2026-12-21.
//
// Now a finished download keeps the tree it checked its chunks against, and a file found without one gets it from
// its bytes the first time someone asks.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createDatabase } from 'pearcore/src/database/database.js'
import { DRIZZLE_MIGRATIONS_PATH } from 'pearcore/src/constants/database.constants.js'
import { DEFAULT_CHUNK_SIZE } from 'pearcore/src/constants/global.constants.js'
import { generateMerkleTree } from 'pearcore/src/utils/merkleTree.utils.js'
import { createFileStream } from 'pearcore/src/utils/system.utils.js'
import { fileIndex } from 'pearcore/src/database/schemas/file.schema.js'
import {
  createDownloadRecord, ensureFileTreeRecord, getDownloadRecord, getFileRegistryRecord, getFileTreeRecord, setDownloadAsComplete
} from 'pearcore/src/utils/files.utils.js'

const dir = mkdtempSync(join(tmpdir(), 'rkc-tree-'))
test.after(() => rmSync(dir, { recursive: true, force: true }))

const { sqlite, db } = await createDatabase(join(dir, 'db.sqlite'), DRIZZLE_MIGRATIONS_PATH)
sqlite.pragma('foreign_keys = OFF') // no space is made here: only the file's own records are looked at
test.after(() => sqlite.close())

const treeOf = async (path, size) => {
  const stream = createFileStream(path)
  try { const tree = await generateMerkleTree({ stream, size }); return { ...tree, leafCount: tree.levels.at(-1).length } } finally { stream.destroy() }
}
const rows = async (registryId) => (await db.select().from(fileIndex)).filter((r) => r.registryId === registryId).length

/** A file as a download leaves it: its bytes at their place, its registry record, no download record. */
async function downloaded (name, bytes) {
  const original = join(dir, `original-${name}`)
  writeFileSync(original, bytes)
  const tree = await treeOf(original, bytes.length)
  const temp = join(dir, 'tmp', `${name}.part`)
  const dest = join(dir, 'got', name)
  const { registryId } = await createDownloadRecord(db, {
    tempFilePath: temp, finalDestination: dest, spaceId: 1, spacePath: '/chat', spaceFilename: name,
    rootHash: tree.rootHash, leafCount: tree.leafCount, height: tree.height,
  })
  writeFileSync(temp, bytes)
  await setDownloadAsComplete(db, registryId)
  return { registryId, tree, dest }
}

test('as it came: a finished download has its record and no tree', async () => {
  const { registryId, dest } = await downloaded('first.bin', randomBytes(DEFAULT_CHUNK_SIZE * 2 + 17))
  assert.ok(!(await getDownloadRecord(db, registryId)), 'the download is over')
  assert.equal((await getFileRegistryRecord(db, registryId)).fileSourcePath, dest)
  assert.equal(await getFileTreeRecord(db, registryId), null, 'this is what the fix is for')
})

test('the tree a download was given is kept when it ends, once', async () => {
  const { registryId, tree } = await downloaded('given.bin', randomBytes(DEFAULT_CHUNK_SIZE * 3 + 5))
  const registry = await getFileRegistryRecord(db, registryId)
  const kept = await ensureFileTreeRecord(db, registry, tree)
  assert.equal(kept.rootHash, tree.rootHash)
  assert.equal(kept.leafCount, tree.leafCount)
  assert.deepEqual(kept.levels.map((l) => l.map((n) => n.hash)), tree.levels.map((l) => l.map((n) => n.hash)))
  const n = await rows(registryId)
  assert.ok(n > 0)
  await ensureFileTreeRecord(db, registry, tree)
  assert.equal(await rows(registryId), n, 'a second time writes nothing')
})

test('a file found without a tree gets it from its bytes; two askers at once make it once', async () => {
  const { registryId, tree } = await downloaded('asked.bin', randomBytes(DEFAULT_CHUNK_SIZE * 4 + 1))
  const registry = await getFileRegistryRecord(db, registryId)
  const [a, b] = await Promise.all([ensureFileTreeRecord(db, registry), ensureFileTreeRecord(db, registry)])
  assert.equal(a.rootHash, tree.rootHash)
  assert.equal(b.rootHash, tree.rootHash)
  const nodes = tree.levels.reduce((sum, l) => sum + l.length, 0)
  assert.equal(await rows(registryId), nodes, 'one tree, not two')
})

test('a tree that is not this file\'s is not kept, and bytes that are not the file make none', async () => {
  const { registryId, dest } = await downloaded('other.bin', randomBytes(DEFAULT_CHUNK_SIZE + 9))
  const registry = await getFileRegistryRecord(db, registryId)
  const stranger = await downloaded('stranger.bin', randomBytes(DEFAULT_CHUNK_SIZE + 9))
  const kept = await ensureFileTreeRecord(db, registry, stranger.tree)
  assert.equal(kept.rootHash, registry.rootHash, 'made from the file instead')

  const changed = await downloaded('changed.bin', randomBytes(DEFAULT_CHUNK_SIZE + 9))
  writeFileSync(changed.dest, randomBytes(DEFAULT_CHUNK_SIZE + 9))
  assert.equal(await ensureFileTreeRecord(db, await getFileRegistryRecord(db, changed.registryId)), null)
  assert.equal(await rows(changed.registryId), 0)
  assert.ok(dest)
})

test('pearcore keeps the tree when a download ends, and never answers a request with an exception for a missing one', () => {
  const read = (rel) => readFileSync(new URL(`../node_modules/pearcore/src/${rel}`, import.meta.url), 'utf8')
  assert.match(read('managers/files/components/download.js'), /setDownloadAsComplete\(this\.db, this\.registryId\);[\s\S]{0,400}ensureFileTreeRecord\(this\.db, registry, this\.tree\)/)
  const protocol = read('protocols/files.protocol.js')
  assert.match(protocol, /if \(!tree && !downloadRecord\)[\s\S]{0,200}ensureFileTreeRecord\(this\.db, registry\)/)
  assert.match(protocol, /if \(!tree\) \{\s*await this\.messageManager\.reject\(socket, message, MESSAGES\.FILE_NOT_ACCESSIBLE_MESSAGE\)/)
})

test('package.json names the copy that carries the fix', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.match(pkg.dependencies.pearcore, /^file:vendor\/pearcore-156a268-resume-rate-files-paths\.tgz$/)
})
