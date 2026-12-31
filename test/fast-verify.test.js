// The compiled signature check (src/fast-verify.js): on only when it answers right, and never a different answer
// from rkey's own JavaScript check. 2026-12-30, the phone's slow start.
import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import sodium from 'hypercore-crypto'
import { generate, parseRef, verifySig, sigCounts, useFastVerify } from 'rkey'
import { startFastVerify, startFastHash, fastVerifyState } from '../src/fast-verify.js'
import { digest, hashHex, useFastSha256 } from 'rkey'

const hex = (b) => Buffer.from(b).toString('hex')
afterEach(() => { useFastVerify(null); useFastSha256(null) })

test('sodium is given to rkey after it answered right on a key made for the try', () => {
  const s = startFastVerify()
  assert.equal(s.on, true)
  assert.equal(s.why, null)
  assert.ok(s.msEach >= 0 && s.msEach < 5, `one check took ${s.msEach} ms`)
  assert.deepEqual(fastVerifyState(), s)
  const key = generate('ed25519')
  const msg = new TextEncoder().encode('a statement')
  const before = sigCounts()
  assert.equal(verifySig(key.ref, hex(key.sign(msg)), msg), true)
  const after = sigCounts()
  assert.equal(after.ed25519 - before.ed25519, 1)
  assert.equal(after.fast - before.fast, 1, 'the compiled check said yes')
})

test('sodium and the JavaScript check agree on good and bad signatures', () => {
  const answers = (fast) => {
    if (fast) startFastVerify(); else useFastVerify(null)
    const out = []
    for (const [i, key] of keys.entries()) {
      const msg = new TextEncoder().encode(`statement ${i}`)
      const sig = sigs[i]
      const other = Uint8Array.from(msg); other[0] ^= 1
      const changed = Uint8Array.from(sig); changed[i % 64] ^= 1 << (i % 8)
      out.push(verifySig(key.ref, hex(sig), msg), verifySig(key.ref, hex(sig), other), verifySig(key.ref, hex(changed), msg),
        verifySig(keys[(i + 1) % keys.length].ref, hex(sig), msg), verifySig(key.ref, hex(sig.slice(0, 63)), msg), verifySig(key.ref, '', msg))
    }
    return out
  }
  const keys = Array.from({ length: 24 }, () => generate('ed25519'))
  const sigs = keys.map((k, i) => k.sign(new TextEncoder().encode(`statement ${i}`)))
  const slow = answers(false)
  const fast = answers(true)
  assert.deepEqual(fast, slow)
  assert.equal(slow.filter(Boolean).length, 24, 'only the good signature of each key holds')
  // and sodium by itself takes rkey's signatures (the same ed25519): what makes the gain
  const pk = parseRef(keys[0].ref).publicKey
  assert.equal(sodium.verify(new TextEncoder().encode('statement 0'), sigs[0], pk), true)
})

test('a check that answers wrong stays off, and the app says why', () => {
  const quiet = console.error; console.error = () => {}
  try {
    assert.match(startFastVerify({ verify: () => true }).why, /other words/)
    assert.equal(fastVerifyState().on, false)
    assert.match(startFastVerify({ verify: () => false }).why, /refused a good signature/)
    assert.match(startFastVerify({ verify: () => { throw new Error('no such library') } }).why, /no such library/)
    assert.equal(fastVerifyState().on, false)
  } finally { console.error = quiet }
  // off: rkey checks by itself, and the compiled check is asked nothing
  const key = generate('ed25519')
  const msg = new TextEncoder().encode('a statement')
  const before = sigCounts()
  assert.equal(verifySig(key.ref, hex(key.sign(msg)), msg), true)
  assert.equal(sigCounts().fast - before.fast, 0)
})

test('the account\'s kind of key (bip340) is not sent to it', () => {
  startFastVerify()
  const key = generate('bip340')
  const msg = new TextEncoder().encode('a statement')
  const before = sigCounts()
  assert.equal(verifySig(key.ref, hex(key.sign(msg)), msg), true)
  const after = sigCounts()
  assert.equal(after.bip340 - before.bip340, 1)
  assert.equal(after.fast - before.fast, 0)
})

// The compiled sha256 (2026-12-30): 0.85 ms for one entry's id on the phone in JavaScript, 0.006 ms in sodium.
test('sodium\'s sha256 is given to rkey, and every hash is the one the JavaScript makes', () => {
  const things = [{}, { a: 1, b: ['x', null] }, { text: 'é'.repeat(700) }, { big: 'x'.repeat(5000) }]
  const slow = things.map((t) => [hex(digest('op', t)), hashHex('entry-id', t)])
  const h = startFastHash()
  assert.deepEqual(h, { on: true, why: null })
  assert.deepEqual(fastVerifyState().hash, h)
  assert.deepEqual(things.map((t) => [hex(digest('op', t)), hashHex('entry-id', t)]), slow)
})

test('a hash that answers wrong stays off, and the app says why', () => {
  const at = hashHex('entry-id', { a: 1 })
  const quiet = console.error; console.error = () => {}
  try {
    assert.match(startFastHash({ sha256: () => new Uint8Array(32) }).why, /does not answer as sha256 does/)
    assert.equal(fastVerifyState().hash.on, false)
    assert.equal(hashHex('entry-id', { a: 1 }), at)
    assert.match(startFastHash({ sha256: () => { throw new Error('no such library') } }).why, /no such library/)
    assert.equal(startFastHash({ sha256: null }).on, false)
    assert.equal(hashHex('entry-id', { a: 1 }), at)
  } finally { console.error = quiet }
})
