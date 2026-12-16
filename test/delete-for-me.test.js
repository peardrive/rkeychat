// Delete for me (PearKit Chat/USING.md, the owner's answer 2026-12-16: two kinds): the message is gone from this
// device's conversation only. The room's log keeps it, nobody else is told, and it can be shown again.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RoomStore } from '../src/store.js'
import { Room } from '../src/room.js'

test('a message deleted for me is marked hidden on this device, stays in the log, and comes back on undo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rkc-hide-'))
  try {
    const store = new RoomStore(dir)
    const t0 = 1_700_000_000_000; const a = 'c'.repeat(64)
    for (let i = 0; i < 5; i++) store.add({ id: `m${i}`, kind: 'msg', ts: t0 + i * 1000, author: a, text: `hello ${i}` })
    store.add({ id: 'r', kind: 'msg', ts: t0 + 9000, author: a, text: 'about that', re: ['m2'] })
    const room = new Room({ store, room: { name: 'test', topic: 'feedcafe' }, device: null })

    assert.deepEqual(room.hideMessage('m2'), { id: 'm2', hidden: true })
    const { log } = room.page({ limit: 50 })
    assert.equal(log.length, 6, 'nothing is taken out of the log')
    assert.equal(log.find((r) => r.id === 'm2').hidden, true)
    assert.equal(log.find((r) => r.id === 'm2').text, 'hello 2', 'not removed for everyone: the words are still there')
    assert.equal(log.find((r) => r.id === 'm1').hidden, undefined)
    assert.equal(log.find((r) => r.id === 'r').q.text, 'hello 2', 'a reply still quotes it')
    assert.ok(!store.ordered.some((r) => r.kind !== 'msg'), 'no record was written to the room')
    assert.ok(existsSync(join(dir, 'hidden-messages.json')))
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'hidden-messages.json'), 'utf8')), ['m2'])

    room.hideMessage('m2', false)
    assert.equal(room.page({ limit: 50 }).log.find((r) => r.id === 'm2').hidden, undefined)
    assert.throws(() => room.hideMessage('nope'), /no such message/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
