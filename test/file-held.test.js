import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { heldUnsaid, RETRY_AFTER } from '../src/file-held.js'

const files = [{ hash: 'a', path: '/sources/a.html', name: 'a.html' }, { hash: 'b', path: '/sources/b.png', name: 'b.png' }, { hash: 'c', path: '/chat/x/c.md', name: 'c.md' }]
const on = { a: '/disk/a.html', b: '/disk/b.png' }
const look = (o = {}) => heldUnsaid(files, { here: (h) => on[h] ?? null, listed: () => false, ...o }).map((x) => x.file.hash)

test('a file whose bytes are here and which the list does not name this device for is to be offered again', () => {
  assert.deepEqual(look(), ['a', 'b'])
  assert.equal(heldUnsaid(files, { here: (h) => on[h] ?? null, listed: () => false })[0].path, '/disk/a.html')
})

test('one that is listed, or not on this device, is left alone', () => {
  assert.deepEqual(look({ listed: (f) => f.hash === 'a' }), ['b'])
  assert.deepEqual(look({ here: () => null }), [])
})

test('a file an admin removed from the room, or its owner took off this device, is never offered again', () => {
  assert.deepEqual(look({ blocked: new Set(['a']) }), ['b'])
  assert.deepEqual(look({ removed: new Set(['b']) }), ['a'])
})

test('one whose offer failed is left alone for a while, then tried again', () => {
  const now = 1_000_000_000
  assert.deepEqual(look({ failed: new Map([['a', now - 1000]]), now }), ['b'])
  assert.deepEqual(look({ failed: new Map([['a', now - RETRY_AFTER - 1]]), now }), ['a', 'b'])
})

test('a file shared twice is looked at once', () => {
  assert.equal(heldUnsaid([files[0], files[0]], { here: () => '/disk/a.html', listed: () => false }).length, 1)
})

test('the room looks each time it looks at its files', () => {
  const src = readFileSync(new URL('../src/room.js', import.meta.url), 'utf8')
  assert.match(src, /keepFiles \(\) \{[\s\S]{0,400}this\.offerHeldFiles\(\)/)
})
