// The room's index of its files after the data folder moved.
//
// An iPhone gives the app's data folder a new path at every install. The index (files/index.json) names each file by
// its whole path, so after an install every one of them led nowhere: on 2026-12-24 the phone showed a screen
// recording and a picture it had shared itself that morning as "Not downloaded" and asked the network for them,
// eight times each, while their bytes sat in the room's folder. A path that leads nowhere is now looked for under
// the room's folder as it is, and the index is written again.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RoomStore } from '../src/store.js'

const base = mkdtempSync(join(tmpdir(), 'rkc-index-'))
test.after(() => rmSync(base, { recursive: true, force: true }))

/** A room in the data folder of one install, with a file it shared (an upload) and one it fetched. */
function install (name) {
  const data = join(base, name, 'Documents', 'rkeychat')
  const dir = join(data, 'rooms', 'f51267f5f4dcc657')
  const store = new RoomStore(dir)
  const shared = join(dir, 'files', 'incoming', '156f50a44f82', 'IMG_7903.png')
  const fetched = join(store.filePath('ab12'), 'concepts.png')
  for (const p of [shared, fetched]) { mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, 'bytes of ' + p.split('/').pop()) }
  store.rememberFile('aa11', shared)
  store.rememberFile('ab12', fetched)
  return { data, dir, shared, fetched }
}

test('after an install the files are found where the folder is now, and the index says so', () => {
  const was = install('EE17DAC0')
  renameSync(join(base, 'EE17DAC0'), join(base, '750EEBEC'))
  const dir = was.dir.replace('EE17DAC0', '750EEBEC')
  assert.equal(existsSync(was.shared), false, 'the old path leads nowhere')

  const store = new RoomStore(dir)
  const idx = store.fileIndex()
  assert.equal(idx.aa11, join(dir, 'files', 'incoming', '156f50a44f82', 'IMG_7903.png'))
  assert.equal(idx.ab12, join(dir, 'files', 'ab12', 'concepts.png'))
  assert.ok(existsSync(idx.aa11) && existsSync(idx.ab12))
  assert.deepEqual(store.rehomed.map((r) => r.root).sort(), ['aa11', 'ab12'])
  assert.equal(store.rehomed.find((r) => r.root === 'aa11').from, was.shared)

  // written again: the next start has nothing to look for
  const onDisk = JSON.parse(readFileSync(join(dir, 'files', 'index.json'), 'utf8'))
  assert.deepEqual(onDisk, idx)
  const again = new RoomStore(dir)
  assert.deepEqual(again.fileIndex(), idx)
  assert.deepEqual(again.rehomed, [])
})

test('a folder that did not move is read as it was written', () => {
  const here = install('same')
  const store = new RoomStore(here.dir)
  assert.equal(store.fileIndex().aa11, here.shared)
  assert.deepEqual(store.rehomed, [])
})

test('a file shared in place, outside the room, and a file that is gone keep the path they had', () => {
  const here = install('outside')
  const store = new RoomStore(here.dir)
  const elsewhere = join(base, 'somewhere', 'big.mov') // never made: an outside disk that is not there now
  const gone = join(here.dir, 'files', 'dead', 'gone.txt')
  store.rememberFile('cc33', elsewhere)
  store.rememberFile('dd44', gone)
  const again = new RoomStore(here.dir)
  assert.equal(again.fileIndex().cc33, elsewhere)
  assert.equal(again.fileIndex().dd44, gone)
  assert.deepEqual(again.rehomed, [])
})

test('a broken index is an empty one, and forgetting a file writes the rest', () => {
  const here = install('broken')
  const store = new RoomStore(here.dir)
  assert.equal(store.forgetFile('aa11'), here.shared)
  assert.deepEqual(Object.keys(new RoomStore(here.dir).fileIndex()), ['ab12'])
  writeFileSync(join(here.dir, 'files', 'index.json'), '{ not json')
  assert.deepEqual(new RoomStore(here.dir).fileIndex(), {})
})
