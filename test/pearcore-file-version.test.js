// pearcore, in the copy this app carries: a file shared a second time under the same name.
//
// A path of a space can hold two versions (two root hashes). As pearcore came, the request for a file's bytes named
// the path and no version, and the device that held both answered with the first it had: the asker, which had the
// tree of the second, got bytes that fit nothing and gave up after 90 s. And a path lists one version for each
// device, so the other version was listed by nobody. Measured 2026-12-24: an agent shared acts.png and acts.html,
// made them again and shared those; the iPhone could have neither of the second ones, and a picture with a new name
// came in two seconds (Guy: "My bot added some small files to the chat space and my phone can't seem to download
// them").
//
// Now the request names the version, the holder answers with that one (for an asker of the version before: the one
// whose tree it asked last), and rKeyChat gives every file of a message a path of its own (scripts/proof-files.mjs
// proves the whole of it between two practice devices, the version before included).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  createSpaceFileContentRequestMessage, validateSpaceFileContentRequestPayload
} from 'pearcore/src/utils/protocol.utils.js'
import { randomBytes } from 'node:crypto'
import { edKeyPairFromSeed } from 'pearcore/src/utils/crypto.utils.js'
import { RoomStore } from '../src/store.js'

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8')
const dir = mkdtempSync(join(tmpdir(), 'rkc-version-'))
test.after(() => rmSync(dir, { recursive: true, force: true }))

test('the request for a file\'s bytes names its version; without one it is the request of the version before', async () => {
  const keys = await edKeyPairFromSeed(randomBytes(32))
  const ask = (rootHash) => createSpaceFileContentRequestMessage({
    topic: 'a'.repeat(64), spaceFilePath: '/chat/acts.png', rootHash, leafStart: 0, leafStop: 3, downloadKey: 'k'.repeat(64),
    secretKey: keys.secretKey, publicKey: keys.publicKey,
  })
  const named = await ask('b'.repeat(64))
  assert.equal(named.payload.rootHash, 'b'.repeat(64))
  assert.equal(validateSpaceFileContentRequestPayload(named).isValid, true)
  const plain = await ask(undefined)
  assert.equal('rootHash' in plain.payload, false, 'nothing a holder of the version before has not seen')
  assert.equal(validateSpaceFileContentRequestPayload(plain).isValid, true)
  assert.equal(validateSpaceFileContentRequestPayload({ payload: { ...named.payload, rootHash: 7 } }).isValid, false)
})

test('the holder answers with the version named, else the one this asker asked the tree of, else as before', () => {
  const protocol = read('node_modules/pearcore/src/protocols/files.protocol.js')
  assert.match(protocol, /rememberVersion\(message\.publicKey, spaceId, spaceFilePath, rootHash\)/)
  assert.match(protocol, /const wanted = named \|\| versionAsked\.get\(askerKey\(message\.publicKey, spaceId, spaceFilePath\)\)/)
  assert.match(protocol, /wanted \? registryRecords\.find\(\(r\) => r\.rootHash === wanted\) : registryRecords\[0\]/)
  assert.match(read('node_modules/pearcore/src/managers/files/components/scheduler.js'), /rootHash: this\.rootHash/)
  assert.match(read('node_modules/pearcore/src/managers/files/components/download.js'), /rootHash: this\.rootHash/)
})

test('a download taken up again keeps the one file handle it opened', () => {
  assert.match(read('node_modules/pearcore/src/managers/files/components/download.js'), /const fileHandler = this\.writer\?\.fileHandler \?\? await openFile\(this\.tempFilePath\)/)
})

test('a file made again under the same name has another tag, so another path in the space; the same file has the same', () => {
  const store = new RoomStore(join(dir, 'rooms', 'f51267f5f4dcc657'))
  const file = join(dir, 'acts.png')
  writeFileSync(file, 'the first')
  const first = store.fileTag(file, statSync(file))
  assert.match(first, /^[0-9a-f]{8}$/)
  assert.equal(store.fileTag(file, statSync(file)), first)
  writeFileSync(file, 'the second, longer')
  assert.notEqual(store.fileTag(file, statSync(file)), first)
  // the same length, written a second later
  writeFileSync(file, 'the first')
  const t = new Date(Date.now() + 1000)
  utimesSync(file, t, t)
  assert.notEqual(store.fileTag(file, statSync(file)), first)
})

test('the room shares a file of a message at a path of its own, and looks for an older one where its holder offers it apart', () => {
  const room = read('src/room.js')
  assert.match(room, /`chat\/\$\{this\.store\.fileTag\(source, st\)\}\/\$\{name\}`/)
  assert.match(room, /entry = await browser\.getFile\(this\.#askAt\(att\)\)/)
  assert.doesNotMatch(room, /`chat\/\$\{name\}`/)
})
