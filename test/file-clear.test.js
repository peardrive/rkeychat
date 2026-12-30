import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clearDownloads } from '../src/file-clear.js'

const task = (o) => ({ stopped: 0, async stop () { this.stopped++ }, ...o })
const world = ({ tasks = [], rows = [], sizes = {} }) => {
  const manager = { downloadTasks: new Map(tasks.map((t, i) => [`k${i}`, t])) }
  const dropped = []
  const removed = []
  return {
    manager, dropped, removed,
    run: (o = {}) => clearDownloads({
      manager, spaceId: 7, rootHash: 'aa', ...o,
      rows: async () => rows.filter((r) => !dropped.includes(r.id)),
      pending: async (id) => !!rows.find((r) => r.id === id)?.pending,
      drop: async (id) => { dropped.push(id) },
      size: async (p) => sizes[p] ?? null,
      remove: async (p) => { removed.push(p) }
    })
  }
}

test('nothing of before: nothing is touched', async () => {
  const w = world({})
  assert.deepEqual(await w.run(), { held: null, stopped: 0, dropped: 0 })
})

test('a download pearcore began again by itself is stopped, its record and half-made file dropped', async () => {
  const mine = task({ spaceId: 7, rootHash: 'aa' })
  const w = world({ tasks: [mine], rows: [{ id: 1, fileSourcePath: '/tmp/half', pending: true }], sizes: { '/tmp/half': 10 } })
  assert.deepEqual(await w.run(), { held: null, stopped: 1, dropped: 1 })
  assert.equal(mine.stopped, 1)
  assert.equal(w.manager.downloadTasks.size, 0)
  assert.deepEqual(w.dropped, [1])
  assert.deepEqual(w.removed, ['/tmp/half'])
})

test('every record a given-up try left behind goes, not only the first', async () => {
  const w = world({ rows: [{ id: 1, fileSourcePath: '/tmp/half', pending: true }, { id: 2, fileSourcePath: '/tmp/half', pending: true }, { id: 3, fileSourcePath: '/tmp/half', pending: true }] })
  assert.equal((await w.run()).dropped, 3)
})

test('another file, or the same file in another space, is left alone', async () => {
  const other = task({ spaceId: 7, rootHash: 'bb' })
  const elsewhere = task({ spaceId: 8, rootHash: 'aa' })
  const w = world({ tasks: [other, elsewhere] })
  await w.run()
  assert.equal(other.stopped + elsewhere.stopped, 0)
  assert.equal(w.manager.downloadTasks.size, 2)
})

test('a download that ended by itself: the whole file is the answer, and nothing is dropped', async () => {
  const ended = task({ spaceId: 7, rootHash: 'aa', downloadComplete: true })
  const w = world({ tasks: [ended], rows: [{ id: 4, fileSourcePath: '/room/files/aa/a.md' }], sizes: { '/room/files/aa/a.md': 3859 } })
  assert.deepEqual(await w.run({ wantSize: 3859 }), { held: '/room/files/aa/a.md', stopped: 0, dropped: 0 })
  assert.equal(w.manager.downloadTasks.size, 0) // out of pearcore's list, so it takes no more bytes
})

test('a record whose file is gone, or is no longer the bytes that were shared, is not the answer', async () => {
  const gone = world({ rows: [{ id: 4, fileSourcePath: '/gone' }] })
  assert.equal((await gone.run({ wantSize: 5 })).held, null)
  const changed = world({ rows: [{ id: 4, fileSourcePath: '/doc.md' }], sizes: { '/doc.md': 9 } })
  assert.equal((await changed.run({ wantSize: 5 })).held, null)
  assert.equal(changed.dropped.length, 0) // the person's own file and its record stay
})

test('a task that cannot be stopped does not stop the clearing', async () => {
  const bad = { spaceId: 7, rootHash: 'aa', stop: async () => { throw new Error('closed') } }
  const w = world({ tasks: [bad], rows: [{ id: 1, fileSourcePath: '/tmp/half', pending: true }] })
  assert.deepEqual(await w.run(), { held: null, stopped: 1, dropped: 1 })
})
