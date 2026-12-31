// A shared file that no device holds, found again in the project's folder by its name, its size and the root of
// its tree (Guy, 2026-12-30: "get all of the old media/files/notes reattached to the space and downloadable").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { candidates, findAgain, rootOf } from '../src/file-found.js'

const folder = () => mkdtempSync(join(tmpdir(), 'rkc-found-'))
const put = (dir, rel, bytes) => { const p = join(dir, rel); mkdirSync(join(p, '..'), { recursive: true }); writeFileSync(p, bytes); return p }

test('the root of a file is the root of its bytes, whatever its name or place', async () => {
  const dir = folder()
  try {
    const bytes = randomBytes(300_000) // several leaves
    const a = put(dir, 'a/plan.md', bytes); const b = put(dir, 'b/other-name.bin', bytes)
    const c = put(dir, 'c/plan.md', Buffer.concat([bytes.subarray(0, 299_999), Buffer.from([bytes[299_999] ^ 1])]))
    const ra = await rootOf(a, bytes.length)
    assert.match(ra, /^[0-9a-f]{64}$/)
    assert.equal(await rootOf(b, bytes.length), ra)
    assert.notEqual(await rootOf(c, bytes.length), ra, 'one bit changed in a file of the same size')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('only a file of the same name and the same size is compared, and never one in a hidden folder', () => {
  const dir = folder()
  try {
    put(dir, 'docs/PLAN.md', 'x'.repeat(100))
    put(dir, 'docs/old/PLAN.md', 'y'.repeat(100))
    put(dir, 'docs/short/PLAN.md', 'z'.repeat(99)) // another size
    put(dir, 'docs/PLAN.txt', 'x'.repeat(100)) // another name
    put(dir, '.git/PLAN.md', 'x'.repeat(100))
    put(dir, 'node_modules/pkg/PLAN.md', 'x'.repeat(100))
    put(dir, 'elsewhere/PLAN.md', 'x'.repeat(100))
    symlinkSync(join(dir, 'elsewhere'), join(dir, 'link'))
    const { by, over } = candidates(fs, dir, [{ hash: 'h1', name: 'PLAN.md', size: 100 }, { hash: 'h2', name: 'gone.md', size: 5 }])
    assert.equal(over, false)
    assert.deepEqual(by.get('h1').map((c) => c.abs.slice(dir.length + 1)), ['docs/PLAN.md', 'elsewhere/PLAN.md', 'docs/old/PLAN.md'], 'nearest the top first')
    assert.equal(by.has('h2'), false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a folder too big to read whole says so and stops', () => {
  const dir = folder()
  try {
    for (let i = 0; i < 30; i++) put(dir, `f${String(i).padStart(2, '0')}.txt`, 'x')
    put(dir, 'z/PLAN.md', 'x'.repeat(10))
    const { by, over, looked } = candidates(fs, dir, [{ hash: 'h1', name: 'PLAN.md', size: 10 }], { most: 20 })
    assert.equal(over, true); assert.ok(looked <= 21); assert.equal(by.size, 0)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('found: the file whose root is the one that was shared, not another of its name and size', async () => {
  const dir = folder()
  try {
    const bytes = randomBytes(70_000)
    const wrong = Buffer.from(bytes); wrong[10] ^= 0xff
    put(dir, 'PLAN.md', wrong) // edited since, the same size
    const right = put(dir, 'archive/2026/PLAN.md', bytes)
    const hash = await rootOf(right, bytes.length)
    const tried = new Map()
    const wanted = [{ hash, name: 'PLAN.md', size: bytes.length }, { hash: 'f'.repeat(64), name: 'REPORT.md', size: 12 }]
    const first = await findAgain({ fs, dir, wanted, tried })
    assert.deepEqual(first.found.map((f) => [f.att.hash, f.path]), [[hash, right]])
    assert.equal(first.read, 2)
    // the next look reads nothing again: both files are as they were
    const second = await findAgain({ fs, dir, wanted, tried })
    assert.equal(second.read, 0)
    assert.equal(second.found.length, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a file that cannot be read is no match and stops nothing', async () => {
  const dir = folder()
  try {
    put(dir, 'a.md', 'aaaa'); put(dir, 'b.md', 'bbbb')
    const root = async (p) => { if (p.endsWith('a.md')) throw new Error('EACCES'); return 'root-b' }
    const { found } = await findAgain({ fs, dir, wanted: [{ hash: 'root-a', name: 'a.md', size: 4 }, { hash: 'root-b', name: 'b.md', size: 4 }], root })
    assert.deepEqual(found.map((f) => f.att.name), ['b.md'])
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('nothing wanted, or a folder that is not there: nothing found, nothing thrown', async () => {
  assert.deepEqual((await findAgain({ fs, dir: '/no/such/folder/anywhere', wanted: [{ hash: 'h', name: 'a', size: 1 }] })).found, [])
  assert.deepEqual((await findAgain({ fs, dir: tmpdir(), wanted: [] })).found, [])
})
