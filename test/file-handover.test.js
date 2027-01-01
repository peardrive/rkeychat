import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import { handOver, handedName, HANDED_FOR } from '../src/file-handover.js'
import { isForbidden } from '../src/grants.js'

const root = fs.mkdtempSync(join(tmpdir(), 'handed-test-'))
const from = join(root, 'own-copy.bin')
fs.writeFileSync(from, 'the bytes')
const att = { hash: 'a'.repeat(64), name: 'note.txt' }

test('a seat gets a copy of its own, with the bytes, outside every forbidden place', () => {
  const p = handOver({ from, att, seat: 'peardrive', topic: 'b'.repeat(64), root })
  assert.equal(fs.readFileSync(p, 'utf8'), 'the bytes')
  assert.ok(p.endsWith('/note.txt'))
  assert.ok(!p.includes('b'.repeat(9)), 'the whole topic is not in the path')
  // the real place it is made in is not one an agent is refused
  assert.equal(isForbidden(join(tmpdir(), 'rkeychat-handed', 'x', 'y')), false)
  assert.equal(isForbidden(join(homedir(), '.rkeychat', 'rooms', 'x')), true, 'the data folder stays closed')
})

test('asked twice: the same copy, not a second one', () => {
  const a = handOver({ from, att, seat: 'peardrive', topic: 'b'.repeat(64), root })
  const t = fs.statSync(a).mtimeMs
  assert.equal(handOver({ from, att, seat: 'peardrive', topic: 'b'.repeat(64), root }), a)
  assert.equal(fs.statSync(a).mtimeMs, t)
})

test('a name from another device cannot leave the folder or hide', () => {
  assert.equal(handedName('../../.ssh/id'), 'id')
  assert.equal(handedName('..\\..\\x.txt'), 'x.txt')
  assert.equal(handedName('.hidden'), 'hidden')
  assert.equal(handedName(''), 'file')
  const p = handOver({ from, att: { hash: 'c'.repeat(64), name: '../../escape.txt' }, seat: '../up', topic: '../..', root })
  assert.ok(p.startsWith(join(root, 'rkeychat-handed') + '/'))
})

test('what was handed more than a day ago leaves at the next hand-over', () => {
  const old = handOver({ from, att: { hash: 'd'.repeat(64), name: 'old.txt' }, seat: 's', topic: 't'.repeat(64), root })
  const p = handOver({ from, att: { hash: 'e'.repeat(64), name: 'new.txt' }, seat: 's', topic: 't'.repeat(64), root, now: Date.now() + HANDED_FOR + 60_000 })
  assert.equal(fs.existsSync(old), false)
  assert.equal(fs.existsSync(p), true)
})

test('nothing to hand: no file here, or nobody asking', () => {
  assert.equal(handOver({ from: join(root, 'absent'), att, seat: 's', topic: 't', root }), null)
  assert.equal(handOver({ from, att, seat: null, topic: 't', root }), null)
})

test('the fetch route hands a seat its copy when the room has no folder', () => {
  const src = fs.readFileSync(new URL('../src/server.js', import.meta.url), 'utf8')
  assert.match(src, /room\.placeInFolder\(att\) \|\| handOver\(\{ from: path, att, seat: as/)
})
