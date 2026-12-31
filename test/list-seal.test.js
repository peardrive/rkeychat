// A member list on disk is opened by its seal, and by nothing less than its seal (src/list-seal.js).
// 2026-12-30: every stored list was checked whole at every start, seconds on a phone.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generate, consent, enroll, Chain, sigCounts, RULES } from 'rkey'
import { RoomStore } from '../src/store.js'
import { openKept, keepSeal, sealFileOf, sealCounts } from '../src/list-seal.js'
import { listCost } from '../src/list-cost.js'

const checked = (a, b) => (b.ed25519 - a.ed25519) + (b.bip340 - a.bip340)
const store = () => new RoomStore(mkdtempSync(join(tmpdir(), 'rkc-seal-')))

async function list (n = 3) {
  const root = generate('bip340')
  const chain = await Chain.create(root, { label: 'Guy', ts: 1000 })
  const add = async (i) => {
    const d = generate('ed25519')
    await chain.append(await enroll(root, { root: root.ref, key: d.ref, consent: await consent(d, root.ref), label: `device:${i}`, ts: 2000 + i }), root, { ts: 2000 + i })
  }
  for (let i = 0; i < n; i++) await add(i)
  return { chain, add }
}
const opened = (s, file = 'chain.json') => {
  const sigs = sigCounts(); const seals = sealCounts()
  const chain = openKept(s, file, s.readJSON(file, null))
  const after = sealCounts()
  return { chain, sigs: checked(sigs, sigCounts()), bySeal: after.opened - seals.opened, whole: after.whole - seals.whole }
}

test('the first time a list is checked whole and sealed; after that it opens without a signature checked', async () => {
  const s = store(); const { chain } = await list()
  s.writeJSON('chain.json', chain.toJSON())
  assert.equal(sealFileOf('chain.json'), 'seal-chain.json')
  assert.equal(sealFileOf('chain-0123456789abcdef.json'), 'seal-chain-0123456789abcdef.json')
  const first = opened(s)
  assert.ok(first.sigs > 0 && first.whole === 1 && first.bySeal === 0)
  assert.deepEqual(s.readJSON('seal-chain.json', null), { rules: RULES, n: chain.entries.length, head: chain.head })
  const disk = listCost().byPlace.disk.lists
  const second = opened(s)
  assert.deepEqual({ sigs: second.sigs, whole: second.whole, bySeal: second.bySeal }, { sigs: 0, whole: 0, bySeal: 1 })
  assert.equal(listCost().byPlace.disk.lists, disk + 1, 'counted as a list read from disk all the same')
  assert.equal(JSON.stringify(second.chain.toJSON()), JSON.stringify(chain.toJSON()))
  assert.equal(second.chain.head, chain.head)
  rmSync(s.dir, { recursive: true })
})

test('a list written with its seal opens by it at the next start', async () => {
  const s = store(); const { chain, add } = await list()
  s.writeJSON('chain.json', chain.toJSON()); keepSeal(s, 'chain.json', chain)
  assert.equal(opened(s).bySeal, 1)
  await add(9)
  s.writeJSON('chain.json', chain.toJSON()); keepSeal(s, 'chain.json', chain)
  const o = opened(s)
  assert.deepEqual({ sigs: o.sigs, bySeal: o.bySeal }, { sigs: 0, bySeal: 1 })
  assert.equal(o.chain.entries.length, chain.entries.length)
  rmSync(s.dir, { recursive: true })
})

test('a list that is not the sealed one is checked whole: longer than its seal, shorter, or written by a part that does not seal', async () => {
  const s = store(); const { chain, add } = await list()
  s.writeJSON('chain.json', chain.toJSON()); keepSeal(s, 'chain.json', chain)
  const short = chain.toJSON().slice()
  await add(9)
  s.writeJSON('chain.json', chain.toJSON()) // the app stopped before the seal
  let o = opened(s)
  assert.ok(o.whole === 1 && o.sigs > 0)
  assert.equal(s.readJSON('seal-chain.json', null).n, chain.entries.length, 'and it is sealed again')
  assert.equal(opened(s).bySeal, 1)
  s.writeJSON('chain.json', short) // an older copy put back
  o = opened(s)
  assert.ok(o.whole === 1 && o.chain.entries.length === short.length)
  // another list of the same length under the old seal
  const other = await list()
  s.writeJSON('chain.json', other.chain.toJSON())
  o = opened(s)
  assert.ok(o.whole === 1 && o.chain.head === other.chain.head)
  rmSync(s.dir, { recursive: true })
})

test('a changed list does not open, seal or no seal, and its seal is not written again', async () => {
  const s = store(); const { chain } = await list()
  s.writeJSON('chain.json', chain.toJSON()); keepSeal(s, 'chain.json', chain)
  const seal = readFileSync(join(s.dir, 'seal-chain.json'), 'utf8')
  const bad = JSON.parse(JSON.stringify(chain.toJSON())); bad[2].sig = bad[3].sig
  s.writeJSON('chain.json', bad)
  assert.throws(() => opened(s), /bad entry signature/)
  // and a false seal made to fit it: the list is still checked whole
  const fits = JSON.parse(JSON.stringify(chain.toJSON())); fits.at(-1).sig = fits[2].sig
  s.writeJSON('chain.json', fits)
  assert.throws(() => opened(s), /bad entry signature/)
  assert.equal(readFileSync(join(s.dir, 'seal-chain.json'), 'utf8'), seal)
  rmSync(s.dir, { recursive: true })
})

test('a seal that cannot be read, or of other rules, costs one whole check', async () => {
  const s = store(); const { chain } = await list()
  s.writeJSON('chain.json', chain.toJSON())
  for (const seal of ['{ not json', JSON.stringify({ rules: RULES + 1, n: chain.entries.length, head: chain.head }), JSON.stringify([]), 'null']) {
    writeFileSync(join(s.dir, 'seal-chain.json'), seal)
    const o = opened(s)
    assert.ok(o.whole === 1 && o.sigs > 0, seal.slice(0, 20))
    assert.equal(opened(s).bySeal, 1)
  }
  // keepSeal never throws: without a seal the next start checks whole
  assert.doesNotThrow(() => keepSeal({ writeJSON () { throw new Error('disk full') } }, 'chain.json', chain))
  assert.doesNotThrow(() => keepSeal(s, 'chain.json', null))
  assert.ok(existsSync(join(s.dir, 'chain.json')))
  rmSync(s.dir, { recursive: true })
})
